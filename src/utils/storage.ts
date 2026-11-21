import type {
  AgentModeSettings,
  AppearanceSettings,
  BackupPayload,
  ChatFolder,
  ChatSession,
  CustomEndpoint,
  MemoryItem,
  PersonaProfile,
  SecuritySettings,
  SlashCommand,
  SupabaseConfig,
  ToolSettings,
} from '../types';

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
} as const;

const LEGACY_AGENT_SYSTEM_PROMPT =
  "Rewrite the user's message into a concise, clear, efficient prompt. Return ONLY the rewritten prompt text with no quotes, no preamble, and no explanation.";

export const DEFAULT_AGENT_SYSTEM_PROMPT =
  "Rewrite the user's message into a clear, efficient prompt that preserves all user intent, nuance, and any explicit length or format instructions (such as 'short answer', 'detailed answer', 'in 2 sentences', or word counts). Return ONLY the rewritten prompt text with no quotes, no preamble, and no explanation.";

export const DEFAULT_AGENT_SETTINGS: AgentModeSettings = {
  enabled: false,
  mode: 'prompt-optimizer',
  executionMode: 'auto-send',
  systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPT,
  temperature: 0.7,
  topP: 0.95,
  maxTokens: 4096,
  repeatPenalty: 1.05,
  enableThinking: true,
  autoSaveMemories: false,
  kaggleTimerEnabled: true,
};

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'dark',
  compactMode: false,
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

export const BUILTIN_FOLDERS: ChatFolder[] = [
  { id: 'folder-projects', name: 'Projects', createdAt: 1 },
];

const LEGACY_DEFAULT_ASSISTANT_PROMPT =
  'You are a helpful, accurate, and concise AI assistant.';

export const DEFAULT_BALANCED_ASSISTANT_PROMPT =
  "Provide balanced, slightly detailed answers by default. Strictly follow any explicit length or format instructions from the user (such as 'short answer', 'detailed answer', 'in 2 sentences', or a specific word count).";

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
    temperature: 0.85,
    isBuiltin: true,
  },
  {
    id: 'persona-tutor',
    name: 'Study Tutor',
    description: 'Patient Socratic educator who breaks down complex concepts intuitively.',
    systemPrompt:
      'You are an insightful study tutor. Break complex ideas into clear mental models, step-by-step derivations, and short self-check questions.',
    temperature: 0.6,
    isBuiltin: true,
  },
  {
    id: 'persona-concise',
    name: 'Ultra-Concise',
    description: 'Maximum signal, minimum tokens. Bullet points and direct answers only.',
    systemPrompt:
      'Be maximally concise. Answer directly with zero filler, zero preamble, and compact bullet points or code only.',
    temperature: 0.3,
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

export function createDefaultEndpoints(): CustomEndpoint[] {
  return [
    {
      id: 'ep-kaggle-qwen-27b',
      name: 'Kaggle Qwen 27B',
      providerId: 'kaggle-qwen-27b',
      url: 'https://your-tunnel.ngrok-free.app/v1',
      apiMode: 'chat-completions',
      defaultModel: 'huihui-qwen3.8-27b',
      discoveredModels: ['huihui-qwen3.8-27b'],
      contextLength: '32768',
      apiKey: '',
      useForNewChats: true,
      isFallback: false,
      discoverModels: true,
      status: 'untested',
    },
  ];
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
  const stored = safeReadJson<CustomEndpoint[] | null>(STORAGE_KEYS.ENDPOINTS, null);
  if (!Array.isArray(stored) || stored.length === 0) {
    return createDefaultEndpoints();
  }
  return stored;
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
  const migratedPrompt =
    !stored.systemPrompt || stored.systemPrompt.trim() === LEGACY_AGENT_SYSTEM_PROMPT
      ? DEFAULT_AGENT_SYSTEM_PROMPT
      : stored.systemPrompt;
  return {
    ...DEFAULT_AGENT_SETTINGS,
    ...stored,
    systemPrompt: migratedPrompt,
  };
}

export function saveAgentSettings(settings: AgentModeSettings): void {
  safeWriteJson(STORAGE_KEYS.AGENT_SETTINGS, settings);
}

export function loadAppearance(): AppearanceSettings {
  const stored = safeReadJson<Partial<AppearanceSettings>>(STORAGE_KEYS.APPEARANCE, {});
  return {
    ...DEFAULT_APPEARANCE,
    ...stored,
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

export function loadPersonas(): PersonaProfile[] {
  const stored = safeReadJson<PersonaProfile[] | null>(STORAGE_KEYS.PERSONAS, null);
  if (!Array.isArray(stored) || stored.length === 0) {
    return BUILTIN_PERSONAS;
  }
  return stored.map((p) =>
    p.id === 'persona-default' && p.systemPrompt.trim() === LEGACY_DEFAULT_ASSISTANT_PROMPT
      ? {
          ...p,
          description: BUILTIN_PERSONAS[0].description,
          systemPrompt: DEFAULT_BALANCED_ASSISTANT_PROMPT,
        }
      : p
  );
}

export function savePersonas(personas: PersonaProfile[]): void {
  safeWriteJson(STORAGE_KEYS.PERSONAS, personas);
}

export function loadActivePersonaId(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEYS.ACTIVE_PERSONA_ID) || 'persona-default';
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

export function serializeBackup(payload: Omit<BackupPayload, 'version' | 'exportedAt'>): string {
  const full: BackupPayload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    ...payload,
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
        agentSettings: {
          ...DEFAULT_AGENT_SETTINGS,
          ...(parsed.agentSettings ?? {}),
        },
        appearance: {
          ...DEFAULT_APPEARANCE,
          ...(parsed.appearance ?? {}),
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
