import type { ApiMode } from '../types';

export interface ParsedThinkResult {
  reasoning: string;
  content: string;
  isThinking: boolean;
}

/**
 * Splits `<think>...</think>` reasoning blocks from assistant output.
 * Handles incomplete `<think>` blocks during streaming AND orphan closing `</think>` tags
 * emitted when a llama.cpp Jinja chat template prepends `<think>\n` in the prompt prefix.
 */
export function parseThinkTags(rawText: string): ParsedThinkResult {
  if (!rawText) {
    return { reasoning: '', content: '', isThinking: false };
  }

  const openTag = '<think>';
  const closeTag = '</think>';

  const reasoningParts: string[] = [];
  const contentParts: string[] = [];
  let cursor = 0;
  let isThinking = false;

  // Handle orphan leading `...reasoning...</think>answer` when template injected `<think>`
  const firstOpen = rawText.indexOf(openTag);
  const firstClose = rawText.indexOf(closeTag);
  if (firstClose !== -1 && (firstOpen === -1 || firstClose < firstOpen)) {
    reasoningParts.push(rawText.slice(0, firstClose));
    cursor = firstClose + closeTag.length;
  }

  while (cursor < rawText.length) {
    const startIdx = rawText.indexOf(openTag, cursor);
    if (startIdx === -1) {
      contentParts.push(rawText.slice(cursor));
      break;
    }

    // Text before <think>
    if (startIdx > cursor) {
      contentParts.push(rawText.slice(cursor, startIdx));
    }

    const bodyStart = startIdx + openTag.length;
    const endIdx = rawText.indexOf(closeTag, bodyStart);

    if (endIdx === -1) {
      // Still inside an unclosed <think> tag while streaming
      reasoningParts.push(rawText.slice(bodyStart));
      isThinking = true;
      break;
    }

    reasoningParts.push(rawText.slice(bodyStart, endIdx));
    cursor = endIdx + closeTag.length;
  }

  return {
    reasoning: reasoningParts.join('\n').trim(),
    content: contentParts.join('').replace(/^\s+/, ''),
    isThinking,
  };
}

export interface ToolCallDelta {
  index: number;
  id?: string;
  name?: string;
  argumentsDelta?: string;
}

export interface SseDelta {
  contentDelta?: string;
  reasoningDelta?: string;
  toolCallDeltas?: ToolCallDelta[];
  error?: string;
  done?: boolean;
  isSseData?: boolean;
}

export interface ExtractedJsonCompletion {
  content: string;
  reasoning: string;
  toolCalls: Array<{ index: number; id: string; name: string; arguments: string }>;
  error?: string;
}

function extractToolCallsArray(rawToolCalls: unknown): ToolCallDelta[] | undefined {
  if (!Array.isArray(rawToolCalls) || rawToolCalls.length === 0) return undefined;
  return rawToolCalls
    .filter((tc): tc is Record<string, unknown> => Boolean(tc && typeof tc === 'object'))
    .map((tc, fallbackIdx) => {
      const fn = (tc.function ?? {}) as Record<string, unknown>;
      return {
        index: typeof tc.index === 'number' ? tc.index : fallbackIdx,
        id: typeof tc.id === 'string' ? tc.id : undefined,
        name: typeof fn.name === 'string' ? fn.name : undefined,
        argumentsDelta: typeof fn.arguments === 'string' ? fn.arguments : undefined,
      };
    });
}

/**
 * Extracts content, reasoning, tool_calls, or error from a single non-streaming JSON
 * completion payload across OpenAI Chat Completions, Responses API, and Anthropic Messages.
 */
