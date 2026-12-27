import type {
  AgentModeSettings,
  AppearanceSettings,
  BackupPayload,
  ChatFolder,
  ChatSession,
  CustomEndpoint,
  LicenseState,
  MemoryItem,
  PersonaProfile,
  SecuritySettings,
  SlashCommand,
  SupabaseConfig,
  ThinkingMode,
  ToolSettings,
  UsageStats,
} from '../types';
import { BACKEND_URL } from '../services/paymentService';
import { EMPTY_USAGE_STATS } from './multiUserUtils';

export const DEFAULT_MODEL_ID = 'qwen4-35b-heretic-v3';
export const DEFAULT_API_KEY = 'lm-studio';
export const DEFAULT_CONTEXT_WINDOW_STR = '32768';
export const DEFAULT_THINKING_MODE: ThinkingMode = 'off';

export const STORAGE_KEYS = {
  ENDPOINTS: 'lumina_endpoints_v1',
  CHATS: 'lumina_chats_v1',
  ACTIVE_CHAT_ID: 'lumina_active_chat_v1',
  AGENT_SETTINGS: 'lumina_agent_settings_v1',
  THINKING_MODE: 'lumina_thinking_mode_v1',
  APPEARANCE: 'lumina_appearance_v1',
  FOLDERS: 'lumina_folders_v1',
  MEMORIES: 'lumina_memories_v1',
  PERSONAS: 'lumina_personas_v1',
  ACTIVE_PERSONA_ID: 'lumina_active_persona_v1',
  SLASH_COMMANDS: 'lumina_slash_commands_v1',
  TOOL_SETTINGS: 'lumina_tool_settings_v1',
  SECURITY_SETTINGS: 'lumina_security_settings_v1',
  USAGE_STATS: 'lumina_usage_stats_v1',
  ONBOARDING_COMPLETED: 'lumina_onboarding_v1',
  LICENSE: 'lumina_lifetime_license_inr_v1',
  LAST_AUTH_USER_ID: 'lumina_last_auth_user_id_v1',
} as const;

const SCOPED_KEY_SUFFIX: Record<string, string> = {
  [STORAGE_KEYS.ENDPOINTS]: 'endpoints',
  [STORAGE_KEYS.CHATS]: 'chats',
  [STORAGE_KEYS.ACTIVE_CHAT_ID]: 'active_chat',
  [STORAGE_KEYS.AGENT_SETTINGS]: 'agent_settings',
  [STORAGE_KEYS.THINKING_MODE]: 'thinking_mode',
  [STORAGE_KEYS.APPEARANCE]: 'appearance',
  [STORAGE_KEYS.FOLDERS]: 'folders',
  [STORAGE_KEYS.MEMORIES]: 'memories',
  [STORAGE_KEYS.PERSONAS]: 'personas',
  [STORAGE_KEYS.ACTIVE_PERSONA_ID]: 'active_persona',
  [STORAGE_KEYS.SLASH_COMMANDS]: 'slash_commands',
  [STORAGE_KEYS.TOOL_SETTINGS]: 'tool_settings',
  [STORAGE_KEYS.SECURITY_SETTINGS]: 'security_settings',
  [STORAGE_KEYS.USAGE_STATS]: 'usage_stats',
  [STORAGE_KEYS.ONBOARDING_COMPLETED]: 'onboarding',
  [STORAGE_KEYS.LICENSE]: 'license',
};

const LEGACY_GLOBAL_KEYS: string[] = [
  STORAGE_KEYS.ENDPOINTS,
  STORAGE_KEYS.CHATS,
  STORAGE_KEYS.ACTIVE_CHAT_ID,
  STORAGE_KEYS.AGENT_SETTINGS,
  STORAGE_KEYS.THINKING_MODE,
  STORAGE_KEYS.APPEARANCE,
  STORAGE_KEYS.FOLDERS,
  STORAGE_KEYS.MEMORIES,
  STORAGE_KEYS.PERSONAS,
  STORAGE_KEYS.ACTIVE_PERSONA_ID,
  STORAGE_KEYS.SLASH_COMMANDS,
  STORAGE_KEYS.TOOL_SETTINGS,
  STORAGE_KEYS.SECURITY_SETTINGS,
  STORAGE_KEYS.USAGE_STATS,
  STORAGE_KEYS.ONBOARDING_COMPLETED,
  STORAGE_KEYS.LICENSE,
  STORAGE_KEYS.LAST_AUTH_USER_ID,
  'lumina_supabase_config_v1',
  'lumina_billing_inr_v1',
];

let activeStorageUserId: string | null = null;
let storageSupabaseMode = false;

export function setStorageSupabaseMode(enabled: boolean): void {
  storageSupabaseMode = enabled;
}

export function setActiveStorageUserId(userId: string | null): void {
  const cleaned = typeof userId === 'string' ? userId.trim() : '';
  activeStorageUserId = cleaned || null;
}

export function getActiveStorageUserId(): string | null {
  return activeStorageUserId;
}

/**
 * Returns a strict user-namespaced localStorage key: `lumina:<userId>:<suffix>`.
 * In Supabase multi-user mode without an active user ID, returns `null` so personal
 * data is never read from or written to an un-namespaced global key.
 */
export function getScopedStorageKey(baseKey: string, userId?: string | null): string | null {
  const suffix = SCOPED_KEY_SUFFIX[baseKey] ?? baseKey.replace(/^lumina_|_v\d+$/g, '');
  const resolved = userId === undefined ? activeStorageUserId : userId?.trim() || null;
  if (resolved) {
    return `lumina:${resolved}:${suffix}`;
  }
  if (storageSupabaseMode) {
    return null;
  }
  return `lumina:local:${suffix}`;
}

const LEGACY_AGENT_SYSTEM_PROMPTS = new Set([
  "Rewrite the user's message into a concise, clear, efficient prompt. Return ONLY the rewritten prompt text with no quotes, no preamble, and no explanation.",
  "Rewrite the user's message into a clear, efficient prompt that preserves all user intent, nuance, and any explicit length or format instructions (such as 'short answer', 'detailed answer', 'in 2 sentences', or word counts). Return ONLY the rewritten prompt text with no quotes, no preamble, and no explanation.",
]);

export const DEFAULT_AGENT_SYSTEM_PROMPT =
  "Rewrite the user's message into a short, clear, direct prompt. NEVER insert bracketed placeholders like [Topic], [Challenge], [Constraints], or fill-in-the-blank templates. If the user's request is broad or short (like 'give me some advice' or 'hello'), keep it natural and direct without inventing fake fields. Return ONLY the rewritten prompt text with no quotes, no preamble, and no explanation.";

export function resolveAgentSystemPrompt(prompt?: string): string {
  const trimmed = (prompt || '').trim();
  if (
    !trimmed ||
    LEGACY_AGENT_SYSTEM_PROMPTS.has(trimmed) ||
    (trimmed.startsWith("Rewrite the user's message into a ") &&
      trimmed.endsWith('no explanation.') &&
      !trimmed.includes('NEVER insert bracketed placeholders'))
  ) {
    return DEFAULT_AGENT_SYSTEM_PROMPT;
  }
  return prompt as string;
}

export interface ThinkingModeConfig {
  mode: ThinkingMode;
  label: 'Fast' | 'Think' | 'Deep';
  shortDesc: string;
  tooltip: string;
  reasoningEffort: ThinkingMode;
  enableThinking: boolean;
  temperature: number;
  topP: number;
  topK: number;
  repeatPenalty: number;
}

