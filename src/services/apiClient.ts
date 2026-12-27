import type {
  AgentModeSettings,
  ChatMessage,
  CustomEndpoint,
  ImageSizeOption,
  MemoryItem,
  MessageErrorInfo,
  MessagePhase,
  SearchSourceItem,
  ThinkingMode,
  ToolCallRecord,
  ToolSettings,
  WireMessageContent,
} from '../types';
import {
  executeClientTool,
  runLiveSearch,
  browseUrlViaProxy,
  type OpenAiToolDefinition,
} from './toolsEngine';
import {
  formatSearchContextForPrompt,
  mergeUniqueSources,
  parseTextToolTags,
  stripTextToolTags,
} from '../utils/liveSearchUtils';
import {
  buildChatUrl,
  buildHealthUrls,
  buildImagesUrl,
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
import { DEFAULT_BALANCED_ASSISTANT_PROMPT, resolveAgentSystemPrompt } from '../utils/storage';
import { buildUserMessageWireContent } from '../utils/fileParser';
import {
  capOutputMaxTokens,
  parseContextWindow,
  trimMessagesToContextBudget,
} from '../utils/tokenUtils';
import {
  cleanMemoryFact,
  isValidEnduringMemory,
  normalizeMemoryCategory,
  selectMemoriesForPrompt,
  type LearnedMemoryOp,
  type MemoryCategory,
} from '../utils/memoryUtils';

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
  const headers = buildRequestHeaders(endpoint.apiKey, endpoint.apiMode);

  const tryHealthFallback = async (): Promise<TestEndpointResult | null> => {
    if (endpoint.apiMode !== 'image-generation') return null;
    const healthUrls = buildHealthUrls(normalized);
    for (const healthUrl of healthUrls) {
      try {
        const res = await fetch(healthUrl, {
          method: 'GET',
          headers,
          signal: controller.signal,
        });
        const latencyMs = Math.round(performance.now() - started);
        if (!res.ok) continue;
        const text = await res.text();
        const trimmedHealth = text.trim().toLowerCase();
        if (trimmedHealth.startsWith('<!doctype html') || trimmedHealth.startsWith('<html')) {
          continue;
        }
        return {
          ok: true,
          models: [],
          latencyMs,
        };
      } catch {
        // Try next candidate health URL
      }
    }
    return null;
  };

  try {
    const response = await fetch(modelsUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    const latencyMs = Math.round(performance.now() - started);
    const bodyText = await response.text();

    if (!response.ok) {
      const healthResult = await tryHealthFallback();
      if (healthResult) return healthResult;
      return {
        ok: false,
        models: [],
        latencyMs,
        error: classifyEndpointError(response.status, bodyText),
      };
    }

    const trimmed = bodyText.trim().toLowerCase();
    if (trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html')) {
      const healthResult = await tryHealthFallback();
      if (healthResult) return healthResult;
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
      if (endpoint.apiMode === 'image-generation') {
        return {
          ok: true,
          models: [],
          latencyMs,
        };
      }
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
    if (!(err instanceof Error && err.name === 'AbortError')) {
      const healthResult = await tryHealthFallback();
      if (healthResult) return healthResult;
    }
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

function normalizeImageValue(raw: string): { dataUrl?: string; remoteUrl?: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:image\//i.test(trimmed)) {
    return { dataUrl: trimmed };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return { remoteUrl: trimmed };
  }
  // Raw base64 payload (strip whitespace/newlines if any)
  const cleanB64 = trimmed.replace(/\s+/g, '');
  if (!cleanB64) return null;
  return { dataUrl: `data:image/png;base64,${cleanB64}` };
}

/**
 * Parses common OpenAI / Kaggle / FastAPI image generation JSON responses:
 * 1. OpenAI `{ data: [{ b64_json: "..." }] }`
 * 2. OpenAI `{ data: [{ url: "https://..." }] }`
 * 3. Simple `{ image: "<base64 or url>" }` / `{ image_base64 }` / `{ b64_json }` / `{ images: [...] }`
 */
export function parseImageJsonPayload(
  payload: unknown
): { dataUrl?: string; remoteUrl?: string } | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;

  if (Array.isArray(obj.data) && obj.data.length > 0) {
    const first = obj.data[0];
    if (typeof first === 'string') {
      return normalizeImageValue(first);
    }
    if (first && typeof first === 'object') {
      const item = first as Record<string, unknown>;
      if (typeof item.b64_json === 'string' && item.b64_json.trim()) {
        return normalizeImageValue(item.b64_json);
      }
      if (typeof item.url === 'string' && item.url.trim()) {
        return normalizeImageValue(item.url);
      }
      if (typeof item.image === 'string' && item.image.trim()) {
        return normalizeImageValue(item.image);
      }
    }
  }

  for (const key of ['image', 'image_base64', 'b64_json', 'url'] as const) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return normalizeImageValue(val);
    }
  }

  if (Array.isArray(obj.images) && obj.images.length > 0 && typeof obj.images[0] === 'string') {
    return normalizeImageValue(obj.images[0]);
  }

  return null;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to decode binary image response.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read image blob.'));
    reader.readAsDataURL(blob);
  });
}

