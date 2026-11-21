import type {
  AgentModeSettings,
  ChatMessage,
  CustomEndpoint,
  MemoryItem,
  MessageErrorInfo,
  ToolCallRecord,
  ToolSettings,
} from '../types';
import {
  buildChatUrl,
  buildModelsUrl,
  buildRequestHeaders,
  classifyEndpointError,
  extractModelsFromResponse,
  normalizeEndpointUrl,
} from '../utils/endpointUtils';
import {
  cleanOptimizedPrompt,
  extractCompletionFromBody,
  extractCompletionFromJson,
  parseAutonomousPlan,
  parseSseLine,
  parseThinkTags,
} from '../utils/streamParser';
import { DEFAULT_AGENT_SYSTEM_PROMPT, DEFAULT_BALANCED_ASSISTANT_PROMPT } from '../utils/storage';
import { formatAttachmentsForPrompt } from '../utils/fileParser';
import {
  buildOpenAiToolsSchema,
  executeClientTool,
  type OpenAiToolDefinition,
} from './toolsEngine';

export const DEFAULT_ASSISTANT_SYSTEM_PROMPT = DEFAULT_BALANCED_ASSISTANT_PROMPT;

export interface TestEndpointResult {
  ok: boolean;
  models: string[];
  latencyMs: number;
  error?: MessageErrorInfo;
}

export async function testEndpointConnection(
  endpoint: Pick<CustomEndpoint, 'url' | 'apiKey' | 'apiMode' | 'discoverModels'>,
  timeoutMs = 12000
): Promise<TestEndpointResult> {
  const normalized = normalizeEndpointUrl(endpoint.url);
  if (!normalized) {
    return {
      ok: false,
      models: [],
      latencyMs: 0,
      error: {
        code: 'EMPTY_URL',
        message: 'Endpoint URL is required before testing.',
        hint: 'Paste your Ngrok URL ending in /v1 (e.g. https://xxxx.ngrok-free.app/v1).',
      },
    };
  }

  const modelsUrl = buildModelsUrl(normalized);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();

  try {
    const response = await fetch(modelsUrl, {
      method: 'GET',
      headers: buildRequestHeaders(endpoint.apiKey, endpoint.apiMode),
      signal: controller.signal,
    });

    const latencyMs = Math.round(performance.now() - started);
    const bodyText = await response.text();

    if (!response.ok) {
      return {
        ok: false,
        models: [],
        latencyMs,
        error: classifyEndpointError(response.status, bodyText),
      };
    }

    const trimmed = bodyText.trim().toLowerCase();
    if (trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html')) {
      return {
        ok: false,
        models: [],
        latencyMs,
        error: classifyEndpointError(200, bodyText),
      };
    }

    let models: string[] = [];
    try {
      const parsed = JSON.parse(bodyText);
      if (endpoint.discoverModels !== false) {
        models = extractModelsFromResponse(parsed);
      }
    } catch {
      return {
        ok: false,
        models: [],
        latencyMs,
        error: {
          code: 'INVALID_JSON',
          message: 'Server responded with HTTP 200, but the response was not valid JSON.',
          hint: 'Verify that the URL points to an OpenAI-compatible /v1 API.',
        },
      };
    }

    return {
      ok: true,
      models,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        models: [],
        latencyMs,
        error: classifyEndpointError(undefined, undefined, new Error('Request timeout')),
      };
    }
    return {
      ok: false,
      models: [],
      latencyMs,
      error: classifyEndpointError(undefined, undefined, err),
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export function buildSystemContextPrompt(params: {
  personaSystemPrompt?: string;
  memories?: MemoryItem[];
  compactedSummary?: string;
}): string {
  const parts: string[] = [
    (params.personaSystemPrompt || '').trim() || DEFAULT_ASSISTANT_SYSTEM_PROMPT,
  ];

  const activeMemories = (params.memories || []).filter(
    (m) => m.enabled && m.content.trim()
  );
  if (activeMemories.length > 0) {
    parts.push(
      `Persistent user context (apply naturally when relevant):\n${activeMemories
        .map((m) => `- ${m.content.trim()}`)
        .join('\n')}`
    );
  }

  if (params.compactedSummary && params.compactedSummary.trim()) {
    parts.push(
      `Summary of earlier conversation turns:\n${params.compactedSummary.trim()}`
    );
  }

  return parts.join('\n\n');
}

type WireMessage =
  | { role: 'system' | 'user' | 'assistant'; content: string | null; tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> }
  | { role: 'tool'; tool_call_id: string; name?: string; content: string };

interface PayloadOptions {
  temperature: number;
  maxTokens: number;
  stream: boolean;
  topP?: number;
  repeatPenalty?: number;
  enableThinking?: boolean;
  tools?: OpenAiToolDefinition[];
}

function buildPayload(
  endpoint: CustomEndpoint,
  modelId: string,
  messages: WireMessage[],
  options: PayloadOptions
): Record<string, unknown> {
  const effectiveModel = modelId.trim() || endpoint.defaultModel.trim() || 'default';

  if (endpoint.apiMode === 'anthropic-messages') {
    const systemParts = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content || '')
      .join('\n\n');
    const nonSystem = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'tool' ? 'user' : m.role,
        content: m.content || '',
      }));
    return {
      model: effectiveModel,
      max_tokens: options.maxTokens,
      temperature: options.temperature,
      ...(typeof options.topP === 'number' ? { top_p: options.topP } : {}),
      stream: options.stream,
      ...(systemParts ? { system: systemParts } : {}),
      messages: nonSystem,
    };
  }

  if (endpoint.apiMode === 'responses') {
    return {
      model: effectiveModel,
      input: messages,
      temperature: options.temperature,
      ...(typeof options.topP === 'number' ? { top_p: options.topP } : {}),
      max_output_tokens: options.maxTokens,
      stream: options.stream,
    };
  }

  // OpenAI Chat Completions ('chat-completions' or 'auto') — llama.cpp / vLLM / LM Studio compatible
  const payload: Record<string, unknown> = {
    model: effectiveModel,
    messages,
    temperature: options.temperature,
    max_tokens: options.maxTokens,
    stream: options.stream,
  };

  if (typeof options.topP === 'number') {
    payload.top_p = options.topP;
  }
  if (typeof options.repeatPenalty === 'number' && options.repeatPenalty !== 1.0) {
    payload.repeat_penalty = options.repeatPenalty;
  }
  if (typeof options.enableThinking === 'boolean') {
    payload.chat_template_kwargs = { enable_thinking: options.enableThinking };
  }
  if (options.tools && options.tools.length > 0) {
    payload.tools = options.tools;
    payload.tool_choice = 'auto';
  }

  return payload;
}