export const THINKING_MODE_CONFIGS: Record<ThinkingMode, ThinkingModeConfig> = {
  off: {
    mode: 'off',
    label: 'Fast',
    shortDesc: 'instant direct replies, no thinking',
    tooltip: 'Fast (off) — instant direct replies, no thinking',
    reasoningEffort: 'off',
    enableThinking: false,
    temperature: 1.0,
    topP: 0.95,
    topK: 20,
    repeatPenalty: 1.0,
  },
  low: {
    mode: 'low',
    label: 'Think',
    shortDesc: 'balanced reasoning for chat, roleplay & multilingual',
    tooltip: 'Think (low) — balanced reasoning for chat, roleplay & multilingual',
    reasoningEffort: 'low',
    enableThinking: true,
    temperature: 0.7,
    topP: 0.95,
    topK: 20,
    repeatPenalty: 1.0,
  },
  high: {
    mode: 'high',
    label: 'Deep',
    shortDesc: 'deep logic, analysis & cybersecurity',
    tooltip: 'Deep (high) — deep logic, analysis & cybersecurity',
    reasoningEffort: 'high',
    enableThinking: true,
    temperature: 1.0,
    topP: 0.95,
    topK: 20,
    repeatPenalty: 1.0,
  },
};

export function isValidThinkingMode(value: unknown): value is ThinkingMode {
  return value === 'off' || value === 'low' || value === 'high';
}

export function cycleThinkingMode(current: ThinkingMode): ThinkingMode {
  if (current === 'off') return 'low';
  if (current === 'low') return 'high';
  return 'off';
}

export function resolveChatSampling(
  agentSettings: AgentModeSettings,
  personaOverride?: { temperature?: number; topP?: number }
): {
  thinkingMode: ThinkingMode;
  reasoningEffort: ThinkingMode;
  enableThinking: boolean;
  temperature: number;
  topP: number;
  topK: number;
  repeatPenalty: number;
} {
  const mode: ThinkingMode = isValidThinkingMode(agentSettings.thinkingMode)
    ? agentSettings.thinkingMode
    : DEFAULT_THINKING_MODE;
  const cfg = THINKING_MODE_CONFIGS[mode];

  const manualTemp =
    typeof agentSettings.manualTemperature === 'number' &&
    Number.isFinite(agentSettings.manualTemperature)
      ? agentSettings.manualTemperature
      : undefined;
  const manualTopP =
    typeof agentSettings.manualTopP === 'number' &&
    Number.isFinite(agentSettings.manualTopP)
      ? agentSettings.manualTopP
      : undefined;

  const temperature = manualTemp ?? personaOverride?.temperature ?? cfg.temperature;
  const topP = manualTopP ?? personaOverride?.topP ?? cfg.topP;
  const repeatPenalty =
    typeof agentSettings.repeatPenalty === 'number' &&
    Number.isFinite(agentSettings.repeatPenalty) &&
    agentSettings.repeatPenalty > 0 &&
    agentSettings.repeatPenalty !== 1.08
      ? agentSettings.repeatPenalty
      : cfg.repeatPenalty;

  return {
    thinkingMode: mode,
    reasoningEffort: cfg.reasoningEffort,
    enableThinking: cfg.enableThinking,
    temperature,
    topP,
    topK: cfg.topK,
    repeatPenalty,
  };
}

export const DEFAULT_AGENT_SETTINGS: AgentModeSettings = {
  enabled: false,
  mode: 'prompt-optimizer',
  executionMode: 'auto-send',
  systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPT,
  temperature: 1.0,
  topP: 0.95,
  maxTokens: 3072,
  repeatPenalty: 1.0,
  enableThinking: false,
  thinkingMode: DEFAULT_THINKING_MODE,
  autoSaveMemories: true,
  kaggleTimerEnabled: true,
};

export function normalizeAgentSettings(
  raw?: Partial<AgentModeSettings> | null,
  persistedThinkingMode?: ThinkingMode | null
): AgentModeSettings {
  const mode: ThinkingMode = isValidThinkingMode(raw?.thinkingMode)
    ? raw!.thinkingMode
    : isValidThinkingMode(persistedThinkingMode)
      ? persistedThinkingMode
      : DEFAULT_THINKING_MODE;
  const cfg = THINKING_MODE_CONFIGS[mode];

  const manualTemperature =
    typeof raw?.manualTemperature === 'number' && Number.isFinite(raw.manualTemperature)
      ? raw.manualTemperature
      : undefined;
  const manualTopP =
    typeof raw?.manualTopP === 'number' && Number.isFinite(raw.manualTopP)
      ? raw.manualTopP
      : undefined;

  const rawRepeatPenalty = raw?.repeatPenalty;
  // Reset legacy stale 1.08 factory default to 1.0
  const repeatPenalty =
    typeof rawRepeatPenalty === 'number' &&
    Number.isFinite(rawRepeatPenalty) &&
    rawRepeatPenalty > 0 &&
    rawRepeatPenalty !== 1.08
      ? rawRepeatPenalty
      : 1.0;

  return {
    ...DEFAULT_AGENT_SETTINGS,
    ...(raw ?? {}),
    systemPrompt: resolveAgentSystemPrompt(raw?.systemPrompt),
    thinkingMode: mode,
    enableThinking: cfg.enableThinking,
    temperature: manualTemperature ?? cfg.temperature,
    topP: manualTopP ?? cfg.topP,
    maxTokens:
      typeof raw?.maxTokens === 'number' && Number.isFinite(raw.maxTokens) && raw.maxTokens >= 256
        ? raw.maxTokens
        : DEFAULT_AGENT_SETTINGS.maxTokens,
    repeatPenalty,
    ...(manualTemperature !== undefined ? { manualTemperature } : {}),
    ...(manualTopP !== undefined ? { manualTopP } : {}),
  };
}

export const FONT_SCALE_MIN = 85;
export const FONT_SCALE_MAX = 130;

export function clampFontScale(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 100;
  return Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, Math.round(num)));
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'dark',
  compactMode: false,
  fontScale: 100,
};

export const DEFAULT_TOOL_SETTINGS: ToolSettings = {
  enabledTools: {
    calculator: false,
    datetime: false,
    url_reader: false,
    web_search: false,
  },
  searchProvider: 'tavily',
  tavilyApiKey: '',
  serperApiKey: '',
};

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  pinEnabled: false,
  pinHash: '',
  pinSalt: '',
};

const ENV_PAYMENT_BACKEND_URL =
  typeof import.meta !== 'undefined' && import.meta.env
    ? String(import.meta.env.VITE_PAYMENT_BACKEND_URL || '').trim()
    : '';

export const DEFAULT_LICENSE_STATE: LicenseState = {
  unlocked: false,
  licenseId: null,
  unlockedAt: null,
  activeReceipt: null,
  attempts: [],
  paymentMode: 'live',
  backendUrl: ENV_PAYMENT_BACKEND_URL || BACKEND_URL,
};

export const BUILTIN_FOLDERS: ChatFolder[] = [
  { id: 'folder-projects', name: 'Projects', createdAt: 1 },
];

const LEGACY_DEFAULT_ASSISTANT_PROMPT =
  'You are a helpful, accurate, and concise AI assistant.';

