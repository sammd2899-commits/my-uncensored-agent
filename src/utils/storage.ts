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

export const DEFAULT_MODEL_ID = 'qwen4-35b-a3b-unbound';
export const DEFAULT_API_KEY = 'lm-studio';
export const DEFAULT_CONTEXT_WINDOW_STR = '131072';
export const DEFAULT_THINKING_MODE: ThinkingMode = 'low';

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
    temperature: 0.7,
    topP: 0.8,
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
  temperature: 0.7,
  topP: 0.95,
  maxTokens: 4096,
  repeatPenalty: 1.0,
  enableThinking: true,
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

export const PRIMARY_QWEN_NAME = 'Qwen4 35B Unbound';
export const PRIMARY_QWEN_PROVIDER_ID = 'kaggle-qwen4-35b';
export const PRIMARY_QWEN_ENDPOINT_ID = 'ep-kaggle-qwen4-35b';

export const DEFAULT_IMAGE_NAME = 'Qwen-Image 2.1 Turbo';
export const DEFAULT_IMAGE_PROVIDER_ID = 'qwen-image-2.1-turbo';
export const DEFAULT_IMAGE_ENDPOINT_ID = 'ep-qwen-image-2-1-turbo';
export const DEFAULT_IMAGE_MODEL_ID = 'qwen-image-2.1-turbo';

const LEGACY_QWEN_MODEL_REGEX = /qwen3\.8/i;
const LEGACY_PRIMARY_PROVIDER_REGEX = /^kaggle-qwen-[2][7]b$/i;
const LEGACY_PRIMARY_ENDPOINT_ID_REGEX = /^ep-kaggle-qwen-[2][7]b$/i;
const LEGACY_PRIMARY_NAME_REGEX = /^(kaggle qwen [2][7]b|kaggle qwen4 35b)$/i;
const LEGACY_CONTEXT_NUM = 48 * 1024;

export function isLegacyQwenModelId(modelId?: string | null): boolean {
  return Boolean(modelId && LEGACY_QWEN_MODEL_REGEX.test(modelId));
}

export function isPrimaryQwenEndpoint(ep: Pick<CustomEndpoint, 'providerId'> | null | undefined): boolean {
  return Boolean(
    ep &&
      (ep.providerId === PRIMARY_QWEN_PROVIDER_ID ||
        LEGACY_PRIMARY_PROVIDER_REGEX.test(ep.providerId))
  );
}

export function isDefaultImageEndpoint(ep: Pick<CustomEndpoint, 'providerId'> | null | undefined): boolean {
  return Boolean(ep && ep.providerId === DEFAULT_IMAGE_PROVIDER_ID);
}