export function extractCompletionFromJson(
  json: Record<string, unknown>
): ExtractedJsonCompletion {
  if (json.error) {
    const errMsg =
      typeof json.error === 'string'
        ? json.error
        : typeof json.error === 'object' &&
            json.error !== null &&
            typeof (json.error as Record<string, unknown>).message === 'string'
          ? String((json.error as Record<string, unknown>).message)
          : 'Upstream returned an error payload.';
    return { content: '', reasoning: '', toolCalls: [], error: errMsg };
  }

  let content = '';
  let reasoning = '';
  const toolCalls: Array<{ index: number; id: string; name: string; arguments: string }> = [];

  if (Array.isArray(json.choices) && json.choices.length > 0) {
    const choice = json.choices[0] as Record<string, unknown>;
    const msg =
      choice.message && typeof choice.message === 'object'
        ? (choice.message as Record<string, unknown>)
        : undefined;
    const delta =
      choice.delta && typeof choice.delta === 'object'
        ? (choice.delta as Record<string, unknown>)
        : undefined;

    if (typeof msg?.content === 'string' && msg.content) {
      content = msg.content;
    } else if (typeof delta?.content === 'string' && delta.content) {
      content = delta.content;
    } else if (typeof choice.text === 'string' && choice.text) {
      content = choice.text;
    }

    if (typeof msg?.reasoning_content === 'string' && msg.reasoning_content) {
      reasoning = msg.reasoning_content;
    } else if (typeof msg?.reasoning === 'string' && msg.reasoning) {
      reasoning = msg.reasoning;
    } else if (typeof delta?.reasoning_content === 'string' && delta.reasoning_content) {
      reasoning = delta.reasoning_content;
    } else if (typeof delta?.reasoning === 'string' && delta.reasoning) {
      reasoning = delta.reasoning;
    }

    const rawCalls = Array.isArray(msg?.tool_calls)
      ? msg?.tool_calls
      : Array.isArray(delta?.tool_calls)
        ? delta?.tool_calls
        : [];
    rawCalls.forEach((tc, idx) => {
      if (tc && typeof tc === 'object') {
        const obj = tc as Record<string, unknown>;
        const fn = (obj.function ?? {}) as Record<string, unknown>;
        const name = typeof fn.name === 'string' ? fn.name : '';
        if (name) {
          toolCalls.push({
            index: typeof obj.index === 'number' ? obj.index : idx,
            id: typeof obj.id === 'string' && obj.id ? obj.id : `call_${idx}`,
            name,
            arguments: typeof fn.arguments === 'string' ? fn.arguments : '{}',
          });
        }
      }
    });
  } else if (typeof json.output_text === 'string') {
    content = json.output_text;
  } else if (Array.isArray(json.content)) {
    for (const block of json.content) {
      if (block && typeof block === 'object') {
        const b = block as Record<string, unknown>;
        if (b.type === 'thinking' && typeof b.thinking === 'string') {
          reasoning += b.thinking;
        } else if (typeof b.text === 'string') {
          content += b.text;
        }
      }
    }
  }

  return { content, reasoning, toolCalls };
}

/**
 * Cleans Step 1 prompt-redesign output: strips `<think>` tags, whitespace,
 * and accidental wrapping quotes or code fences. Returns empty string if nothing usable remains.
 */
export function cleanOptimizedPrompt(rawOutput: string): string {
  if (!rawOutput) return '';
  let text = parseThinkTags(rawOutput).content.trim();
  if (!text) return '';

  // Strip surrounding markdown code fences if the model wrapped the rewritten prompt
  const fenceMatch = text.match(/^```(?:\w+)?\s*\n?([\s\S]*?)\n?```$/);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }

  // Strip accidental single pair of outer matching double/single quotes
  if (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")))
  ) {
    text = text.slice(1, -1).trim();
  }

  return text;
}

/**
 * Parses a numbered plan (2-4 steps) from an Autonomous Loop planning call.
 */