export const DEFAULT_BALANCED_ASSISTANT_PROMPT =
  "Provide balanced, slightly detailed answers by default. Strictly follow any explicit length or format instructions from the user (such as 'short answer', 'detailed answer', 'in 2 sentences', or a specific word count).";

export const MACHIAVELLI_PERSONA_ID = 'machiavelli';

const REMOVED_BUILTIN_PERSONA_IDS = new Set(['persona-tutor', 'persona-concise']);

export const BUILTIN_PERSONAS: PersonaProfile[] = [
  {
    id: 'persona-default',
    name: 'Default Assistant',
    description: 'Balanced, slightly detailed answers that strictly respect length requests.',
    systemPrompt: DEFAULT_BALANCED_ASSISTANT_PROMPT,
    temperature: 0.7,
    isBuiltin: true,
  },
  {
    id: 'persona-coding',
    name: 'Coding Agent',
    description: 'Senior full-stack & systems engineer focused on clean, runnable code.',
    systemPrompt:
      'You are an expert senior software engineer. Write clean, production-grade, well-typed code with minimal boilerplate. Explain edge cases briefly and verify logic before answering.',
    temperature: 0.25,
    isBuiltin: true,
  },
  {
    id: 'persona-security',
    name: 'Cybersecurity Researcher',
    description: 'Defensive security analyst for threat modeling, code auditing, and hardening.',
    systemPrompt:
      'You are a defensive cybersecurity researcher and application security engineer. Focus on secure architecture, vulnerability analysis, threat modeling, and actionable remediation.',
    temperature: 0.3,
    isBuiltin: true,
  },
  {
    id: 'persona-creator',
    name: 'Content Creator',
    description: 'Sharp editorial writer for posts, scripts, hooks, and technical blogs.',
    systemPrompt:
      'You are a skilled technical writer and content strategist. Produce clear, engaging, high-signal copy with strong structure, concrete examples, and zero fluff.',
    temperature: 0.78,
    isBuiltin: true,
  },
  {
    id: MACHIAVELLI_PERSONA_ID,
    name: 'Machiavelli',
    description: 'Private Supabase-backed persona.',
    systemPrompt: '',
    temperature: 0.65,
    isBuiltin: true,
  },
];

export const BUILTIN_SLASH_COMMANDS: SlashCommand[] = [
  {
    id: 'cmd-fix',
    trigger: '/fix',
    label: 'Fix Bug or Code',
    description: 'Diagnose root cause and provide a clean corrected implementation.',
    template:
      'Find and fix the bug in the following code or issue. Briefly state the root cause, then provide the corrected code:\n\n',
    isBuiltin: true,
  },
  {
    id: 'cmd-code',
    trigger: '/code',
    label: 'Write Production Code',
    description: 'Generate clean, typed, ready-to-run code with brief notes.',
    template:
      'Write clean, well-typed, production-ready code for the following requirement. Keep explanations concise:\n\n',
    isBuiltin: true,
  },
  {
    id: 'cmd-summarize',
    trigger: '/summarize',
    label: 'Summarize Key Points',
    description: 'Distill long text into tight executive bullets and takeaways.',
    template:
      'Summarize the following into concise bullet points highlighting key facts, decisions, and action items:\n\n',
    isBuiltin: true,
  },
  {
    id: 'cmd-explain',
    trigger: '/explain',
    label: 'Explain Clearly',
    description: 'Break down a concept or code snippet with clear examples.',
    template:
      'Explain the following clearly from first principles using a simple analogy and a concrete example:\n\n',
    isBuiltin: true,
  },
  {
    id: 'cmd-rewrite',
    trigger: '/rewrite',
    label: 'Rewrite & Polish',
    description: 'Improve clarity, flow, and tone while preserving meaning.',
    template:
      'Rewrite the following text to be clearer, sharper, and more impactful while preserving all original meaning:\n\n',
    isBuiltin: true,
  },
];

export const PRIMARY_QWEN_NAME = 'Qwen4 35B Heretic v3';
export const PRIMARY_QWEN_PROVIDER_ID = 'kaggle-qwen4-heretic-v3';
export const PRIMARY_QWEN_ENDPOINT_ID = 'ep-kaggle-qwen4-heretic-v3';

const LEGACY_QWEN_MODEL_REGEX = /(qwen3\.8|qwen4-35b-a3b-unbound)/i;
const STALE_PRIMARY_MODEL_REGEX = /(image|qwen3\.8|unbound)/i;
const LEGACY_PRIMARY_PROVIDER_REGEX = /^(kaggle-qwen-27b|kaggle-qwen4-35b)$/i;
const LEGACY_PRIMARY_ENDPOINT_ID_REGEX = /^ep-(kaggle-qwen-27b|kaggle-qwen4-35b)$/i;
const LEGACY_PRIMARY_NAME_REGEX = /^(kaggle qwen 27b|kaggle qwen4 35b|qwen4 35b unbound)$/i;
const LEGACY_CONTEXT_NUMS = new Set([48 * 1024, 128 * 1024]);
const IMAGE_DIM_REGEX = /^\d+x\d+$/i;

export function isLegacyQwenModelId(modelId?: string | null): boolean {
  return Boolean(modelId && LEGACY_QWEN_MODEL_REGEX.test(modelId));
}

export function isStalePrimaryModelId(modelId?: string | null): boolean {
  return Boolean(modelId && STALE_PRIMARY_MODEL_REGEX.test(modelId));
}

export function isLegacyUntouchedImagePreset(
  ep: Pick<CustomEndpoint, 'id' | 'providerId' | 'defaultModel' | 'url' | 'apiMode'> | null | undefined
): boolean {
  if (!ep || isPrimaryQwenEndpoint(ep)) return false;
  const hasUrl = Boolean(String(ep.url || '').trim());
  return !hasUrl && ep.apiMode === 'image-generation';
}

export function isPrimaryQwenEndpoint(
  ep: { providerId?: string | null; id?: string | null; defaultModel?: string | null } | null | undefined
): boolean {
  if (!ep) return false;
  return Boolean(
    ep.providerId === PRIMARY_QWEN_PROVIDER_ID ||
      ep.id === PRIMARY_QWEN_ENDPOINT_ID ||
      LEGACY_PRIMARY_PROVIDER_REGEX.test(ep.providerId || '') ||
      LEGACY_PRIMARY_ENDPOINT_ID_REGEX.test(ep.id || '') ||
      isLegacyQwenModelId(ep.defaultModel)
  );
}

export function isBuiltinPresetEndpoint(
  ep: { providerId?: string | null; id?: string | null; defaultModel?: string | null } | null | undefined
): boolean {
  return isPrimaryQwenEndpoint(ep);
}

export function formatPresetSubtitle(
  ep: Pick<CustomEndpoint, 'defaultModel' | 'contextLength' | 'apiMode'>
): string {
  const model = (ep.defaultModel || '').trim() || 'Default model';
  if (ep.apiMode === 'image-generation') {
    return `${model} · Image`;
  }
  const rawCtx = String(ep.contextLength || '').trim();
  const numCtx = Number(rawCtx);
  if (Number.isFinite(numCtx) && numCtx > 0) {
    const label = numCtx >= 1024 && numCtx % 1024 === 0 ? `${numCtx / 1024}K` : rawCtx;
    return `${model} · ${label}`;
  }
  if (rawCtx && rawCtx.toLowerCase() !== 'auto') {
    return `${model} · ${rawCtx}`;
  }
  return model;
}