export function isBuiltinPresetEndpoint(ep: Pick<CustomEndpoint, 'providerId'> | null | undefined): boolean {
  return isPrimaryQwenEndpoint(ep) || isDefaultImageEndpoint(ep);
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

export function createDefaultImageEndpoint(useForNewChats = false): CustomEndpoint {
  return {
    id: DEFAULT_IMAGE_ENDPOINT_ID,
    name: DEFAULT_IMAGE_NAME,
    providerId: DEFAULT_IMAGE_PROVIDER_ID,
    url: '',
    apiMode: 'image-generation',
    defaultModel: DEFAULT_IMAGE_MODEL_ID,
    discoveredModels: [DEFAULT_IMAGE_MODEL_ID],
    contextLength: 'Auto',
    defaultImageSize: '1024x1024',
    apiKey: DEFAULT_API_KEY,
    useForNewChats,
    isFallback: false,
    discoverModels: true,
    status: 'untested',
  };
}

export function createDefaultEndpoints(): CustomEndpoint[] {
  return [createPrimaryQwenEndpoint(true), createDefaultImageEndpoint(false)];
}

export function migrateEndpoints(endpoints: CustomEndpoint[]): {
  endpoints: CustomEndpoint[];
  changed: boolean;
} {
  let changed = false;
  const migrated = endpoints.map((ep) => {
    let next = ep;
    const isLegacyPrimary =
      LEGACY_PRIMARY_PROVIDER_REGEX.test(ep.providerId || '') ||
      LEGACY_PRIMARY_ENDPOINT_ID_REGEX.test(ep.id || '');
    const isPrimary = isLegacyPrimary || ep.providerId === PRIMARY_QWEN_PROVIDER_ID;

    const nextDefaultModel = isLegacyQwenModelId(ep.defaultModel)
      ? DEFAULT_MODEL_ID
      : ep.defaultModel;

    const rawModels = Array.isArray(ep.discoveredModels) ? ep.discoveredModels : [];
    const mappedModels = rawModels.map((m) => (isLegacyQwenModelId(m) ? DEFAULT_MODEL_ID : m));
    const nextDiscoveredModels = Array.from(new Set(mappedModels));

    const numericCtx = Number(String(ep.contextLength || '').trim());
    const nextContextLength =
      numericCtx === LEGACY_CONTEXT_NUM ? DEFAULT_CONTEXT_WINDOW_STR : ep.contextLength;

    const nextProviderId = isLegacyPrimary ? PRIMARY_QWEN_PROVIDER_ID : ep.providerId;
    const nextId = LEGACY_PRIMARY_ENDPOINT_ID_REGEX.test(ep.id || '')
      ? PRIMARY_QWEN_ENDPOINT_ID
      : ep.id;
    const nextName =
      isPrimary && LEGACY_PRIMARY_NAME_REGEX.test((ep.name || '').trim())
        ? PRIMARY_QWEN_NAME
        : ep.name;
    const nextApiKey = isPrimary && !ep.apiKey ? DEFAULT_API_KEY : ep.apiKey;

    if (
      nextDefaultModel !== ep.defaultModel ||
      nextContextLength !== ep.contextLength ||
      nextProviderId !== ep.providerId ||
      nextId !== ep.id ||
      nextName !== ep.name ||
      nextApiKey !== ep.apiKey ||
      nextDiscoveredModels.length !== rawModels.length ||
      nextDiscoveredModels.some((m, idx) => m !== rawModels[idx])
    ) {
      changed = true;
      next = {
        ...ep,
        id: nextId,
        name: nextName,
        providerId: nextProviderId,
        defaultModel: nextDefaultModel,
        discoveredModels: nextDiscoveredModels,
        contextLength: nextContextLength,
        apiKey: nextApiKey,
      };
    }
    return next;
  });

  return { endpoints: migrated, changed };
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
 * Ensures the primary starter "Qwen4 35B Unbound" endpoint exists unless the user
 * explicitly double-confirmed deleting it in this account. Never overwrites an
 * existing primary endpoint or its saved URL.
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

/**
 * Ensures both built-in preset endpoints ("Qwen4 35B Unbound" and "Qwen-Image 2.1 Turbo")
 * exist unless the user explicitly double-confirmed deleting them. Never overwrites
 * existing endpoints or their saved URLs.
 */
export function ensureDefaultEndpoints(
  endpoints: CustomEndpoint[],
  options?: { primaryQwenDeleted?: boolean; defaultImageDeleted?: boolean }
): CustomEndpoint[] {
  const primaryDeleted = Boolean(options?.primaryQwenDeleted);
  const imageDeleted = Boolean(options?.defaultImageDeleted);

  let next = ensurePrimaryQwenEndpoint(endpoints, primaryDeleted);
  if (!imageDeleted && !next.some((ep) => isDefaultImageEndpoint(ep))) {
    const primaryIdx = next.findIndex((ep) => isPrimaryQwenEndpoint(ep));
    const imagePreset = createDefaultImageEndpoint(false);
    if (primaryIdx >= 0) {
      next = [
        ...next.slice(0, primaryIdx + 1),
        imagePreset,
        ...next.slice(primaryIdx + 1),
      ];
    } else {
      next = [...next, imagePreset];
    }
  }
  return next;
}

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadEndpoints(): CustomEndpoint[] {
  const storedAgent = safeReadJson<Partial<AgentModeSettings>>(STORAGE_KEYS.AGENT_SETTINGS, {});
  const primaryDeleted = Boolean(storedAgent.primaryQwenDeleted);
  const imageDeleted = Boolean(storedAgent.defaultImageDeleted);
  const stored = safeReadJson<CustomEndpoint[] | null>(STORAGE_KEYS.ENDPOINTS, null);
  if (!Array.isArray(stored) || stored.length === 0) {
    return ensureDefaultEndpoints([], {
      primaryQwenDeleted: primaryDeleted,
      defaultImageDeleted: imageDeleted,
    });
  }
  const ensured = ensureDefaultEndpoints(stored, {
    primaryQwenDeleted: primaryDeleted,
    defaultImageDeleted: imageDeleted,
  });
  const { endpoints: migrated, changed } = migrateEndpoints(ensured);
  if (changed) {
    saveEndpoints(migrated);
  }
  return migrated;
}

export function saveEndpoints(endpoints: CustomEndpoint[]): void {
  safeWriteJson(STORAGE_KEYS.ENDPOINTS, endpoints);
}

export function loadChats(): ChatSession[] {
  const stored = safeReadJson<ChatSession[]>(STORAGE_KEYS.CHATS, []);
  if (!Array.isArray(stored)) return [];
  const { chats: migrated, changed } = migrateChats(stored);
  if (changed) {
    saveChats(migrated);
  }
  return migrated;
}

export function saveChats(chats: ChatSession[]): void {
  safeWriteJson(STORAGE_KEYS.CHATS, chats);
}

export function loadActiveChatId(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEYS.ACTIVE_CHAT_ID);
  } catch {
    return null;
  }
}