export function parseAutonomousPlan(rawOutput: string): string[] {
  const cleaned = parseThinkTags(rawOutput).content.trim();
  if (!cleaned) return [];

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const steps: string[] = [];
  for (const line of lines) {
    const match = line.match(/^(?:\d+[.)]|[-*•]|Step\s*\d+:?)\s+(.+)$/i);
    if (match && match[1]) {
      const title = match[1].replace(/\*\*/g, '').trim();
      if (title.length > 3) steps.push(title);
    }
    if (steps.length >= 4) break;
  }

  if (steps.length < 2) {
    const fallbackLines = lines
      .map((l) => l.replace(/\*\*/g, '').trim())
      .filter((l) => l.length > 5 && !/^plan:?$/i.test(l))
      .slice(0, 3);
    if (fallbackLines.length >= 2) return fallbackLines;
  }

  return steps.slice(0, 4);
}

/**
 * Parses a single Server-Sent Events `data: ...` line (or raw JSON completion line) from
 * OpenAI Chat Completions, OpenAI Responses API, or Anthropic Messages API.
 */
export function parseSseLine(line: string, apiMode: ApiMode): SseDelta {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith(':') || trimmed.startsWith('event:')) {
    return {};
  }

  let payloadStr = '';
  let isSseData = false;

  if (trimmed.startsWith('data:')) {
    isSseData = true;
    payloadStr = trimmed.slice(5).trim();
  } else if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    // Support proxies or servers that return NDJSON / raw single-line JSON without `data:` prefix
    payloadStr = trimmed;
  } else {
    return {};
  }

  if (!payloadStr) return { isSseData };
  if (payloadStr === '[DONE]') {
    return { done: true, isSseData };
  }

  try {
    const json = JSON.parse(payloadStr) as Record<string, unknown>;

    // Surface embedded SSE error payloads instead of silently dropping them
    if (json.error) {
      if (typeof json.error === 'string') return { error: json.error, isSseData };
      if (typeof json.error === 'object' && json.error !== null) {
        const errObj = json.error as Record<string, unknown>;
        if (typeof errObj.message === 'string') return { error: errObj.message, isSseData };
      }
      return { error: 'Stream returned an upstream error.', isSseData };
    }

    // Anthropic Messages streaming
    if (apiMode === 'anthropic-messages' || json.type === 'content_block_delta' || json.type === 'message_stop') {
      if (json.type === 'message_stop') return { done: true, isSseData };
      if (json.type === 'content_block_delta' && json.delta && typeof json.delta === 'object') {
        const delta = json.delta as Record<string, unknown>;
        if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
          return { reasoningDelta: delta.thinking, isSseData };
        }
        if (typeof delta.text === 'string') {
          return { contentDelta: delta.text, isSseData };
        }
      }
      if (Array.isArray(json.content)) {
        const extracted = extractCompletionFromJson(json);
        return {
          contentDelta: extracted.content || undefined,
          reasoningDelta: extracted.reasoning || undefined,
          isSseData,
        };
      }
      return { isSseData };
    }

    // OpenAI Responses API streaming
    if (apiMode === 'responses' || (typeof json.type === 'string' && json.type.startsWith('response.'))) {
      if (json.type === 'response.completed') return { done: true, isSseData };
      if (json.type === 'response.output_text.delta' && typeof json.delta === 'string') {
        return { contentDelta: json.delta, isSseData };
      }
      if (json.type === 'response.reasoning_summary_text.delta' && typeof json.delta === 'string') {
        return { reasoningDelta: json.delta, isSseData };
      }
      if (typeof json.output_text === 'string') {
        return { contentDelta: json.output_text, isSseData };
      }
    }

    // Standard OpenAI Chat Completions / llama.cpp streaming AND non-streaming choice.message fallback
    if (Array.isArray(json.choices) && json.choices.length > 0) {
      const choice = json.choices[0] as Record<string, unknown>;
      const delta =
        choice.delta && typeof choice.delta === 'object'
          ? (choice.delta as Record<string, unknown>)
          : undefined;
      const message =
        choice.message && typeof choice.message === 'object'
          ? (choice.message as Record<string, unknown>)
          : undefined;

      const contentDelta =
        typeof delta?.content === 'string' && delta.content.length > 0
          ? delta.content
          : typeof message?.content === 'string' && message.content.length > 0
            ? message.content
            : typeof choice.text === 'string' && choice.text.length > 0
              ? choice.text
              : undefined;

      const reasoningDelta =
        typeof delta?.reasoning_content === 'string' && delta.reasoning_content.length > 0
          ? delta.reasoning_content
          : typeof delta?.reasoning === 'string' && delta.reasoning.length > 0
            ? delta.reasoning
            : typeof message?.reasoning_content === 'string' && message.reasoning_content.length > 0
              ? message.reasoning_content
              : typeof message?.reasoning === 'string' && message.reasoning.length > 0
                ? message.reasoning
                : undefined;

      const toolCallDeltas =
        extractToolCallsArray(delta?.tool_calls) ?? extractToolCallsArray(message?.tool_calls);

      return { contentDelta, reasoningDelta, toolCallDeltas, isSseData };
    }
  } catch {
    // Ignore malformed or partial JSON chunks
  }

  return { isSseData };
}