export function createPrimaryQwenEndpoint(useForNewChats = true): CustomEndpoint {
  return {
    id: PRIMARY_QWEN_ENDPOINT_ID,
    name: PRIMARY_QWEN_NAME,
    providerId: PRIMARY_QWEN_PROVIDER_ID,
    url: '',
    apiMode: 'chat-completions',
    defaultModel: DEFAULT_MODEL_ID,
    discoveredModels: [DEFAULT_MODEL_ID],
    contextLength: DEFAULT_CONTEXT_WINDOW_STR,
    apiKey: DEFAULT_API_KEY,
    useForNewChats,
    isFallback: false,
    discoverModels: true,
    status: 'untested',
  };
}

export function repairPrimaryEndpoint(
  ep: CustomEndpoint,
  options?: { forceResetDiscovered?: boolean }
): CustomEndpoint {
  const rawModels = Array.isArray(ep.discoveredModels) ? ep.discoveredModels : [];
  const cleanedCustomModels = options?.forceResetDiscovered
    ? []
    : rawModels.filter((m) => m && m !== DEFAULT_MODEL_ID && !isStalePrimaryModelId(m));
  const nextDiscoveredModels = Array.from(new Set([DEFAULT_MODEL_ID, ...cleanedCustomModels]));
  const nextId =
    !ep.id || LEGACY_PRIMARY_ENDPOINT_ID_REGEX.test(ep.id) ? PRIMARY_QWEN_ENDPOINT_ID : ep.id;
  const nextApiKey = String(ep.apiKey || '').trim() ? ep.apiKey : DEFAULT_API_KEY;
  const { defaultImageSize: _removedImageSize, ...rest } = ep;

  return {
    ...rest,
    id: nextId,
    name: PRIMARY_QWEN_NAME,
    providerId: PRIMARY_QWEN_PROVIDER_ID,
    url: ep.url,
    apiMode: 'chat-completions',
    defaultModel: DEFAULT_MODEL_ID,
    discoveredModels: nextDiscoveredModels,
    contextLength: DEFAULT_CONTEXT_WINDOW_STR,
    apiKey: nextApiKey,
    useForNewChats: true,
    discoverModels: true,
    isFallback: false,
  };
}

export function createDefaultEndpoints(): CustomEndpoint[] {
  return [createPrimaryQwenEndpoint(true)];
}

function normalizeEndpointKey(value?: string | null): string {
  return String(value || '').trim().toLowerCase();
}

function compareEndpointPriority(
  a: CustomEndpoint,
  b: CustomEndpoint,
  preferredEndpointId?: string | null
): number {
  const aHasUrl = Boolean(String(a.url || '').trim());
  const bHasUrl = Boolean(String(b.url || '').trim());
  if (aHasUrl !== bHasUrl) return aHasUrl ? -1 : 1;

  if (preferredEndpointId) {
    const aPreferred = a.id === preferredEndpointId;
    const bPreferred = b.id === preferredEndpointId;
    if (aPreferred !== bPreferred) return aPreferred ? -1 : 1;
  }

  const aChat = a.apiMode === 'chat-completions';
  const bChat = b.apiMode === 'chat-completions';
  const aImg = a.apiMode === 'image-generation';
  const bImg = b.apiMode === 'image-generation';
  if ((aChat && bImg) || (aImg && bChat)) {
    return aChat ? -1 : 1;
  }

  const aPrimaryModel = normalizeEndpointKey(a.defaultModel) === DEFAULT_MODEL_ID;
  const bPrimaryModel = normalizeEndpointKey(b.defaultModel) === DEFAULT_MODEL_ID;
  if (aPrimaryModel !== bPrimaryModel) return aPrimaryModel ? -1 : 1;

  const aCanonicalId = a.id === PRIMARY_QWEN_ENDPOINT_ID;
  const bCanonicalId = b.id === PRIMARY_QWEN_ENDPOINT_ID;
  if (aCanonicalId !== bCanonicalId) return aCanonicalId ? -1 : 1;

  const aTested = Number(a.lastTestedAt || 0);
  const bTested = Number(b.lastTestedAt || 0);
  if (aTested !== bTested) return bTested - aTested;

  return 0;
}

function mergeCollidingEndpoints(
  a: CustomEndpoint,
  b: CustomEndpoint,
  preferredEndpointId?: string | null
): { merged: CustomEndpoint; discardedId: string | null } {
  const [winner, loser] =
    compareEndpointPriority(a, b, preferredEndpointId) <= 0 ? [a, b] : [b, a];

  const mergedUrl = String(winner.url || '').trim() ? winner.url : loser.url;
  const mergedApiMode =
    winner.apiMode === 'image-generation' && loser.apiMode === 'chat-completions'
      ? 'chat-completions'
      : winner.apiMode;
  const isPrimary = isPrimaryQwenEndpoint(winner) || isPrimaryQwenEndpoint(loser);

  const winnerModel = String(winner.defaultModel || '').trim();
  const loserModel = String(loser.defaultModel || '').trim();
  const mergedDefaultModel =
    mergedApiMode === 'chat-completions' &&
    (!winnerModel || (isPrimary && isStalePrimaryModelId(winnerModel)))
      ? loserModel === DEFAULT_MODEL_ID || !isStalePrimaryModelId(loserModel)
        ? loserModel || DEFAULT_MODEL_ID
        : DEFAULT_MODEL_ID
      : winnerModel || loserModel;

  const rawMergedModels = Array.from(
    new Set([
      ...(Array.isArray(winner.discoveredModels) ? winner.discoveredModels : []),
      ...(Array.isArray(loser.discoveredModels) ? loser.discoveredModels : []),
      ...(mergedDefaultModel ? [mergedDefaultModel] : []),
    ])
  ).filter(Boolean);
  const mergedDiscoveredModels = isPrimary
    ? Array.from(
        new Set([
          DEFAULT_MODEL_ID,
          ...rawMergedModels.filter((m) => m !== DEFAULT_MODEL_ID && !isStalePrimaryModelId(m)),
        ])
      )
    : rawMergedModels;

  const winnerCtx = String(winner.contextLength || '').trim();
  const loserCtx = String(loser.contextLength || '').trim();
  const winnerCtxStale =
    !winnerCtx || winnerCtx.toLowerCase() === 'auto' || IMAGE_DIM_REGEX.test(winnerCtx);
  const loserCtxStale =
    !loserCtx || loserCtx.toLowerCase() === 'auto' || IMAGE_DIM_REGEX.test(loserCtx);
  const mergedContextLength =
    mergedApiMode === 'image-generation'
      ? 'Auto'
      : !winnerCtxStale
        ? winnerCtx
        : !loserCtxStale
          ? loserCtx
          : isPrimary
            ? DEFAULT_CONTEXT_WINDOW_STR
            : winnerCtx || loserCtx || 'Auto';

  const mergedApiKey = String(winner.apiKey || '').trim()
    ? winner.apiKey
    : String(loser.apiKey || '').trim()
      ? loser.apiKey
      : isPrimary
        ? DEFAULT_API_KEY
        : '';

  const baseMerged: CustomEndpoint = {
    ...winner,
    id: winner.id || loser.id,
    name: isPrimary ? PRIMARY_QWEN_NAME : winner.name || loser.name,
    providerId: isPrimary
      ? PRIMARY_QWEN_PROVIDER_ID
      : winner.providerId || loser.providerId,
    url: mergedUrl,
    apiMode: mergedApiMode,
    defaultModel: mergedDefaultModel,
    discoveredModels: mergedDiscoveredModels,
    contextLength: mergedContextLength,
    defaultImageSize:
      mergedApiMode === 'image-generation'
        ? winner.defaultImageSize ?? loser.defaultImageSize
        : undefined,
    apiKey: mergedApiKey,
    useForNewChats: Boolean(winner.useForNewChats || loser.useForNewChats),
    discoverModels: Boolean(winner.discoverModels || loser.discoverModels),
    isFallback: isPrimary ? false : Boolean(winner.isFallback && loser.isFallback),
    status:
      winner.status !== 'untested' || !String(loser.url || '').trim()
        ? winner.status
        : loser.status,
    lastTestedAt: winner.lastTestedAt ?? loser.lastTestedAt,
    lastError: winner.status === 'error' ? winner.lastError : undefined,
  };

  if (mergedApiMode !== 'image-generation') {
    delete baseMerged.defaultImageSize;
  }

  const discardedId =
    loser.id && baseMerged.id && normalizeEndpointKey(loser.id) !== normalizeEndpointKey(baseMerged.id)
      ? loser.id
      : null;

  return { merged: baseMerged, discardedId };
}