export function saveActiveChatId(chatId: string | null): void {
  try {
    if (chatId) {
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_CHAT_ID, chatId);
    } else {
      window.localStorage.removeItem(STORAGE_KEYS.ACTIVE_CHAT_ID);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadThinkingMode(): ThinkingMode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.THINKING_MODE);
    if (isValidThinkingMode(raw)) return raw;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_THINKING_MODE;
}

export function saveThinkingMode(mode: ThinkingMode): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.THINKING_MODE, mode);
  } catch {
    // Ignore storage errors
  }
}

export function loadAgentSettings(): AgentModeSettings {
  const stored = safeReadJson<Partial<AgentModeSettings> | null>(STORAGE_KEYS.AGENT_SETTINGS, null);
  let persistedMode: ThinkingMode | null = null;
  try {
    const rawMode = window.localStorage.getItem(STORAGE_KEYS.THINKING_MODE);
    if (isValidThinkingMode(rawMode)) {
      persistedMode = rawMode;
    }
  } catch {
    // Ignore storage errors
  }
  return normalizeAgentSettings(stored, persistedMode);
}

export function saveAgentSettings(settings: AgentModeSettings): void {
  safeWriteJson(STORAGE_KEYS.AGENT_SETTINGS, settings);
  if (isValidThinkingMode(settings.thinkingMode)) {
    saveThinkingMode(settings.thinkingMode);
  }
}

export function loadAppearance(): AppearanceSettings {
  const stored = safeReadJson<Partial<AppearanceSettings>>(STORAGE_KEYS.APPEARANCE, {});
  return {
    ...DEFAULT_APPEARANCE,
    ...stored,
    fontScale: clampFontScale(stored.fontScale ?? DEFAULT_APPEARANCE.fontScale),
  };
}

export function saveAppearance(appearance: AppearanceSettings): void {
  safeWriteJson(STORAGE_KEYS.APPEARANCE, appearance);
}

export function loadFolders(): ChatFolder[] {
  const stored = safeReadJson<ChatFolder[] | null>(STORAGE_KEYS.FOLDERS, null);
  if (!Array.isArray(stored) || stored.length === 0) {
    return BUILTIN_FOLDERS;
  }
  const filtered = stored.filter(
    (f) => f.id !== 'folder-general' && f.id !== 'folder-coding'
  );
  return filtered.length > 0 ? filtered : BUILTIN_FOLDERS;
}

export function saveFolders(folders: ChatFolder[]): void {
  safeWriteJson(STORAGE_KEYS.FOLDERS, folders);
}

export function loadMemories(): MemoryItem[] {
  const stored = safeReadJson<MemoryItem[]>(STORAGE_KEYS.MEMORIES, []);
  return Array.isArray(stored) ? stored : [];
}