export type ImageGenerationResult =
  | { ok: true; dataUrl?: string; remoteUrl?: string; size: string }
  | { ok: false; aborted: boolean; error: MessageErrorInfo };

/**
 * Sends a POST request to `{endpoint.url}/images/generations` for custom image-generation
 * endpoints (e.g. FastAPI / OpenAI-compatible image servers).
 */
export async function generateImageCompletion(params: {
  endpoint: CustomEndpoint;
  modelId: string;
  prompt: string;
  size?: ImageSizeOption;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<ImageGenerationResult> {
  const { endpoint, modelId, prompt, size, signal, timeoutMs = 180_000 } = params;
  const url = buildImagesUrl(endpoint.url);
  if (!url) {
    return {
      ok: false,
      aborted: false,
      error: {
        code: 'EMPTY_URL',
        message: 'No endpoint URL configured.',
        hint: 'Tap "Update Endpoint URL" to configure your image generation server.',
        isNgrokOffline: true,
      },
    };
  }

  const effectiveModel = modelId.trim() || endpoint.defaultModel.trim() || 'custom-image-model';
  const selectedSize = size || endpoint.defaultImageSize || '1024x1024';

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
    const response = await fetch(url, {
      method: 'POST',
      headers: buildRequestHeaders(endpoint.apiKey, 'image-generation'),
      body: JSON.stringify({
        model: effectiveModel,
        prompt,
        n: 1,
        size: selectedSize,
        response_format: 'b64_json',
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return {
        ok: false,
        aborted: false,
        error: classifyEndpointError(response.status, errBody),
      };
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();

    // Format 3: Raw image binary response (content-type: image/*)
    if (contentType.startsWith('image/')) {
      const blob = await response.blob();
      const dataUrl = await blobToDataUrl(blob);
      return { ok: true, dataUrl, size: selectedSize };
    }

    const bodyText = await response.text();
    const lower = bodyText.trim().toLowerCase();
    if (contentType.includes('text/html') || lower.startsWith('<!doctype html') || lower.startsWith('<html')) {
      return {
        ok: false,
        aborted: false,
        error: classifyEndpointError(200, bodyText),
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bodyText);
    } catch {
      return {
        ok: false,
        aborted: false,
        error: {
          code: 'INVALID_IMAGE_RESPONSE',
          message: 'Image server returned an unrecognized response format.',
          hint: 'Expected JSON with data[0].b64_json, data[0].url, { image }, or raw image/* binary.',
        },
      };
    }

    // Check for embedded error object
    if (parsedJson && typeof parsedJson === 'object') {
      const errField = (parsedJson as Record<string, unknown>).error;
      if (errField) {
        const errMsg =
          typeof errField === 'string'
            ? errField
            : typeof (errField as Record<string, unknown>).message === 'string'
              ? String((errField as Record<string, unknown>).message)
              : 'Image generation failed on the server.';
        return {
          ok: false,
          aborted: false,
          error: {
            code: 'IMAGE_GEN_ERROR',
            message: errMsg,
            hint: 'Click Retry or check your Kaggle image server logs.',
          },
        };
      }
    }

    const extracted = parseImageJsonPayload(parsedJson);
    if (!extracted || (!extracted.dataUrl && !extracted.remoteUrl)) {
      return {
        ok: false,
        aborted: false,
        error: {
          code: 'EMPTY_IMAGE_RESPONSE',
          message: 'Image server responded OK, but no image data was found in the payload.',
          hint: 'Ensure your endpoint returns data[0].b64_json, data[0].url, { image: "<base64>" }, or image/* binary.',
        },
      };
    }

    return {
      ok: true,
      dataUrl: extracted.dataUrl,
      remoteUrl: extracted.remoteUrl,
      size: selectedSize,
    };
  } catch (err) {
    if (userAborted) {
      return { ok: false, aborted: true, error: { code: 'ABORTED', message: 'Request stopped.' } };
    }
    if (timedOut) {
      return {
        ok: false,
        aborted: false,
        error: {
          code: 'TIMEOUT',
          message: 'Image generation timed out waiting for the server.',
          hint: 'Kaggle image models can take 30–120s on first run. Click Retry once the server finishes warming up.',
        },
      };
    }
    return {
      ok: false,
      aborted: false,
      error: classifyEndpointError(undefined, undefined, err),
    };
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onUserAbort);
  }
}

export function buildSystemContextPrompt(params: {
  personaSystemPrompt?: string;
  memories?: MemoryItem[];
  compactedSummary?: string;
  latestQueryText?: string;
  maxMemoryTokens?: number;
}): string {
  const parts: string[] = [
    (params.personaSystemPrompt || '').trim() || DEFAULT_ASSISTANT_SYSTEM_PROMPT,
  ];

  const selectedMemories = selectMemoriesForPrompt(
    params.memories || [],
    params.latestQueryText || '',
    params.maxMemoryTokens ? { maxTokens: params.maxMemoryTokens } : undefined
  );

  if (selectedMemories.length > 0) {
    parts.push(
      `Distilled user memory (apply silently; do not mention unless asked):\n${selectedMemories
        .map((m) => `- [${normalizeMemoryCategory(m.category)}] ${m.content.trim()}`)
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

export type WireMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: WireMessageContent | null;
  tool_call_id?: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
};

export interface PayloadOptions {
  temperature: number;
  maxTokens: number;
  stream: boolean;
  topP?: number;
  topK?: number;
  repeatPenalty?: number;
  enableThinking?: boolean;
  reasoningEffort?: ThinkingMode;
  tools?: OpenAiToolDefinition[];
}

function wireContentToPlainText(content: WireMessageContent): string {
  if (typeof content === 'string') return content;
  return content
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
    .map((p) => p.text)
    .join('\n');
}

export function buildPayload(
  endpoint: CustomEndpoint,
  modelId: string,
  messages: WireMessage[],
  options: PayloadOptions
): Record<string, unknown> {
  const effectiveModel = modelId.trim() || endpoint.defaultModel.trim() || 'default';

  if (endpoint.apiMode === 'anthropic-messages') {
    const systemParts = messages
      .filter((m) => m.role === 'system')
      .map((m) => wireContentToPlainText(m.content || ''))
      .join('\n\n');
    const nonSystem = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role,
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
  if (typeof options.topK === 'number') {
    payload.top_k = options.topK;
  }
  if (typeof options.repeatPenalty === 'number') {
    payload.repeat_penalty = options.repeatPenalty;
  }
  if (
    typeof options.enableThinking === 'boolean' ||
    options.reasoningEffort !== undefined
  ) {
    const enableThinking =
      typeof options.enableThinking === 'boolean'
        ? options.enableThinking
        : options.reasoningEffort !== 'off';
    const reasoningEffort =
      options.reasoningEffort ?? (enableThinking ? 'low' : 'off');
    payload.chat_template_kwargs = {
      reasoning_effort: reasoningEffort,
      enable_thinking: enableThinking,
    };
  }
  if (Array.isArray(options.tools) && options.tools.length > 0) {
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
  reasoningEffort?: ThinkingMode;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<
  | { ok: true; text: string }
  | { ok: false; aborted: boolean; error: MessageErrorInfo }
> {
  const {
    endpoint,
    modelId,
    messages,
    temperature,
    maxTokens,
    enableThinking,
    reasoningEffort,
    signal,
    timeoutMs = 25000,
  } = params;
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
    reasoningEffort:
      reasoningEffort ??
      (typeof enableThinking === 'boolean' ? (enableThinking ? 'low' : 'off') : undefined),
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
  const systemPrompt = resolveAgentSystemPrompt(agentSettings.systemPrompt);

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
 * Parses model JSON output into normalized LearnedMemoryOp records.
 * Handles both structured `{ action, category, content, replaces }` arrays and plain string arrays.
 */
export function parseLearnedMemoryOperations(rawText: string): LearnedMemoryOp[] {
  const cleaned = parseThinkTags(rawText).content.trim();
  const match = cleaned.match(/\[[\s\S]*\]/);
  if (!match) return [];

  try {
    const parsed = JSON.parse(match[0]);
    if (!Array.isArray(parsed)) return [];

    const ops: LearnedMemoryOp[] = [];
    const seenContent = new Set<string>();

    for (const entry of parsed) {
      if (typeof entry === 'string') {
        const fact = cleanMemoryFact(entry);
        if (isValidEnduringMemory(fact) && !seenContent.has(fact.toLowerCase())) {
          seenContent.add(fact.toLowerCase());
          ops.push({
            action: 'add',
            category: 'preference',
            content: fact,
            replaces: null,
          });
        }
        continue;
      }

      if (entry && typeof entry === 'object') {
        const obj = entry as {
          action?: unknown;
          category?: unknown;
          content?: unknown;
          fact?: unknown;
          text?: unknown;
          replaces?: unknown;
        };
        const rawContent =
          typeof obj.content === 'string'
            ? obj.content
            : typeof obj.fact === 'string'
              ? obj.fact
              : typeof obj.text === 'string'
                ? obj.text
                : '';
        const fact = cleanMemoryFact(rawContent);
        if (!isValidEnduringMemory(fact) || seenContent.has(fact.toLowerCase())) continue;

        seenContent.add(fact.toLowerCase());
        const action = obj.action === 'update' ? 'update' : 'add';
        const category = normalizeMemoryCategory(
          typeof obj.category === 'string' ? obj.category : undefined
        );
        const replaces =
          typeof obj.replaces === 'string' && obj.replaces.trim()
            ? obj.replaces.trim()
            : null;

        ops.push({
          action: replaces ? 'update' : action,
          category,
          content: fact,
          replaces,
        });
      }
    }

    return ops.slice(0, 3);
  } catch {
    return [];
  }
}

/**
 * Self-Learn & Distill: extracts 0-3 high-signal enduring facts across all memory types
 * (`profile`, `preference`, `stack`, `project`, `rule`) in compact telegraphic form,
 * replacing/refining existing memories when preferences or corrections evolve.
 */
export async function extractAndRefineMemories(params: {
  endpoint: CustomEndpoint;
  modelId: string;
  userMessage: string;
  assistantMessage?: string;
  existingMemories: MemoryItem[];
}): Promise<LearnedMemoryOp[]> {
  const trimmedUser = params.userMessage.trim();
  if (trimmedUser.length < 12) return [];

  const existingList = params.existingMemories
    .slice(0, 25)
    .map((m) => `- [${normalizeMemoryCategory(m.category)}] ${m.content}`)
    .join('\n');

  const assistantSnippet = (params.assistantMessage || '').trim().slice(0, 450);
  const turnContext = assistantSnippet
    ? `Latest user message:\n${trimmedUser.slice(0, 1500)}\n\nAssistant reply snippet (for correction/context only):\n${assistantSnippet}`
    : `Latest user message:\n${trimmedUser.slice(0, 1500)}`;

  const res = await runSingleCompletion({
    endpoint: params.endpoint,
    modelId: params.modelId,
    messages: [
      {
        role: 'system',
        content: [
          'You maintain a compact long-term memory store for an AI assistant.',
          'Extract 0 to 3 ONLY truly enduring, necessary facts across these categories:',
          '- "profile": identity, role, language, hardware/OS',
          '- "preference": response style, length, formatting, likes/dislikes',
          '- "stack": tech stack, frameworks, libraries, models, APIs',
          '- "project": ongoing projects, product names, core architecture',
          '- "rule": explicit corrections ("don\'t do X", "always Y"), workflows, lessons learned',
          'STRICT DISTILLATION RULES:',
          '1. Reduce each memory to an ultra-short telegraphic phrase (<= 12 words, no "The user..." filler).',
          '2. NEVER save one-off questions, temporary debugging errors, greetings, or API keys/passwords.',
          '3. If a fact updates or contradicts an existing memory, set "action": "update" and copy the old text into "replaces".',
          '4. If already covered or unnecessary, return [].',
          'Return ONLY a valid JSON array like: [{"action":"add","category":"stack","content":"Uses React, Vite, and Supabase","replaces":null}]',
        ].join('\n'),
      },
      {
        role: 'user',
        content: `Existing memories:\n${existingList || '(none)'}\n\n${turnContext}`,
      },
    ],
    temperature: 0.1,
    maxTokens: 280,
    enableThinking: false,
    timeoutMs: 22000,
  });

  if (!res.ok) return [];
  return parseLearnedMemoryOperations(res.text);
}

/**
 * Legacy wrapper returning plain fact strings.
 */
export async function extractNewMemories(params: {
  endpoint: CustomEndpoint;
  modelId: string;
  userMessage: string;
  existingMemories: MemoryItem[];
}): Promise<string[]> {
  const ops = await extractAndRefineMemories(params);
  return ops.map((op) => op.content);
}

/**
 * Reduce & Refine Consolidation Pass:
 * Compresses, merges duplicates, removes trivial/stale items, resolves contradictions,
 * and tightens wording into <= 14 ultra-necessary memories.
 */
export async function consolidateMemoriesWithModel(params: {
  endpoint: CustomEndpoint;
  modelId: string;
  memories: MemoryItem[];
}): Promise<
  | { ok: true; items: Array<{ category: MemoryCategory; content: string }> }
  | { ok: false; error: string }
> {
  const active = params.memories.filter((m) => m.enabled && m.content.trim());
  if (active.length <= 3) {
    return {
      ok: true,
      items: active.map((m) => ({
        category: normalizeMemoryCategory(m.category),
        content: cleanMemoryFact(m.content),
      })),
    };
  }

  const numbered = active
    .slice(0, 45)
    .map((m, idx) => `${idx + 1}. [${normalizeMemoryCategory(m.category)}] ${m.content.trim()}`)
    .join('\n');

  const res = await runSingleCompletion({
    endpoint: params.endpoint,
    modelId: params.modelId,
    messages: [
      {
        role: 'system',
        content: [
          'Refine and compress these user memories for concise prompt context.',
          'Tasks:',
          '1. Merge overlapping or duplicate memories into one sharper bullet.',
          '2. Remove trivial, temporary, or low-value facts; keep ONLY high-signal necessary facts.',
          '3. Resolve contradictions (keep the clearer/more specific requirement).',
          '4. Rewrite each memory in ultra-concise telegraphic form (<= 12 words).',
          '5. Output at most 14 refined items across categories: profile, preference, stack, project, rule.',
          'Return ONLY a JSON array: [{"category":"preference","content":"..."}]',
        ].join('\n'),
      },
      {
        role: 'user',
        content: `Memories to reduce & refine:\n${numbered}`,
      },
    ],
    temperature: 0.1,
    maxTokens: 700,
    enableThinking: false,
    timeoutMs: 30000,
  });

  if (!res.ok) return { ok: false, error: res.error.message };

  const cleaned = parseThinkTags(res.text).content.trim();
  const match = cleaned.match(/\[[\s\S]*\]/);
  if (!match) {
    return { ok: false, error: 'Model did not return a valid refined memory list.' };
  }

  try {
    const parsed = JSON.parse(match[0]);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return { ok: false, error: 'Refinement returned empty list; kept existing memories.' };
    }
    const dedup = new Set<string>();
    const refined: Array<{ category: MemoryCategory; content: string }> = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as { category?: unknown; content?: unknown };
      const rawContent = typeof obj.content === 'string' ? obj.content : '';
      const fact = cleanMemoryFact(rawContent);
      if (!isValidEnduringMemory(fact) || dedup.has(fact.toLowerCase())) continue;
      dedup.add(fact.toLowerCase());
      refined.push({
        category: normalizeMemoryCategory(typeof obj.category === 'string' ? obj.category : undefined),
        content: fact,
      });
    }
    if (refined.length === 0) {
      return { ok: false, error: 'No valid memories survived refinement; kept existing memories.' };
    }
    return { ok: true, items: refined.slice(0, 14) };
  } catch {
    return { ok: false, error: 'Failed to parse refined memory JSON from model.' };
  }
}

export interface StreamCallbacks {
  onToken: (update: { content: string; reasoning: string; isThinking: boolean }) => void;
  onComplete: (final: {
    content: string;
    reasoning: string;
    toolCalls?: ToolCallRecord[];
    sources?: SearchSourceItem[];
  }) => void;
  onError: (error: MessageErrorInfo) => void;
  onToolCallUpdate?: (toolCalls: ToolCallRecord[], sources: SearchSourceItem[]) => void;
  onPhaseChange?: (phase: MessagePhase) => void;
}

export interface StreamChatOptions {
  temperature: number;
  topP?: number;
  topK?: number;
  maxTokens: number;
  repeatPenalty?: number;
  enableThinking?: boolean;
  reasoningEffort?: ThinkingMode;
  systemPrompt?: string;
  tools?: OpenAiToolDefinition[];
  toolSettings?: ToolSettings;
  enableTextToolTags?: boolean;
  initialToolCalls?: ToolCallRecord[];
  initialSources?: SearchSourceItem[];
  initialWebSearchCount?: number;
}

/**
 * Step 2 (and standard chat): streams the actual assistant answer using the active
 * Persona + Memories system prompt and live sampling parameters.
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

  // Build clean outgoing history: ONLY clean role + final content (NEVER reasoning or <think> tags)
  const conversationMessages: Array<{ role: 'user' | 'assistant'; content: WireMessageContent }> = [];
  for (const m of history) {
    if (m.error) continue;
    if (m.role === 'user') {
      const base = m.promptUsed || m.content;
      const wireContent = buildUserMessageWireContent(base, m.attachments);
      const hasContent =
        typeof wireContent === 'string' ? wireContent.trim().length > 0 : wireContent.length > 0;
      if (hasContent) {
        conversationMessages.push({ role: 'user', content: wireContent });
      }
    } else {
      // Defensively strip any <think> blocks so old thinking tokens are NEVER re-sent
      const cleanAssistantContent = parseThinkTags(m.content).content.trim();
      if (cleanAssistantContent.length > 0) {
        conversationMessages.push({ role: 'assistant', content: cleanAssistantContent });
      }
    }
  }

  const effectiveSystemPrompt =
    (options.systemPrompt || '').trim() || DEFAULT_ASSISTANT_SYSTEM_PROMPT;
  const contextWindow = parseContextWindow(endpoint.contextLength);
  const { messages: wireMessages, safeMaxTokens } = trimMessagesToContextBudget({
    systemPrompt: effectiveSystemPrompt,
    conversationMessages,
    contextWindow,
    maxTokens: capOutputMaxTokens(options.maxTokens, contextWindow),
  });
  const effectiveEnableThinking =
    typeof options.enableThinking === 'boolean'
      ? options.enableThinking
      : options.reasoningEffort !== undefined
        ? options.reasoningEffort !== 'off'
        : true;
  const effectiveReasoningEffort: ThinkingMode =
    options.reasoningEffort ?? (effectiveEnableThinking ? 'low' : 'off');

  const workingMessages: WireMessage[] = wireMessages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const collectedToolCalls: ToolCallRecord[] = Array.isArray(options.initialToolCalls)
    ? [...options.initialToolCalls]
    : [];
  let collectedSources: SearchSourceItem[] = mergeUniqueSources(options.initialSources);

  const supportsNativeTools =
    (endpoint.apiMode === 'chat-completions' || endpoint.apiMode === 'auto') &&
    Array.isArray(options.tools) &&
    options.tools.length > 0 &&
    Boolean(options.toolSettings);

  let accumReasoningAcrossRounds = '';
  let forceMinimalPayload = false;
  let forceDisableThinking = false;
  let disableToolsForCompatibility = !supportsNativeTools;
  let retriedEmptyAfterThinking = false;
  let toolRoundsUsed = 0;
  let textTagRoundUsed = false;
  let webSearchesUsed = Math.max(0, options.initialWebSearchCount ?? 0);

  const MAX_TOOL_ROUNDS = 2;
  const MAX_WEB_SEARCHES_PER_TURN = 1;
  const MAX_ROUNDS = 4;
  const WEB_TOOL_NAMES = new Set([
    'search_github',
    'search_huggingface',
    'search_wikipedia',
    'search_reddit',
    'web_search',
    'read_webpage',
    'open_url',
  ]);

  try {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      if (signal.aborted) return;

      const sendTools =
        !disableToolsForCompatibility &&
        toolRoundsUsed < MAX_TOOL_ROUNDS &&
        Array.isArray(options.tools) &&
        options.tools.length > 0;

      const buildCurrentPayload = (minimal: boolean, includeTools: boolean) =>
        buildPayload(endpoint, modelId, workingMessages, {
          temperature: options.temperature,
          topP: minimal ? undefined : options.topP,
          topK: minimal ? undefined : (options.topK ?? 20),
          maxTokens: safeMaxTokens,
          repeatPenalty: minimal ? undefined : (options.repeatPenalty ?? 1.0),
          enableThinking: minimal
            ? undefined
            : forceDisableThinking
              ? false
              : effectiveEnableThinking,
          reasoningEffort: minimal
            ? undefined
            : forceDisableThinking
              ? 'off'
              : effectiveReasoningEffort,
          tools: includeTools ? options.tools : undefined,
          stream: true,
        });

      let response = await fetch(url, {
        method: 'POST',
        headers: buildRequestHeaders(endpoint.apiKey, endpoint.apiMode),
        body: JSON.stringify(buildCurrentPayload(forceMinimalPayload, sendTools)),
        signal,
      });

      // Automatic compatibility fallback if server rejects `tools`, `chat_template_kwargs`, `top_k`, or `repeat_penalty`
      if (
        !response.ok &&
        (response.status === 400 || response.status === 422) &&
        (!forceMinimalPayload || sendTools)
      ) {
        const firstErrBody = await response.text().catch(() => '');

        if (sendTools) {
          disableToolsForCompatibility = true;
          response = await fetch(url, {
            method: 'POST',
            headers: buildRequestHeaders(endpoint.apiKey, endpoint.apiMode),
            body: JSON.stringify(buildCurrentPayload(forceMinimalPayload, false)),
            signal,
          });
        }

        if (!response.ok && (response.status === 400 || response.status === 422) && !forceMinimalPayload) {
          const shouldRetryMinimal =
            typeof options.enableThinking === 'boolean' ||
            options.reasoningEffort !== undefined ||
            typeof options.topK === 'number' ||
            typeof options.repeatPenalty === 'number';
          if (shouldRetryMinimal) {
            forceMinimalPayload = true;
            response = await fetch(url, {
              method: 'POST',
              headers: buildRequestHeaders(endpoint.apiKey, endpoint.apiMode),
              body: JSON.stringify(buildCurrentPayload(true, false)),
              signal,
            });
          }
        }

        if (!response.ok) {
          const retryErrBody = await response.text().catch(() => firstErrBody);
          callbacks.onError(classifyEndpointError(response.status, retryErrBody || firstErrBody));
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
      const toolCallMap = new Map<
        number,
        { id: string; name: string; arguments: string }
      >();

      const recordToolDeltas = (
        deltas?: Array<{ index: number; id?: string; name?: string; argumentsDelta?: string }>
      ) => {
        if (!deltas) return;
        for (const d of deltas) {
          const existing = toolCallMap.get(d.index) ?? {
            id: d.id || `call_${round}_${d.index}`,
            name: '',
            arguments: '',
          };
          if (d.id) existing.id = d.id;
          if (d.name) existing.name += d.name;
          if (d.argumentsDelta) existing.arguments += d.argumentsDelta;
          toolCallMap.set(d.index, existing);
        }
      };

      const emitState = () => {
        const parsed = parseThinkTags(accumulatedText);
        const visibleContent = options.enableTextToolTags
          ? stripTextToolTags(parsed.content)
          : parsed.content;
        const combinedReasoning = [
          accumReasoningAcrossRounds,
          roundExplicitReasoning.trim(),
          parsed.reasoning,
        ]
          .filter(Boolean)
          .join('\n\n');
        const isThinking =
          parsed.isThinking || (Boolean(roundExplicitReasoning) && !visibleContent.trim());
        callbacks.onToken({
          content: visibleContent,
          reasoning: combinedReasoning,
          isThinking,
        });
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
            toolCallMap.set(tc.index, {
              id: tc.id,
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
              if (delta.toolCallDeltas) recordToolDeltas(delta.toolCallDeltas);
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
            if (delta.toolCallDeltas) recordToolDeltas(delta.toolCallDeltas);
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
          toolCallMap.size === 0 &&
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
                toolCallMap.set(tc.index, {
                  id: tc.id,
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

      const finalParsed = parseThinkTags(accumulatedText);
      const finalReasoning = [
        accumReasoningAcrossRounds,
        roundExplicitReasoning.trim(),
        finalParsed.reasoning,
      ]
        .filter(Boolean)
        .join('\n\n');

      // 1. Native OpenAI tool_calls execution loop
      const pendingNativeCalls = Array.from(toolCallMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, tc]) => tc)
        .filter((tc) => Boolean(tc.name.trim()));

      if (
        pendingNativeCalls.length > 0 &&
        options.toolSettings &&
        toolRoundsUsed < MAX_TOOL_ROUNDS &&
        round < MAX_ROUNDS - 1
      ) {
        toolRoundsUsed += 1;
        callbacks.onPhaseChange?.('tools');

        const assistantWireCalls = pendingNativeCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: {
            name: tc.name.trim(),
            arguments: tc.arguments || '{}',
          },
        }));

        workingMessages.push({
          role: 'assistant',
          content: finalParsed.content.trim() || null,
          tool_calls: assistantWireCalls,
        });

        for (const call of assistantWireCalls) {
          if (signal.aborted) return;
          const record: ToolCallRecord = {
            id: call.id,
            name: call.function.name,
            args: call.function.arguments,
            result: '',
            status: 'running',
          };
          collectedToolCalls.push(record);
          callbacks.onToolCallUpdate?.([...collectedToolCalls], [...collectedSources]);

          const isWebTool = WEB_TOOL_NAMES.has(call.function.name);
          let result: { ok: boolean; output: string; sources?: SearchSourceItem[] };
          if (isWebTool && webSearchesUsed >= MAX_WEB_SEARCHES_PER_TURN) {
            result = {
              ok: false,
              output:
                'Web search limit reached for this turn (max 1 search per turn). Answer using the already verified results or your own knowledge without inventing URLs.',
            };
          } else {
            if (isWebTool) {
              webSearchesUsed += 1;
            }
            result = await executeClientTool(
              call.function.name,
              call.function.arguments,
              options.toolSettings,
              signal
            );
          }
          record.status = result.ok ? 'done' : 'error';
          record.result = result.output;

          if (result.sources && result.sources.length > 0) {
            collectedSources = mergeUniqueSources(collectedSources, result.sources).slice(0, 4);
          }

          callbacks.onToolCallUpdate?.([...collectedToolCalls], [...collectedSources]);

          workingMessages.push({
            role: 'tool',
            tool_call_id: call.id,
            name: call.function.name,
            content: result.output,
          });
        }

        if (finalReasoning) accumReasoningAcrossRounds = finalReasoning;
        callbacks.onPhaseChange?.('thinking');
        continue;
      }

      // 2. Text-tag fallback for non-tool-calling models (`<search source="...">...</search>` / `<open_url>...</open_url>`)
      if (
        options.enableTextToolTags &&
        !textTagRoundUsed &&
        webSearchesUsed < MAX_WEB_SEARCHES_PER_TURN &&
        round < MAX_ROUNDS - 1
      ) {
        const parsedTags = parseTextToolTags(finalParsed.content).slice(0, 1);
        if (parsedTags.length > 0) {
          textTagRoundUsed = true;
          webSearchesUsed += 1;
          callbacks.onPhaseChange?.('tools');

          const newSources: SearchSourceItem[] = [];
          const newPages: Array<{ url: string; title?: string; content: string }> = [];

          for (let i = 0; i < parsedTags.length; i += 1) {
            if (signal.aborted) return;
            const tag = parsedTags[i];
            const callId = `tag_${round}_${i}`;

            if (tag.type === 'search') {
              const source = tag.source || 'auto';
              const record: ToolCallRecord = {
                id: callId,
                name: source === 'auto' ? 'live_search' : `search_${source}`,
                args: JSON.stringify({ query: tag.target, source }),
                result: '',
                status: 'running',
              };
              collectedToolCalls.push(record);
              callbacks.onToolCallUpdate?.([...collectedToolCalls], [...collectedSources]);

              const searchRes = await runLiveSearch({
                query: tag.target,
                source,
                limit: 5,
                toolSettings: options.toolSettings,
                signal,
              });
              record.status = searchRes.ok ? 'done' : 'error';
              record.result = JSON.stringify({
                query: searchRes.query,
                sources: searchRes.sources,
                error: searchRes.error,
              });
              newSources.push(...searchRes.sources);
              collectedSources = mergeUniqueSources(collectedSources, searchRes.sources);
              callbacks.onToolCallUpdate?.([...collectedToolCalls], [...collectedSources]);
            } else {
              const record: ToolCallRecord = {
                id: callId,
                name: 'read_webpage',
                args: JSON.stringify({ url: tag.target }),
                result: '',
                status: 'running',
              };
              collectedToolCalls.push(record);
              callbacks.onToolCallUpdate?.([...collectedToolCalls], [...collectedSources]);

              const browseRes = await browseUrlViaProxy(tag.target, signal);
              record.status = browseRes.ok ? 'done' : 'error';
              record.result = JSON.stringify({
                url: browseRes.url,
                title: browseRes.title,
                content: browseRes.content.slice(0, 1200),
                error: browseRes.error,
              });
              if (browseRes.ok) {
                newPages.push({
                  url: browseRes.url,
                  title: browseRes.title,
                  content: browseRes.content,
                });
                const lower = browseRes.url.toLowerCase();
                const kind: SearchSourceItem['source'] = lower.includes('github.com')
                  ? 'github'
                  : lower.includes('huggingface.co')
                    ? 'huggingface'
                    : lower.includes('wikipedia.org')
                      ? 'wikipedia'
                      : lower.includes('reddit.com')
                        ? 'reddit'
                        : 'web';
                const browsedSource: SearchSourceItem = {
                  title: browseRes.title || browseRes.url,
                  url: browseRes.url,
                  snippet: '',
                  source: kind,
                };
                newSources.push(browsedSource);
                collectedSources = mergeUniqueSources(collectedSources, [browsedSource]);
              }
              callbacks.onToolCallUpdate?.([...collectedToolCalls], [...collectedSources]);
            }
          }

          const groundedBlock = formatSearchContextForPrompt(
            newSources,
            parsedTags.find((t) => t.type === 'search')?.target || 'live lookup',
            newPages
          );
          if (groundedBlock) {
            workingMessages.push({
              role: 'assistant',
              content: stripTextToolTags(finalParsed.content) || 'Searching live sources now.',
            });
            workingMessages.push({
              role: 'user',
              content: `${groundedBlock}\n\nNow answer my original question accurately using these verified results. Do NOT emit <search> or <open_url> tags again.`,
            });
            if (finalReasoning) accumReasoningAcrossRounds = finalReasoning;
            disableToolsForCompatibility = true;
            callbacks.onPhaseChange?.('thinking');
            continue;
          }
        }
      }

      const cleanedFinalContent = options.enableTextToolTags
        ? stripTextToolTags(finalParsed.content)
        : finalParsed.content;

      // Recovery: if a thinking model (e.g. Qwen4) spent its turn only inside <think>/reasoning_content
      // with empty final content, automatically perform one follow-up turn with thinking disabled.
      if (!cleanedFinalContent.trim() && finalReasoning && !retriedEmptyAfterThinking && round < MAX_ROUNDS - 1) {
        retriedEmptyAfterThinking = true;
        forceDisableThinking = true;
        accumReasoningAcrossRounds = finalReasoning;
        continue;
      }

      if (!cleanedFinalContent.trim()) {
        callbacks.onError({
          code: 'EMPTY_RESPONSE',
          message: 'The model finished without returning an answer.',
          hint: finalReasoning
            ? 'The model used its output budget on reasoning before writing a final answer. Try clicking Retry or turning off Thinking Mode in Agent Mode settings.'
            : 'Click Retry to try again or verify your model server is responding properly.',
        });
        return;
      }

      callbacks.onComplete({
        content: cleanedFinalContent,
        reasoning: finalReasoning,
        toolCalls: collectedToolCalls.length > 0 ? collectedToolCalls : undefined,
        sources: collectedSources.length > 0 ? collectedSources : undefined,
      });
      return;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return;
    }
    callbacks.onError(classifyEndpointError(undefined, undefined, err));
  }
}