/**
 * Deduplicates endpoints by both `id` and `providerId` (case-insensitive trimmed).
 * When two entries collide, merges them into a single row preferring:
 *  1. Non-empty `url` (then `preferredEndpointId` if provided),
 *  2. `apiMode: "chat-completions"` over `"image-generation"`,
 *  3. `defaultModel: "qwen4-35b-heretic-v3"`.
 */
export function dedupeEndpoints(
  endpoints: CustomEndpoint[],
  options?: { preferredEndpointId?: string | null }
): {
  endpoints: CustomEndpoint[];
  removedIds: string[];
  changed: boolean;
} {
  const result: CustomEndpoint[] = [];
  const removedIdSet = new Set<string>();
  let changed = false;

  for (const raw of endpoints) {
    if (!raw || typeof raw !== 'object') {
      changed = true;
      continue;
    }

    const rawIdKey = normalizeEndpointKey(raw.id);
    const rawProviderKey = normalizeEndpointKey(raw.providerId);

    const matchIndices: number[] = [];
    for (let i = 0; i < result.length; i++) {
      const existing = result[i];
      const existingIdKey = normalizeEndpointKey(existing.id);
      const existingProviderKey = normalizeEndpointKey(existing.providerId);
      const idMatches = Boolean(rawIdKey && existingIdKey && rawIdKey === existingIdKey);
      const providerMatches = Boolean(
        rawProviderKey && existingProviderKey && rawProviderKey === existingProviderKey
      );
      if (idMatches || providerMatches) {
        matchIndices.push(i);
      }
    }

    if (matchIndices.length === 0) {
      result.push(raw);
      continue;
    }

    changed = true;
    // Merge all colliding rows (handles the bridge case where incoming row matches one by id and another by providerId)
    let combined = raw;
    const removedHere: string[] = [];
    for (let m = matchIndices.length - 1; m >= 0; m--) {
      const idx = matchIndices[m];
      const existing = result[idx];
      result.splice(idx, 1);
      const { merged, discardedId } = mergeCollidingEndpoints(
        combined,
        existing,
        options?.preferredEndpointId
      );
      if (discardedId) removedHere.push(discardedId);
      // Also record if `combined`'s previous id was superseded
      if (
        combined.id &&
        merged.id &&
        normalizeEndpointKey(combined.id) !== normalizeEndpointKey(merged.id)
      ) {
        removedHere.push(combined.id);
      }
      combined = merged;
    }

    result.push(combined);
    for (const id of removedHere) {
      if (normalizeEndpointKey(id) !== normalizeEndpointKey(combined.id)) {
        removedIdSet.add(id);
      }
    }
  }

  // Never mark a surviving row's id for deletion
  const survivingIdKeys = new Set(result.map((ep) => normalizeEndpointKey(ep.id)));
  const removedIds = Array.from(removedIdSet).filter(
    (id) => !survivingIdKeys.has(normalizeEndpointKey(id))
  );

  return { endpoints: result, removedIds, changed };
}

export function migrateEndpoints(endpoints: CustomEndpoint[]): {
  endpoints: CustomEndpoint[];
  changed: boolean;
  removedIds: string[];
  replacedIds: string[];
} {
  let changed = false;
  const removedIds: string[] = [];
  const replacedIds: string[] = [];
  const filtered = endpoints.filter((ep) => {
    if (isLegacyUntouchedImagePreset(ep)) {
      changed = true;
      removedIds.push(ep.id);
      return false;
    }
    return true;
  });

  const migrated = filtered.map((ep) => {
    if (!isPrimaryQwenEndpoint(ep)) {
      const rawModels = Array.isArray(ep.discoveredModels) ? ep.discoveredModels : [];
      const nextDefaultModel = isLegacyQwenModelId(ep.defaultModel)
        ? DEFAULT_MODEL_ID
        : ep.defaultModel;
      const nextModels = Array.from(
        new Set(rawModels.map((m) => (isLegacyQwenModelId(m) ? DEFAULT_MODEL_ID : m)))
      );
      const numericCtx = Number(String(ep.contextLength || '').trim());
      const nextCtx = numericCtx === 48 * 1024 ? DEFAULT_CONTEXT_WINDOW_STR : ep.contextLength;
      if (
        nextDefaultModel !== ep.defaultModel ||
        nextCtx !== ep.contextLength ||
        nextModels.length !== rawModels.length ||
        nextModels.some((m, i) => m !== rawModels[i])
      ) {
        changed = true;
        return {
          ...ep,
          defaultModel: nextDefaultModel,
          discoveredModels: nextModels,
          contextLength: nextCtx,
        };
      }
      return ep;
    }

    const rawModels = Array.isArray(ep.discoveredModels) ? ep.discoveredModels : [];
    const trimmedCtx = String(ep.contextLength || '').trim();
    const numericCtx = Number(trimmedCtx);

    const hasLegacyIdentity =
      LEGACY_PRIMARY_PROVIDER_REGEX.test(ep.providerId || '') ||
      LEGACY_PRIMARY_ENDPOINT_ID_REGEX.test(ep.id || '') ||
      LEGACY_PRIMARY_NAME_REGEX.test((ep.name || '').trim()) ||
      !String(ep.name || '').trim() ||
      /image/i.test(ep.name || '');

    const hasStaleImageOrModel =
      ep.apiMode === 'image-generation' ||
      ep.defaultImageSize !== undefined ||
      isStalePrimaryModelId(ep.defaultModel) ||
      !String(ep.defaultModel || '').trim() ||
      !rawModels.includes(DEFAULT_MODEL_ID) ||
      rawModels.some((m) => isStalePrimaryModelId(m));

    const hasStaleContext =
      !trimmedCtx ||
      trimmedCtx.toLowerCase() === 'auto' ||
      IMAGE_DIM_REGEX.test(trimmedCtx) ||
      LEGACY_CONTEXT_NUMS.has(numericCtx);

    const missingApiKey = !String(ep.apiKey || '').trim();

    if (hasLegacyIdentity || hasStaleImageOrModel || hasStaleContext || missingApiKey) {
      changed = true;
      const repaired = repairPrimaryEndpoint(ep);
      if (ep.id && repaired.id !== ep.id) {
        replacedIds.push(ep.id);
      }
      // Preserve intentional user-customized useForNewChats=false ONLY if there was no stale image/legacy corruption
      if (!hasStaleImageOrModel && !hasLegacyIdentity) {
        return {
          ...repaired,
          useForNewChats: ep.useForNewChats,
          discoverModels: ep.discoverModels,
          isFallback: Boolean(ep.isFallback),
        };
      }
      return repaired;
    }

    return ep;
  });

  const deduped = dedupeEndpoints(migrated);
  const allRemovedIds = Array.from(new Set([...removedIds, ...deduped.removedIds]));
  const survivingIdKeys = new Set(deduped.endpoints.map((ep) => normalizeEndpointKey(ep.id)));
  const uniqueReplacedIds = Array.from(new Set(replacedIds)).filter(
    (id) => !survivingIdKeys.has(normalizeEndpointKey(id))
  );

  return {
    endpoints: deduped.endpoints,
    changed: changed || deduped.changed,
    removedIds: allRemovedIds.filter((id) => !survivingIdKeys.has(normalizeEndpointKey(id))),
    replacedIds: uniqueReplacedIds,
  };
}