export function saveMemories(memories: MemoryItem[]): void {
  safeWriteJson(STORAGE_KEYS.MEMORIES, memories);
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

export function loadPersonas(): PersonaProfile[] {
  const stored = safeReadJson<PersonaProfile[] | null>(STORAGE_KEYS.PERSONAS, null);
  return mergeWithBuiltinPersonas(stored, { preservePrivatePrompt: false });
}

export function savePersonas(personas: PersonaProfile[]): void {
  // Never persist Machiavelli's private Supabase system prompt to localStorage
  const sanitized = personas
    .filter((p) => !REMOVED_BUILTIN_PERSONA_IDS.has(p.id))
    .map((p) => (p.id === MACHIAVELLI_PERSONA_ID ? { ...p, systemPrompt: '' } : p));
  safeWriteJson(STORAGE_KEYS.PERSONAS, sanitized);
}

export function loadActivePersonaId(): string {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.ACTIVE_PERSONA_ID) || 'persona-default';
    return REMOVED_BUILTIN_PERSONA_IDS.has(saved) ? 'persona-default' : saved;
  } catch {
    return 'persona-default';
  }
}

export function saveActivePersonaId(personaId: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_PERSONA_ID, personaId);
  } catch {
    // Ignore storage errors
  }
}

export function loadSlashCommands(): SlashCommand[] {
  const stored = safeReadJson<SlashCommand[] | null>(STORAGE_KEYS.SLASH_COMMANDS, null);
  if (!Array.isArray(stored) || stored.length === 0) {
    return BUILTIN_SLASH_COMMANDS;
  }
  return stored;
}

export function saveSlashCommands(commands: SlashCommand[]): void {
  safeWriteJson(STORAGE_KEYS.SLASH_COMMANDS, commands);
}

export function loadToolSettings(): ToolSettings {
  const stored = safeReadJson<Partial<ToolSettings>>(STORAGE_KEYS.TOOL_SETTINGS, {});
  return {
    ...DEFAULT_TOOL_SETTINGS,
    ...stored,
    enabledTools: {
      ...DEFAULT_TOOL_SETTINGS.enabledTools,
      ...(stored.enabledTools ?? {}),
    },
  };
}

export function saveToolSettings(settings: ToolSettings): void {
  safeWriteJson(STORAGE_KEYS.TOOL_SETTINGS, settings);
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

export function loadSecuritySettings(): SecuritySettings {
  const stored = safeReadJson<Partial<SecuritySettings>>(STORAGE_KEYS.SECURITY_SETTINGS, {});
  return {
    ...DEFAULT_SECURITY_SETTINGS,
    ...stored,
  };
}

export function saveSecuritySettings(settings: SecuritySettings): void {
  safeWriteJson(STORAGE_KEYS.SECURITY_SETTINGS, settings);
}

export function loadUsageStats(): UsageStats {
  const stored = safeReadJson<Partial<UsageStats>>(STORAGE_KEYS.USAGE_STATS, {});
  return {
    ...EMPTY_USAGE_STATS,
    ...stored,
    modelCounts:
      stored.modelCounts && typeof stored.modelCounts === 'object' ? stored.modelCounts : {},
    personaCounts:
      stored.personaCounts && typeof stored.personaCounts === 'object' ? stored.personaCounts : {},
  };
}

export function saveUsageStats(stats: UsageStats): void {
  safeWriteJson(STORAGE_KEYS.USAGE_STATS, stats);
}

export function loadOnboardingCompleted(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEYS.ONBOARDING_COMPLETED) === 'true';
  } catch {
    return false;
  }
}

export function saveOnboardingCompleted(completed: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.ONBOARDING_COMPLETED, completed ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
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

export function clearLocalUserData(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const keysToClear = [
      STORAGE_KEYS.ENDPOINTS,
      STORAGE_KEYS.CHATS,
      STORAGE_KEYS.ACTIVE_CHAT_ID,
      STORAGE_KEYS.AGENT_SETTINGS,
      STORAGE_KEYS.THINKING_MODE,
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
      'lumina_billing_inr_v1',
    ];
    for (const key of keysToClear) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadLicenseState(): LicenseState {
  // Remove any legacy credit-based billing blob cleanly
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('lumina_billing_inr_v1');
    }
  } catch {
    // Ignore storage errors
  }

  const stored = safeReadJson<Partial<LicenseState>>(STORAGE_KEYS.LICENSE, {});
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

export function saveLicenseState(state: LicenseState): void {
  safeWriteJson(STORAGE_KEYS.LICENSE, state);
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