/**
 * Shared standalone non-streaming completion call to the active Custom Endpoint.
 */
async function runSingleCompletion(params: {
  endpoint: CustomEndpoint;
  modelId: string;
  messages: WireMessage[];
  temperature: number;
  maxTokens: number;
  enableThinking?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<
  | { ok: true; text: string }
  | { ok: false; aborted: boolean; error: MessageErrorInfo }
> {
  const { endpoint, modelId, messages, temperature, maxTokens, enableThinking, signal, timeoutMs = 25000 } = params;
  const url = buildChatUrl(endpoint.url, endpoint.apiMode);
  if (!url) {
    return {
      ok: false,
      aborted: false,
      error: {
        code: 'EMPTY_URL',
        message: 'No endpoint URL configured.',
        hint: 'Open Settings to configure your Ngrok endpoint URL.',
        isNgrokOffline: true,
      },
    };
  }

  const payload = buildPayload(endpoint, modelId, messages, {
    temperature,
    maxTokens,
    stream: false,
    enableThinking,
  });

  const controller = new AbortController();
  let timedOut = false;
  let userAborted = Boolean(signal?.aborted);

  const onUserAbort = () => {
    userAborted = true;
    controller.abort();
  };

  if (signal) {
    if (signal.aborted) {
      return { ok: false, aborted: true, error: { code: 'ABORTED', message: 'Request stopped.' } };
    }
    signal.addEventListener('abort', onUserAbort, { once: true });
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    let response = await fetch(url, {
      method: 'POST',
      headers: buildRequestHeaders(endpoint.apiKey, endpoint.apiMode),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    let bodyText = await response.text();

    // Compatibility retry if endpoint rejects optional `chat_template_kwargs` with HTTP 400/422
    if (!response.ok && (response.status === 400 || response.status === 422) && typeof enableThinking === 'boolean') {
      const fallbackPayload = buildPayload(endpoint, modelId, messages, {
        temperature,
        maxTokens,
        stream: false,
      });
      response = await fetch(url, {
        method: 'POST',
        headers: buildRequestHeaders(endpoint.apiKey, endpoint.apiMode),
        body: JSON.stringify(fallbackPayload),
        signal: controller.signal,
      });
      bodyText = await response.text();
    }

    if (!response.ok) {
      return { ok: false, aborted: false, error: classifyEndpointError(response.status, bodyText) };
    }

    const lower = bodyText.trim().toLowerCase();
    if (lower.startsWith('<!doctype html') || lower.startsWith('<html')) {
      return { ok: false, aborted: false, error: classifyEndpointError(200, bodyText) };
    }

    const extracted = extractCompletionFromBody(bodyText, endpoint.apiMode);
    if (!extracted.ok) {
      return {
        ok: false,
        aborted: false,
        error: {
          code: 'INVALID_RESPONSE',
          message: extracted.error,
        },
      };
    }

    return { ok: true, text: extracted.content };
  } catch (err) {
    if (userAborted) {
      return { ok: false, aborted: true, error: { code: 'ABORTED', message: 'Request stopped.' } };
    }
    if (timedOut) {
      return {
        ok: false,
        aborted: false,
        error: classifyEndpointError(undefined, undefined, new Error('Request timeout')),
      };
    }
    return { ok: false, aborted: false, error: classifyEndpointError(undefined, undefined, err) };
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onUserAbort);
  }
}

export type RedesignResult =
  | { ok: true; optimizedPrompt: string }
  | { ok: false; aborted: boolean; error: MessageErrorInfo };

/**
 * Step 1 of Agent Mode (Prompt Optimizer): isolated non-streaming helper that calls
 * `/chat/completions` with `stream: false` and returns ONLY a plain rewritten prompt string.
 * Never touches assistant message `content`. Returns '' on non-abort failure so Step 2
 * automatically falls back to rawText.
 */
export async function optimizePrompt(params: {
  endpoint: CustomEndpoint;
  modelId: string;
  rawText: string;
  agentSettings: AgentModeSettings;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<string> {
  const { endpoint, modelId, rawText, agentSettings, signal, timeoutMs = 25000 } = params;
  const systemPrompt = (agentSettings.systemPrompt || '').trim() || DEFAULT_AGENT_SYSTEM_PROMPT;

  const res = await runSingleCompletion({
    endpoint,
    modelId,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: rawText },
    ],
    temperature: 0.2,
    maxTokens: Math.min(512, agentSettings.maxTokens),
    enableThinking: false,
    signal,
    timeoutMs,
  });

  if (!res.ok) {
    if (res.aborted) {
      const abortErr = new Error('Prompt optimization stopped by user.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    return '';
  }

  return cleanOptimizedPrompt(res.text);
}

/**
 * Wrapper around `optimizePrompt` returning a structured RedesignResult for Preview & Edit mode.
 */
export async function runAgentPromptRedesign(
  endpoint: CustomEndpoint,
  modelId: string,
  rawPrompt: string,
  agentSettings: AgentModeSettings,
  signal?: AbortSignal,
  timeoutMs = 25000
): Promise<RedesignResult> {
  try {
    const cleaned = await optimizePrompt({
      endpoint,
      modelId,
      rawText: rawPrompt,
      agentSettings,
      signal,
      timeoutMs,
    });

    if (!cleaned) {
      return {
        ok: false,
        aborted: false,
        error: {
          code: 'EMPTY_OPTIMIZATION',
          message: 'Prompt optimizer returned an empty result.',
        },
      };
    }

    return { ok: true, optimizedPrompt: cleaned };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        aborted: true,
        error: { code: 'ABORTED', message: 'Request stopped.' },
      };
    }
    return {
      ok: false,
      aborted: false,
      error: classifyEndpointError(undefined, undefined, err),
    };
  }
}

/**
 * Autonomous Agent Loop — Step 1: Plan 2-4 clear numbered steps for a complex goal.
 */
export async function planAutonomousSteps(
  endpoint: CustomEndpoint,
  modelId: string,
  userGoal: string,
  signal?: AbortSignal
): Promise<{ ok: true; steps: string[] } | { ok: false; aborted: boolean; error: MessageErrorInfo }> {
  const res = await runSingleCompletion({
    endpoint,
    modelId,
    messages: [
      {
        role: 'system',
        content:
          'Break the user request into 2 to 4 concise, concrete sequential execution steps. Return ONLY a numbered list (1., 2., 3., ...), one short sentence per step, with no intro or outro.',
      },
      { role: 'user', content: userGoal },
    ],
    temperature: 0.25,
    maxTokens: 320,
    enableThinking: false,
    signal,
    timeoutMs: 30000,
  });

  if (!res.ok) return res;

  const parsed = parseAutonomousPlan(res.text);
  if (parsed.length === 0) {
    return {
      ok: true,
      steps: ['Analyze the requirements and key constraints', 'Draft and verify the solution'],
    };
  }
  return { ok: true, steps: parsed };
}

/**
 * Autonomous Agent Loop — Step 2: Execute a single planned step with prior scratchpad context.
 */
export async function executeAutonomousStep(params: {
  endpoint: CustomEndpoint;
  modelId: string;
  userGoal: string;
  stepTitle: string;
  stepIndex: number;
  totalSteps: number;
  priorFindings: Array<{ title: string; output: string }>;
  signal?: AbortSignal;
}): Promise<{ ok: true; output: string } | { ok: false; aborted: boolean; error: MessageErrorInfo }> {
  const contextText =
    params.priorFindings.length > 0
      ? `\n\nCompleted earlier steps:\n${params.priorFindings
          .map((f, i) => `Step ${i + 1} (${f.title}):\n${f.output}`)
          .join('\n\n')}`
      : '';

  const res = await runSingleCompletion({
    endpoint: params.endpoint,
    modelId: params.modelId,
    messages: [
      {
        role: 'system',
        content:
          'You are executing one step of a multi-step autonomous plan. Produce concise, factual, high-signal working notes for this specific step only.',
      },
      {
        role: 'user',
        content: `Overall goal: ${params.userGoal}${contextText}\n\nNow execute Step ${params.stepIndex} of ${params.totalSteps}: ${params.stepTitle}`,
      },
    ],
    temperature: 0.35,
    maxTokens: 900,
    enableThinking: false,
    signal: params.signal,
    timeoutMs: 45000,
  });

  if (!res.ok) return res;
  const cleaned = parseThinkTags(res.text).content.trim();
  return { ok: true, output: cleaned || 'Step completed.' };
}

/**
 * Smart Chat Compaction: summarizes older turns using the active Custom Endpoint.
 */
export async function compactConversationHistory(params: {
  endpoint: CustomEndpoint;
  modelId: string;
  existingSummary?: string;
  messagesToCompact: ChatMessage[];
}): Promise<{ ok: true; summary: string } | { ok: false; error: string }> {
  const transcript = params.messagesToCompact
    .filter((m) => !m.error && m.content.trim())
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 2000)}`)
    .join('\n\n');

  const input = [
    params.existingSummary ? `Previous recap:\n${params.existingSummary}\n\n` : '',
    `Recent turns to fold into recap:\n${transcript}`,
  ].join('');

  const res = await runSingleCompletion({
    endpoint: params.endpoint,
    modelId: params.modelId,
    messages: [
      {
        role: 'system',
        content:
          'Compress the conversation history into a tight, factual bullet-point memory recap (under 300 words) preserving key decisions, code details, constraints, and unresolved questions. Return only the recap.',
      },
      { role: 'user', content: input },
    ],
    temperature: 0.2,
    maxTokens: 600,
    enableThinking: false,
    timeoutMs: 35000,
  });

  if (!res.ok) return { ok: false, error: res.error.message };
  const cleaned = parseThinkTags(res.text).content.trim();
  if (!cleaned) return { ok: false, error: 'Model returned an empty compaction summary.' };
  return { ok: true, summary: cleaned };
}

/**
 * Auto-Save Personal Memories: extracts 0-2 enduring personal facts from the latest user turn.
 */
export async function extractNewMemories(params: {
  endpoint: CustomEndpoint;
  modelId: string;
  userMessage: string;
  existingMemories: MemoryItem[];
}): Promise<string[]> {
  if (params.userMessage.trim().length < 15) return [];

  const existingList = params.existingMemories
    .slice(0, 20)
    .map((m) => `- ${m.content}`)
    .join('\n');

  const res = await runSingleCompletion({
    endpoint: params.endpoint,
    modelId: params.modelId,
    messages: [
      {
        role: 'system',
        content:
          'Extract 0 to 2 enduring personal facts, preferences, tech stack details, or ongoing projects about the user from their message that are NOT already in existing memories. Return ONLY a JSON array of short strings (e.g. ["Prefers TypeScript and Tailwind CSS"]). If none, return [].',
      },
      {
        role: 'user',
        content: `Existing memories:\n${existingList || '(none)'}\n\nLatest user message:\n${params.userMessage}`,
      },
    ],
    temperature: 0.1,
    maxTokens: 200,
    enableThinking: false,
    timeoutMs: 20000,
  });

  if (!res.ok) return [];
  const cleaned = parseThinkTags(res.text).content.trim();
  const match = cleaned.match(/\[[\s\S]*\]/);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[0]);
    if (!Array.isArray(parsed)) return [];
    const existingLower = new Set(
      params.existingMemories.map((m) => m.content.trim().toLowerCase())
    );
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 4)
      .map((s) => s.trim())
      .filter((s) => !existingLower.has(s.toLowerCase()))
      .slice(0, 2);
  } catch {
    return [];
  }
}

export interface StreamCallbacks {
  onToken: (update: { content: string; reasoning: string; isThinking: boolean }) => void;
  onToolCallsUpdate?: (toolCalls: ToolCallRecord[]) => void;
  onComplete: (final: { content: string; reasoning: string; toolCalls?: ToolCallRecord[] }) => void;
  onError: (error: MessageErrorInfo) => void;
}

export interface StreamChatOptions {
  temperature: number;
  topP?: number;
  maxTokens: number;
  repeatPenalty?: number;
  enableThinking?: boolean;
  systemPrompt?: string;
  toolSettings?: ToolSettings;
}

interface PendingToolCall {
  id: string;
  name: string;
  arguments: string;
}

/**
 * Step 2 (and standard chat): streams the actual assistant answer using the active
 * Persona + Memories system prompt, optional live sampling parameters, and an
 * automatic OpenAI-compatible client-side tool-calling loop.
 */
export async function streamChatCompletion(
  endpoint: CustomEndpoint,
  modelId: string,
  history: ChatMessage[],
  options: StreamChatOptions,
  signal: AbortSignal,
  callbacks: StreamCallbacks
): Promise<void> {
  const url = buildChatUrl(endpoint.url, endpoint.apiMode);
  if (!url) {
    callbacks.onError({
      code: 'EMPTY_URL',
      message: 'No endpoint URL configured.',
      hint: 'Tap "Update Endpoint URL" to configure your Ngrok or OpenAI-compatible server.',
      isNgrokOffline: true,
    });
    return;
  }

  const conversationMessages: WireMessage[] = history
    .filter((m) => {
      if (m.error) return false;
      if (m.role === 'user') {
        return Boolean(
          m.content.trim() || m.promptUsed?.trim() || (m.attachments && m.attachments.length > 0)
        );
      }
      // Never send empty assistant turns into chat history (prevents llama.cpp template failures)
      return m.content.trim().length > 0;
    })
    .map((m) => {
      if (m.role === 'user') {
        const base = m.promptUsed || m.content;
        const withAttachments = formatAttachmentsForPrompt(base, m.attachments);
        return { role: 'user', content: withAttachments };
      }
      return { role: 'assistant', content: m.content };
    });

  const wireMessages: WireMessage[] = [
    { role: 'system', content: (options.systemPrompt || '').trim() || DEFAULT_ASSISTANT_SYSTEM_PROMPT },
    ...conversationMessages,
  ];

  const toolsSchema =
    options.toolSettings && endpoint.apiMode !== 'anthropic-messages'
      ? buildOpenAiToolsSchema(options.toolSettings)
      : [];

  const allToolRecords: ToolCallRecord[] = [];
  let accumReasoningAcrossRounds = '';
  let forceMinimalPayload = false;
  let forceDisableThinking = false;
  let retriedEmptyAfterThinking = false;

  const MAX_ROUNDS = 5;

  try {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      if (signal.aborted) return;

      const allowToolsThisRound =
        !forceMinimalPayload && toolsSchema.length > 0 && round < MAX_ROUNDS - 2;

      const buildCurrentPayload = (minimal: boolean) =>
        buildPayload(endpoint, modelId, wireMessages, {
          temperature: options.temperature,
          topP: minimal ? undefined : options.topP,
          maxTokens: options.maxTokens,
          repeatPenalty: minimal ? undefined : options.repeatPenalty,
          enableThinking: minimal
            ? undefined
            : forceDisableThinking
              ? false
              : options.enableThinking,
          stream: true,
          tools: !minimal && allowToolsThisRound ? toolsSchema : undefined,
        });

      let response = await fetch(url, {
        method: 'POST',
        headers: buildRequestHeaders(endpoint.apiKey, endpoint.apiMode),
        body: JSON.stringify(buildCurrentPayload(forceMinimalPayload)),
        signal,
      });

      // Automatic compatibility fallback if server rejects `tools`, `chat_template_kwargs`, or `repeat_penalty`
      if (
        !response.ok &&
        (response.status === 400 || response.status === 422) &&
        !forceMinimalPayload
      ) {
        const firstErrBody = await response.text().catch(() => '');
        const shouldRetryMinimal =
          allowToolsThisRound ||
          typeof options.enableThinking === 'boolean' ||
          typeof options.repeatPenalty === 'number';

        if (shouldRetryMinimal) {
          forceMinimalPayload = true;
          response = await fetch(url, {
            method: 'POST',
            headers: buildRequestHeaders(endpoint.apiKey, endpoint.apiMode),
            body: JSON.stringify(buildCurrentPayload(true)),
            signal,
          });
          if (!response.ok) {
            const retryErrBody = await response.text().catch(() => firstErrBody);
            callbacks.onError(classifyEndpointError(response.status, retryErrBody || firstErrBody));
            return;
          }
        } else {
          callbacks.onError(classifyEndpointError(response.status, firstErrBody));
          return;
        }
      }

      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        callbacks.onError(classifyEndpointError(response.status, bodyText));
        return;
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        const bodyText = await response.text().catch(() => '');
        callbacks.onError(classifyEndpointError(200, bodyText));
        return;
      }

      let accumulatedText = '';
      let roundExplicitReasoning = '';
      const roundToolCallsMap = new Map<number, PendingToolCall>();

      const emitState = () => {
        const parsed = parseThinkTags(accumulatedText);
        const combinedReasoning = [
          accumReasoningAcrossRounds,
          roundExplicitReasoning.trim(),
          parsed.reasoning,
        ]
          .filter(Boolean)
          .join('\n\n');
        const isThinking =
          parsed.isThinking || (Boolean(roundExplicitReasoning) && !parsed.content.trim());
        callbacks.onToken({
          content: parsed.content,
          reasoning: combinedReasoning,
          isThinking,
        });
      };

      const applyToolDeltas = (
        deltas: Array<{ index: number; id?: string; name?: string; argumentsDelta?: string }>
      ) => {
        for (const d of deltas) {
          const existing = roundToolCallsMap.get(d.index) ?? {
            id: d.id || `call_${round}_${d.index}`,
            name: '',
            arguments: '',
          };
          if (d.id) existing.id = d.id;
          if (d.name) existing.name += d.name;
          if (d.argumentsDelta) existing.arguments += d.argumentsDelta;
          roundToolCallsMap.set(d.index, existing);
        }
      };

      // Handle non-streaming JSON fallback gracefully if server ignores stream: true
      if (contentType.includes('application/json') || !response.body) {
        const bodyText = await response.text();
        try {
          const json = JSON.parse(bodyText) as Record<string, unknown>;
          const extracted = extractCompletionFromJson(json);
          if (extracted.error) {
            callbacks.onError({
              code: 'STREAM_ERROR',
              message: extracted.error,
              hint: 'Click Retry to try again or check your endpoint server logs.',
            });
            return;
          }
          accumulatedText = extracted.content;
          roundExplicitReasoning = extracted.reasoning;
          for (const tc of extracted.toolCalls) {
            roundToolCallsMap.set(tc.index, {
              id: tc.id || `call_${round}_${tc.index}`,
              name: tc.name,
              arguments: tc.arguments,
            });
          }
          if (accumulatedText || roundExplicitReasoning) {
            emitState();
          }
        } catch {
          callbacks.onError(classifyEndpointError(response.status, bodyText));
          return;
        }
      } else {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let rawBodyFallback = '';
        let sawAnySseData = false;
        let streamDone = false;

        try {
          while (!streamDone) {
            const { value, done } = await reader.read();
            if (done) break;

            const chunkText = decoder.decode(value, { stream: true });
            if (!sawAnySseData && rawBodyFallback.length < 2_000_000) {
              rawBodyFallback += chunkText;
            }
            buffer += chunkText;
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? '';

            for (const line of lines) {
              const delta = parseSseLine(line, endpoint.apiMode);
              if (delta.isSseData) sawAnySseData = true;
              if (delta.error) {
                callbacks.onError({
                  code: 'STREAM_ERROR',
                  message: delta.error,
                  hint: 'Click Retry to try again or check your endpoint server logs.',
                });
                return;
              }
              if (delta.done) {
                streamDone = true;
                break;
              }
              if (delta.toolCallDeltas) applyToolDeltas(delta.toolCallDeltas);
              if (delta.reasoningDelta) roundExplicitReasoning += delta.reasoningDelta;
              if (delta.contentDelta) accumulatedText += delta.contentDelta;
              if (delta.contentDelta || delta.reasoningDelta) emitState();
            }
          }

          if (!streamDone && buffer.trim()) {
            const delta = parseSseLine(buffer, endpoint.apiMode);
            if (delta.isSseData) sawAnySseData = true;
            if (delta.error) {
              callbacks.onError({
                code: 'STREAM_ERROR',
                message: delta.error,
                hint: 'Click Retry to try again or check your endpoint server logs.',
              });
              return;
            }
            if (delta.toolCallDeltas) applyToolDeltas(delta.toolCallDeltas);
            if (delta.reasoningDelta) roundExplicitReasoning += delta.reasoningDelta;
            if (delta.contentDelta) accumulatedText += delta.contentDelta;
            if (delta.contentDelta || delta.reasoningDelta) emitState();
          }
        } finally {
          if (streamDone) {
            void reader.cancel().catch(() => {});
          }
        }

        // Fallback: if proxy returned a multi-line JSON completion without `Content-Type: application/json`
        if (
          !sawAnySseData &&
          !accumulatedText &&
          !roundExplicitReasoning &&
          roundToolCallsMap.size === 0 &&
          rawBodyFallback.trim()
        ) {
          const trimmedRaw = rawBodyFallback.trim();
          const lowerRaw = trimmedRaw.toLowerCase();
          if (lowerRaw.startsWith('<!doctype html') || lowerRaw.startsWith('<html')) {
            callbacks.onError(classifyEndpointError(200, trimmedRaw));
            return;
          }
          if (trimmedRaw.startsWith('{')) {
            try {
              const json = JSON.parse(trimmedRaw) as Record<string, unknown>;
              const extracted = extractCompletionFromJson(json);
              if (extracted.error) {
                callbacks.onError({
                  code: 'STREAM_ERROR',
                  message: extracted.error,
                  hint: 'Click Retry to try again or check your endpoint server logs.',
                });
                return;
              }
              accumulatedText = extracted.content;
              roundExplicitReasoning = extracted.reasoning;
              for (const tc of extracted.toolCalls) {
                roundToolCallsMap.set(tc.index, {
                  id: tc.id || `call_${round}_${tc.index}`,
                  name: tc.name,
                  arguments: tc.arguments,
                });
              }
              if (accumulatedText || roundExplicitReasoning) {
                emitState();
              }
            } catch {
              // Fall through to empty-response handling below
            }
          }
        }
      }

      const pendingCalls = Array.from(roundToolCallsMap.values()).filter((tc) => tc.name.trim());
      if (pendingCalls.length > 0 && options.toolSettings && round < MAX_ROUNDS - 1) {
        const parsedRound = parseThinkTags(accumulatedText);
        const roundReasoning = [roundExplicitReasoning.trim(), parsedRound.reasoning]
          .filter(Boolean)
          .join('\n\n');
        if (roundReasoning) {
          accumReasoningAcrossRounds = [accumReasoningAcrossRounds, roundReasoning]
            .filter(Boolean)
            .join('\n\n');
        }

        // Append assistant tool_calls turn to wire history
        wireMessages.push({
          role: 'assistant',
          content: parsedRound.content || null,
          tool_calls: pendingCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.arguments || '{}' },
          })),
        });

        for (const tc of pendingCalls) {
          const record: ToolCallRecord = {
            id: tc.id,
            name: tc.name,
            args: tc.arguments || '{}',
            result: '',
            status: 'running',
          };
          allToolRecords.push(record);
          callbacks.onToolCallsUpdate?.([...allToolRecords]);

          const execRes = await executeClientTool(
            tc.name,
            tc.arguments || '{}',
            options.toolSettings,
            signal
          );
          record.result = execRes.output;
          record.status = execRes.ok ? 'done' : 'error';
          callbacks.onToolCallsUpdate?.([...allToolRecords]);

          wireMessages.push({
            role: 'tool',
            tool_call_id: tc.id,
            name: tc.name,
            content: execRes.output,
          });
        }

        // Continue loop immediately so model generates final answer using tool outputs
        continue;
      }

      const finalParsed = parseThinkTags(accumulatedText);
      const finalReasoning = [
        accumReasoningAcrossRounds,
        roundExplicitReasoning.trim(),
        finalParsed.reasoning,
      ]
        .filter(Boolean)
        .join('\n\n');

      // Recovery: if a thinking model (e.g. Qwen3) spent its turn only inside <think>/reasoning_content
      // with empty final content, automatically perform one follow-up turn with thinking disabled.
      if (!finalParsed.content.trim() && finalReasoning && !retriedEmptyAfterThinking && round < MAX_ROUNDS - 1) {
        retriedEmptyAfterThinking = true;
        forceDisableThinking = true;
        accumReasoningAcrossRounds = finalReasoning;
        continue;
      }

      if (!finalParsed.content.trim()) {
        callbacks.onError({
          code: 'EMPTY_RESPONSE',
          message: 'The model finished without returning an answer.',
          hint: finalReasoning
            ? 'The model used its output budget on reasoning before writing a final answer. Try clicking Retry or raising Max Tokens in Settings.'
            : 'Click Retry to try again or verify your model server is responding properly.',
        });
        return;
      }

      callbacks.onComplete({
        content: finalParsed.content,
        reasoning: finalReasoning,
        toolCalls: allToolRecords.length > 0 ? allToolRecords : undefined,
      });
      return;
    }

    callbacks.onError({
      code: 'TOOL_LOOP_LIMIT',
      message: 'Tool calling exceeded the maximum number of rounds without a final answer.',
      hint: 'Try disabling unneeded tools or rephrasing your request.',
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return;
    }
    callbacks.onError(classifyEndpointError(undefined, undefined, err));
  }
}