export function migrateChats(chats: ChatSession[]): {
  chats: ChatSession[];
  changed: boolean;
} {
  let changed = false;
  const migrated = chats.map((chat) => {
    const nextModelId = isLegacyQwenModelId(chat.modelId) ? DEFAULT_MODEL_ID : chat.modelId;
    const nextEndpointId = LEGACY_PRIMARY_ENDPOINT_ID_REGEX.test(chat.endpointId || '')
      ? PRIMARY_QWEN_ENDPOINT_ID
      : chat.endpointId;
    let msgsChanged = false;
    const nextMessages = Array.isArray(chat.messages)
      ? chat.messages.map((msg) => {
          const updateModel = isLegacyQwenModelId(msg.modelId);
          const updateEpName = LEGACY_PRIMARY_NAME_REGEX.test((msg.endpointName || '').trim());
          if (updateModel || updateEpName) {
            msgsChanged = true;
            return {
              ...msg,
              ...(updateModel ? { modelId: DEFAULT_MODEL_ID } : {}),
              ...(updateEpName ? { endpointName: PRIMARY_QWEN_NAME } : {}),
            };
          }
          return msg;
        })
      : [];

    if (nextModelId !== chat.modelId || nextEndpointId !== chat.endpointId || msgsChanged) {
      changed = true;
      return {
        ...chat,
        modelId: nextModelId,
        endpointId: nextEndpointId,
        messages: nextMessages,
      };
    }
    return chat;
  });
  return { chats: migrated, changed };
}

/**
 * Ensures the sole built-in starter "Qwen4 35B Heretic v3" endpoint exists unless
 * the user explicitly double-confirmed deleting it in this account. Never overwrites
 * an existing endpoint or its saved URL.
 */
export function ensurePrimaryQwenEndpoint(
  endpoints: CustomEndpoint[],
  primaryQwenDeleted = false
): CustomEndpoint[] {
  if (primaryQwenDeleted) return endpoints;
  if (endpoints.some((ep) => isPrimaryQwenEndpoint(ep))) {
    return endpoints;
  }
  const hasOtherDefault = endpoints.some((ep) => ep.useForNewChats);
  return [createPrimaryQwenEndpoint(!hasOtherDefault), ...endpoints];
}

export function ensureDefaultEndpoints(
  endpoints: CustomEndpoint[],
  options?: { primaryQwenDeleted?: boolean }
): CustomEndpoint[] {
  return ensurePrimaryQwenEndpoint(endpoints, Boolean(options?.primaryQwenDeleted));
}