/**
 * Extracts text from either a standard JSON response body OR an SSE `data:` stream body
 * (handles proxies that ignore `stream: false` and still return SSE frames).
 */
export function extractCompletionFromBody(
  bodyText: string,
  apiMode: ApiMode
): { ok: true; content: string; reasoning: string } | { ok: false; error: string } {
  const trimmed = bodyText.trim();
  if (!trimmed) {
    return { ok: true, content: '', reasoning: '' };
  }

  // First try parsing as a single JSON document
  if (trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed) as Record<string, unknown>;
      const extracted = extractCompletionFromJson(data);
      if (extracted.error) {
        return { ok: false, error: extracted.error };
      }
      return { ok: true, content: extracted.content, reasoning: extracted.reasoning };
    } catch {
      // Fall through to line-by-line SSE/NDJSON parsing
    }
  }

  // Fallback: accumulate SSE `data:` lines or NDJSON lines
  let content = '';
  let reasoning = '';
  let sawAnyFrame = false;

  for (const line of trimmed.split(/\r?\n/)) {
    const delta = parseSseLine(line, apiMode);
    if (delta.error) return { ok: false, error: delta.error };
    if (delta.isSseData || delta.contentDelta || delta.reasoningDelta || delta.done) {
      sawAnyFrame = true;
    }
    if (delta.contentDelta) content += delta.contentDelta;
    if (delta.reasoningDelta) reasoning += delta.reasoningDelta;
    if (delta.done) break;
  }

  if (!sawAnyFrame) {
    return { ok: false, error: 'Endpoint returned an unreadable non-JSON response.' };
  }

  return { ok: true, content, reasoning };
}

export interface PromptSavings {
  origChars: number;
  optChars: number;
  savedChars: number;
  savedPercent: number;
  estTokensSaved: number;
}

export function computePromptSavings(original: string, optimized: string): PromptSavings {
  const origChars = original.trim().length;
  const optChars = optimized.trim().length;
  const savedChars = origChars - optChars;
  const savedPercent = origChars > 0 ? Math.round((savedChars / origChars) * 100) : 0;
  const estTokensSaved = Math.round(savedChars / 4);

  return {
    origChars,
    optChars,
    savedChars,
    savedPercent,
    estTokensSaved,
  };
}

export function generateChatTitle(firstMessage: string): string {
  const cleaned = firstMessage
    .replace(/\s+/g, ' ')
    .replace(/^[#>*`\-•\s]+/, '')
    .trim();
  if (!cleaned) return 'New Chat';
  if (cleaned.length <= 44) return cleaned;
  const cut = cleaned.slice(0, 44);
  const lastSpace = cut.lastIndexOf(' ');
  return `${lastSpace > 18 ? cut.slice(0, lastSpace) : cut}…`;
}
