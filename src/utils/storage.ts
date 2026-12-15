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
  ToolSettings,
  UsageStats,
} from '../types';
import { BACKEND_URL } from '../services/paymentService';
import { EMPTY_USAGE_STATS } from './multiUserUtils';

export const STORAGE_KEYS = {
  ENDPOINTS: 'lumina_endpoints_v1',
  CHATS: 'lumina_chats_v1',
  ACTIVE_CHAT_ID: 'lumina_active_chat_v1',
  AGENT_SETTINGS: 'lumina_agent_settings_v1',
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

export const DEFAULT_AGENT_SETTINGS: AgentModeSettings = {
  enabled: false,
  mode: 'prompt-optimizer',
  executionMode: 'auto-send',
  systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPT,
  temperature: 0.65,
  topP: 0.9,
  maxTokens: 4096,
  repeatPenalty: 1.08,
  enableThinking: false,
  autoSaveMemories: true,
  kaggleTimerEnabled: true,
};

export function normalizeAgentSettings(
  raw?: Partial<AgentModeSettings> | null
): AgentModeSettings {
  return {
    ...DEFAULT_AGENT_SETTINGS,
    ...(raw ?? {}),
    systemPrompt: resolveAgentSystemPrompt(raw?.systemPrompt),
    // Always use built-in Qwen 27B tuned sampling defaults so stale saved slider values cannot linger
    temperature: DEFAULT_AGENT_SETTINGS.temperature,
    topP: DEFAULT_AGENT_SETTINGS.topP,
    maxTokens: DEFAULT_AGENT_SETTINGS.maxTokens,
    repeatPenalty: DEFAULT_AGENT_SETTINGS.repeatPenalty,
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
    temperature: 0.65,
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

export const PRIMARY_QWEN_PROVIDER_ID = 'kaggle-qwen-27b';
export const PRIMARY_QWEN_ENDPOINT_ID = 'ep-kaggle-qwen-27b';

export function isPrimaryQwenEndpoint(ep: Pick<CustomEndpoint, 'providerId'> | null | undefined): boolean {
  return Boolean(ep && ep.providerId === PRIMARY_QWEN_PROVIDER_ID);
}

export function createPrimaryQwenEndpoint(useForNewChats = true): CustomEndpoint {
  return {
    id: PRIMARY_QWEN_ENDPOINT_ID,
    name: 'Kaggle Qwen 27B',
    providerId: PRIMARY_QWEN_PROVIDER_ID,
    url: '',
    apiMode: 'chat-completions',
    defaultModel: 'huihui-qwen3.8-27b',
    discoveredModels: ['huihui-qwen3.8-27b'],
    contextLength: '49152',
    apiKey: 'lm-studio',
    useForNewChats,
    isFallback: false,
    discoverModels: true,
    status: 'untested',
  };
}

export function createDefaultEndpoints(): CustomEndpoint[] {
  return [createPrimaryQwenEndpoint(true)];
}

/**
 * Ensures the primary starter "Kaggle Qwen 27B" endpoint exists unless the user
 * explicitly double-confirmed deleting it in this account. Never overwrites an
 * existing `kaggle-qwen-27b` endpoint or its saved URL.
 */
export function ensurePrimaryQwenEndpoint(
  endpoints: CustomEndpoint[],
  primaryQwenDeleted = false
): CustomEndpoint[] {
  if (primaryQwenDeleted) return endpoints;
  if (endpoints.some((ep) => ep.providerId === PRIMARY_QWEN_PROVIDER_ID)) {
    return endpoints;
  }
  const hasOtherDefault = endpoints.some((ep) => ep.useForNewChats);
  return [createPrimaryQwenEndpoint(!hasOtherDefault), ...endpoints];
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
  const stored = safeReadJson<CustomEndpoint[] | null>(STORAGE_KEYS.ENDPOINTS, null);
  if (!Array.isArray(stored) || stored.length === 0) {
    return primaryDeleted ? [] : createDefaultEndpoints();
  }
  return ensurePrimaryQwenEndpoint(stored, primaryDeleted);
}

export function saveEndpoints(endpoints: CustomEndpoint[]): void {
  safeWriteJson(STORAGE_KEYS.ENDPOINTS, endpoints);
}

export function loadChats(): ChatSession[] {
  const stored = safeReadJson<ChatSession[]>(STORAGE_KEYS.CHATS, []);
  return Array.isArray(stored) ? stored : [];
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

export function loadAgentSettings(): AgentModeSettings {
  const stored = safeReadJson<Partial<AgentModeSettings>>(STORAGE_KEYS.AGENT_SETTINGS, {});
  return normalizeAgentSettings(stored);
}

export function saveAgentSettings(settings: AgentModeSettings): void {
  safeWriteJson(STORAGE_KEYS.AGENT_SETTINGS, settings);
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
        endpoints: validEndpoints.length > 0 ? validEndpoints : createDefaultEndpoints(),
        chats: validChats,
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