function safeReadJson<T>(key: string, fallback: T, userId?: string | null): T {
  const scopedKey = getScopedStorageKey(key, userId);
  if (!scopedKey || typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(scopedKey);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown, userId?: string | null): void {
  const scopedKey = getScopedStorageKey(key, userId);
  if (!scopedKey || typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(scopedKey, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function safeReadString(key: string, userId?: string | null): string | null {
  const scopedKey = getScopedStorageKey(key, userId);
  if (!scopedKey || typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(scopedKey);
  } catch {
    return null;
  }
}

function safeWriteString(key: string, value: string | null, userId?: string | null): void {
  const scopedKey = getScopedStorageKey(key, userId);
  if (!scopedKey || typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (value === null) {
      window.localStorage.removeItem(scopedKey);
    } else {
      window.localStorage.setItem(scopedKey, value);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadEndpoints(userId?: string | null): CustomEndpoint[] {
  const storedAgent = safeReadJson<Partial<AgentModeSettings>>(
    STORAGE_KEYS.AGENT_SETTINGS,
    {},
    userId
  );
  const primaryDeleted = Boolean(storedAgent.primaryQwenDeleted);
  const stored = safeReadJson<CustomEndpoint[] | null>(STORAGE_KEYS.ENDPOINTS, null, userId);
  if (!Array.isArray(stored) || stored.length === 0) {
    return ensureDefaultEndpoints([], { primaryQwenDeleted: primaryDeleted });
  }
  const { endpoints: migrated, changed } = migrateEndpoints(stored);
  const ensured = dedupeEndpoints(
    ensureDefaultEndpoints(migrated, { primaryQwenDeleted: primaryDeleted })
  );
  const didChange = changed || ensured.changed || ensured.endpoints.length !== migrated.length;
  if (didChange) {
    saveEndpoints(ensured.endpoints, userId);
  }
  return ensured.endpoints;
}

export function saveEndpoints(endpoints: CustomEndpoint[], userId?: string | null): void {
  const deduped = dedupeEndpoints(endpoints).endpoints;
  safeWriteJson(STORAGE_KEYS.ENDPOINTS, deduped, userId);
}

export function loadChats(userId?: string | null): ChatSession[] {
  const stored = safeReadJson<ChatSession[]>(STORAGE_KEYS.CHATS, [], userId);
  if (!Array.isArray(stored)) return [];
  const { chats: migrated, changed } = migrateChats(stored);
  if (changed) {
    saveChats(migrated, userId);
  }
  return migrated;
}

export function saveChats(chats: ChatSession[], userId?: string | null): void {
  safeWriteJson(STORAGE_KEYS.CHATS, chats, userId);
}

export function loadActiveChatId(userId?: string | null): string | null {
  return safeReadString(STORAGE_KEYS.ACTIVE_CHAT_ID, userId);
}

export function saveActiveChatId(chatId: string | null, userId?: string | null): void {
  safeWriteString(STORAGE_KEYS.ACTIVE_CHAT_ID, chatId, userId);
}

export function loadThinkingMode(userId?: string | null): ThinkingMode {
  const raw = safeReadString(STORAGE_KEYS.THINKING_MODE, userId);
  if (isValidThinkingMode(raw)) return raw;
  return DEFAULT_THINKING_MODE;
}

export function saveThinkingMode(mode: ThinkingMode, userId?: string | null): void {
  safeWriteString(STORAGE_KEYS.THINKING_MODE, mode, userId);
}

export function loadAgentSettings(userId?: string | null): AgentModeSettings {
  const stored = safeReadJson<Partial<AgentModeSettings> | null>(
    STORAGE_KEYS.AGENT_SETTINGS,
    null,
    userId
  );
  const rawMode = safeReadString(STORAGE_KEYS.THINKING_MODE, userId);
  const persistedMode = isValidThinkingMode(rawMode) ? rawMode : null;
  return normalizeAgentSettings(stored, persistedMode);
}

export function saveAgentSettings(settings: AgentModeSettings, userId?: string | null): void {
  safeWriteJson(STORAGE_KEYS.AGENT_SETTINGS, settings, userId);
  if (isValidThinkingMode(settings.thinkingMode)) {
    saveThinkingMode(settings.thinkingMode, userId);
  }
}

export function loadAppearance(userId?: string | null): AppearanceSettings {
  const stored = safeReadJson<Partial<AppearanceSettings>>(STORAGE_KEYS.APPEARANCE, {}, userId);
  return {
    ...DEFAULT_APPEARANCE,
    ...stored,
    fontScale: clampFontScale(stored.fontScale ?? DEFAULT_APPEARANCE.fontScale),
  };
}

export function saveAppearance(appearance: AppearanceSettings, userId?: string | null): void {
  safeWriteJson(STORAGE_KEYS.APPEARANCE, appearance, userId);
}

export function loadFolders(userId?: string | null): ChatFolder[] {
  const stored = safeReadJson<ChatFolder[] | null>(STORAGE_KEYS.FOLDERS, null, userId);
  if (!Array.isArray(stored) || stored.length === 0) {
    return BUILTIN_FOLDERS;
  }
  const filtered = stored.filter(
    (f) => f.id !== 'folder-general' && f.id !== 'folder-coding'
  );
  return filtered.length > 0 ? filtered : BUILTIN_FOLDERS;
}

export function saveFolders(folders: ChatFolder[], userId?: string | null): void {
  safeWriteJson(STORAGE_KEYS.FOLDERS, folders, userId);
}

export function loadMemories(userId?: string | null): MemoryItem[] {
  const stored = safeReadJson<MemoryItem[]>(STORAGE_KEYS.MEMORIES, [], userId);
  return Array.isArray(stored) ? stored : [];
}

export function saveMemories(memories: MemoryItem[], userId?: string | null): void {
  safeWriteJson(STORAGE_KEYS.MEMORIES, memories, userId);
}

export function mergeWithBuiltinPersonas(
  incoming: PersonaProfile[] | null | undefined,
  options?: { preservePrivatePrompt?: boolean }
): PersonaProfile[] {
  const preservePrivatePrompt = Boolean(options?.preservePrivatePrompt);
  const incomingList = Array.isArray(incoming)
    ? incoming.filter((p) => p && typeof p.id === 'string' && !REMOVED_BUILTIN_PERSONA_IDS.has(p.id))
    : [];

  const incomingById = new Map<string, PersonaProfile>();
  for (const item of incomingList) {
    incomingById.set(item.id, item);
  }

  const builtinIds = new Set(BUILTIN_PERSONAS.map((b) => b.id));

  const mergedBuiltins: PersonaProfile[] = BUILTIN_PERSONAS.map((builtin) => {
    const found = incomingById.get(builtin.id);
    if (!found) {
      return { ...builtin };
    }

    if (builtin.id === MACHIAVELLI_PERSONA_ID) {
      return {
        ...builtin,
        name: found.name?.trim() || builtin.name,
        description: found.description?.trim() || builtin.description,
        temperature: typeof found.temperature === 'number' ? found.temperature : builtin.temperature,
        // Strictly load Machiavelli's private prompt from Supabase at runtime, never localStorage
        systemPrompt: preservePrivatePrompt ? String(found.systemPrompt || '') : '',
        isBuiltin: true,
      };
    }

    if (
      builtin.id === 'persona-default' &&
      found.systemPrompt.trim() === LEGACY_DEFAULT_ASSISTANT_PROMPT
    ) {
      return {
        ...found,
        description: builtin.description,
        systemPrompt: DEFAULT_BALANCED_ASSISTANT_PROMPT,
        isBuiltin: true,
      };
    }

    return {
      ...builtin,
      ...found,
      isBuiltin: true,
    };
  });

  const customPersonas = incomingList.filter((p) => !builtinIds.has(p.id));
  return [...mergedBuiltins, ...customPersonas];
}

export function loadPersonas(userId?: string | null): PersonaProfile[] {
  const stored = safeReadJson<PersonaProfile[] | null>(STORAGE_KEYS.PERSONAS, null, userId);
  return mergeWithBuiltinPersonas(stored, { preservePrivatePrompt: false });
}

export function savePersonas(personas: PersonaProfile[], userId?: string | null): void {
  // Never persist Machiavelli's private Supabase system prompt to localStorage
  const sanitized = personas
    .filter((p) => !REMOVED_BUILTIN_PERSONA_IDS.has(p.id))
    .map((p) => (p.id === MACHIAVELLI_PERSONA_ID ? { ...p, systemPrompt: '' } : p));
  safeWriteJson(STORAGE_KEYS.PERSONAS, sanitized, userId);
}

export function loadActivePersonaId(userId?: string | null): string {
  const saved = safeReadString(STORAGE_KEYS.ACTIVE_PERSONA_ID, userId) || 'persona-default';
  return REMOVED_BUILTIN_PERSONA_IDS.has(saved) ? 'persona-default' : saved;
}

export function saveActivePersonaId(personaId: string, userId?: string | null): void {
  safeWriteString(STORAGE_KEYS.ACTIVE_PERSONA_ID, personaId, userId);
}

export function loadSlashCommands(userId?: string | null): SlashCommand[] {
  const stored = safeReadJson<SlashCommand[] | null>(STORAGE_KEYS.SLASH_COMMANDS, null, userId);
  if (!Array.isArray(stored) || stored.length === 0) {
    return BUILTIN_SLASH_COMMANDS;
  }
  return stored;
}

export function saveSlashCommands(commands: SlashCommand[], userId?: string | null): void {
  safeWriteJson(STORAGE_KEYS.SLASH_COMMANDS, commands, userId);
}

export function loadToolSettings(userId?: string | null): ToolSettings {
  const stored = safeReadJson<Partial<ToolSettings>>(STORAGE_KEYS.TOOL_SETTINGS, {}, userId);
  return {
    ...DEFAULT_TOOL_SETTINGS,
    ...stored,
    enabledTools: {
      ...DEFAULT_TOOL_SETTINGS.enabledTools,
      ...(stored.enabledTools ?? {}),
    },
  };
}

export function saveToolSettings(settings: ToolSettings, userId?: string | null): void {
  safeWriteJson(STORAGE_KEYS.TOOL_SETTINGS, settings, userId);
}

export function loadSupabaseConfig(): SupabaseConfig {
  // Scrub any legacy client-stored Supabase credentials from localStorage
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('lumina_supabase_config_v1');
    }
  } catch {
    // Ignore storage access errors
  }

  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_SUPABASE_URL as string | undefined) || ''
      : '';
  const envKey =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || ''
      : '';
  return {
    url: envUrl.trim(),
    anonKey: envKey.trim(),
  };
}

export function loadSecuritySettings(userId?: string | null): SecuritySettings {
  const stored = safeReadJson<Partial<SecuritySettings>>(STORAGE_KEYS.SECURITY_SETTINGS, {}, userId);
  return {
    ...DEFAULT_SECURITY_SETTINGS,
    ...stored,
  };
}

export function saveSecuritySettings(settings: SecuritySettings, userId?: string | null): void {
  safeWriteJson(STORAGE_KEYS.SECURITY_SETTINGS, settings, userId);
}

export function loadUsageStats(userId?: string | null): UsageStats {
  const stored = safeReadJson<Partial<UsageStats>>(STORAGE_KEYS.USAGE_STATS, {}, userId);
  return {
    ...EMPTY_USAGE_STATS,
    ...stored,
    modelCounts:
      stored.modelCounts && typeof stored.modelCounts === 'object' ? stored.modelCounts : {},
    personaCounts:
      stored.personaCounts && typeof stored.personaCounts === 'object' ? stored.personaCounts : {},
  };
}

export function saveUsageStats(stats: UsageStats, userId?: string | null): void {
  safeWriteJson(STORAGE_KEYS.USAGE_STATS, stats, userId);
}

export function loadOnboardingCompleted(userId?: string | null): boolean {
  return safeReadString(STORAGE_KEYS.ONBOARDING_COMPLETED, userId) === 'true';
}

export function saveOnboardingCompleted(completed: boolean, userId?: string | null): void {
  safeWriteString(STORAGE_KEYS.ONBOARDING_COMPLETED, completed ? 'true' : 'false', userId);
}

export function loadLastAuthUserId(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEYS.LAST_AUTH_USER_ID);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function saveLastAuthUserId(userId: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const cleaned = userId.trim();
    if (cleaned) {
      window.localStorage.setItem(STORAGE_KEYS.LAST_AUTH_USER_ID, cleaned);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearLastAuthUserId(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(STORAGE_KEYS.LAST_AUTH_USER_ID);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Purges all legacy un-namespaced global `lumina_*_v1` keys so old cached
 * records can never bleed across accounts or into a fresh signed-out state.
 */
export function purgeLegacyGlobalStorageKeys(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    for (const key of LEGACY_GLOBAL_KEYS) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Clears all legacy global keys AND namespaced `lumina:<userId>:*` entries.
 * If `userId` is omitted, clears every `lumina:*` key across the origin.
 */
export function clearLocalUserData(userId?: string | null): void {
  purgeLegacyGlobalStorageKeys();
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const cleaned = typeof userId === 'string' ? userId.trim() : '';
    const prefix = cleaned ? `lumina:${cleaned}:` : 'lumina:';
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        keysToRemove.push(k);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadLicenseState(userId?: string | null): LicenseState {
  // Remove any legacy credit-based billing blob cleanly
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('lumina_billing_inr_v1');
    }
  } catch {
    // Ignore storage errors
  }

  const stored = safeReadJson<Partial<LicenseState>>(STORAGE_KEYS.LICENSE, {}, userId);
  const unlocked = Boolean(stored.unlocked && typeof stored.licenseId === 'string' && stored.licenseId.trim());
  const licenseId = unlocked ? String(stored.licenseId).trim() : null;
  const unlockedAt =
    unlocked && typeof stored.unlockedAt === 'number' && Number.isFinite(stored.unlockedAt)
      ? stored.unlockedAt
      : null;
  const activeReceipt =
    unlocked && stored.activeReceipt && typeof stored.activeReceipt === 'object'
      ? stored.activeReceipt
      : null;
  const attempts = Array.isArray(stored.attempts) ? stored.attempts : [];
  const rawStoredBackend = typeof stored.backendUrl === 'string' ? stored.backendUrl.trim() : '';
  const backendUrl = rawStoredBackend || DEFAULT_LICENSE_STATE.backendUrl;
  // Keep Demo / Sandbox Preview OFF by default; migrate legacy empty-backend demo state to live
  const paymentMode =
    stored.paymentMode === 'demo' && (rawStoredBackend.length > 0 || unlocked)
      ? 'demo'
      : 'live';

  const updatedAt =
    typeof stored.updatedAt === 'number' && Number.isFinite(stored.updatedAt)
      ? stored.updatedAt
      : unlockedAt ?? undefined;

  return {
    unlocked,
    licenseId,
    unlockedAt,
    activeReceipt,
    attempts,
    paymentMode,
    backendUrl,
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
}

export function saveLicenseState(state: LicenseState, userId?: string | null): void {
  safeWriteJson(STORAGE_KEYS.LICENSE, state, userId);
}

export function serializeBackup(payload: Omit<BackupPayload, 'version' | 'exportedAt'>): string {
  const sanitizedPersonas = payload.personas
    ? payload.personas
        .filter((p) => !REMOVED_BUILTIN_PERSONA_IDS.has(p.id))
        .map((p) => (p.id === MACHIAVELLI_PERSONA_ID ? { ...p, systemPrompt: '' } : p))
    : undefined;
  const full: BackupPayload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    ...payload,
    ...(sanitizedPersonas ? { personas: sanitizedPersonas } : {}),
  };
  return JSON.stringify(full, null, 2);
}

export function parseBackupJson(raw: string): { ok: true; data: BackupPayload } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw) as Partial<BackupPayload>;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Backup file must contain a JSON object.' };
    }
    if (!Array.isArray(parsed.endpoints) || !Array.isArray(parsed.chats)) {
      return { ok: false, error: 'Invalid backup format: missing endpoints or chats arrays.' };
    }

    const validEndpoints = parsed.endpoints.filter(
      (ep): ep is CustomEndpoint =>
        Boolean(ep && typeof ep.id === 'string' && typeof ep.name === 'string' && typeof ep.url === 'string')
    );

    const validChats = parsed.chats.filter(
      (chat): chat is ChatSession =>
        Boolean(chat && typeof chat.id === 'string' && typeof chat.title === 'string' && Array.isArray(chat.messages))
    );

    return {
      ok: true,
      data: {
        version: parsed.version === 2 ? 2 : 1,
        exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
        endpoints:
          validEndpoints.length > 0
            ? migrateEndpoints(validEndpoints).endpoints
            : createDefaultEndpoints(),
        chats: migrateChats(validChats).chats,
        folders: Array.isArray(parsed.folders) && parsed.folders.length > 0 ? parsed.folders : undefined,
        memories: Array.isArray(parsed.memories) ? parsed.memories : undefined,
        personas: Array.isArray(parsed.personas) && parsed.personas.length > 0 ? parsed.personas : undefined,
        slashCommands:
          Array.isArray(parsed.slashCommands) && parsed.slashCommands.length > 0
            ? parsed.slashCommands
            : undefined,
        agentSettings: normalizeAgentSettings(parsed.agentSettings),
        appearance: {
          ...DEFAULT_APPEARANCE,
          ...(parsed.appearance ?? {}),
          fontScale: clampFontScale(parsed.appearance?.fontScale ?? DEFAULT_APPEARANCE.fontScale),
        },
        toolSettings: parsed.toolSettings
          ? {
              ...DEFAULT_TOOL_SETTINGS,
              ...parsed.toolSettings,
              enabledTools: {
                ...DEFAULT_TOOL_SETTINGS.enabledTools,
                ...(parsed.toolSettings.enabledTools ?? {}),
              },
            }
          : undefined,
      },
    };
  } catch {
    return { ok: false, error: 'Could not parse JSON file. Please select a valid Lumina backup.' };
  }
}
