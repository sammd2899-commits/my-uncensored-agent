import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AgentModeSettings,
  AppearanceSettings,
  ChatFolder,
  ChatMessage,
  ChatSession,
  CustomEndpoint,
  MemoryItem,
  PersonaProfile,
  SecuritySettings,
  SlashCommand,
  SupabaseConfig,
  ToolSettings,
} from '../types';
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APPEARANCE,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_TOOL_SETTINGS,
} from '../utils/storage';

let cachedKey = '';
let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(config: SupabaseConfig): boolean {
  const url = config.url.trim();
  const key = config.anonKey.trim();
  return Boolean(url && key && /^https?:\/\//i.test(url));
}

export function getSupabaseClient(config: SupabaseConfig): SupabaseClient | null {
  if (!isSupabaseConfigured(config)) return null;
  const sig = `${config.url.trim()}::${config.anonKey.trim()}`;
  if (cachedClient && cachedKey === sig) return cachedClient;
  cachedKey = sig;
  cachedClient = createClient(config.url.trim(), config.anonKey.trim(), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return cachedClient;
}

export interface SupabaseTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
}

export async function testSupabaseConnection(
  config: SupabaseConfig
): Promise<SupabaseTestResult> {
  const client = getSupabaseClient(config);
  if (!client) {
    return {
      ok: false,
      message: 'Enter a valid Supabase Project URL (https://...) and Anon API Key.',
      latencyMs: 0,
    };
  }
  const started = performance.now();
  try {
    const { error } = await client.from('user_settings').select('id').limit(1);
    const latencyMs = Math.round(performance.now() - started);
    if (error) {
      return {
        ok: false,
        message:
          error.code === '42P01' || error.message.includes('does not exist')
            ? 'Connected to Supabase, but tables are missing. Run the SQL schema in your Supabase SQL Editor first.'
            : `Supabase error: ${error.message}`,
        latencyMs,
      };
    }
    return {
      ok: true,
      message: `Connected to Supabase in ${latencyMs}ms · All tables ready`,
      latencyMs,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Failed to connect to Supabase.',
      latencyMs: Math.round(performance.now() - started),
    };
  }
}

export interface CloudPullPayload {
  endpoints?: CustomEndpoint[];
  folders?: ChatFolder[];
  chats?: ChatSession[];
  memories?: MemoryItem[];
  personas?: PersonaProfile[];
  slashCommands?: SlashCommand[];
  agentSettings?: AgentModeSettings;
  appearance?: AppearanceSettings;
  toolSettings?: ToolSettings;
  securitySettings?: SecuritySettings;
}

export async function pullAllFromSupabase(
  config: SupabaseConfig
): Promise<{ ok: true; data: CloudPullPayload } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  try {
    const [
      epRes,
      folderRes,
      chatRes,
      msgRes,
      memRes,
      personaRes,
      cmdRes,
      settingsRes,
    ] = await Promise.all([
      client.from('endpoints').select('*'),
      client.from('folders').select('*').order('created_at', { ascending: true }),
      client.from('chats').select('*').order('updated_at', { ascending: false }),
      client.from('messages').select('*').order('created_at', { ascending: true }),
      client.from('memories').select('*').order('created_at', { ascending: false }),
      client.from('personas').select('*'),
      client.from('slash_commands').select('*'),
      client.from('user_settings').select('*').eq('id', 'default').maybeSingle(),
    ]);

    const firstErr =
      epRes.error ||
      folderRes.error ||
      chatRes.error ||
      msgRes.error ||
      memRes.error ||
      personaRes.error ||
      cmdRes.error ||
      settingsRes.error;
    if (firstErr) {
      return { ok: false, error: firstErr.message };
    }

    const endpoints: CustomEndpoint[] | undefined =
      epRes.data && epRes.data.length > 0
        ? epRes.data.map((row) => ({
            id: String(row.id),
            name: String(row.name),
            providerId: String(row.provider_id),
            url: String(row.url),
            apiMode: (row.api_mode || 'chat-completions') as CustomEndpoint['apiMode'],
            defaultModel: String(row.default_model || ''),
            discoveredModels: Array.isArray(row.discovered_models) ? row.discovered_models : [],
            contextLength: String(row.context_length || 'Auto'),
            apiKey: String(row.api_key || ''),
            useForNewChats: Boolean(row.use_for_new_chats),
            isFallback: Boolean(row.is_fallback),
            discoverModels: row.discover_models !== false,
            status: (row.status || 'untested') as CustomEndpoint['status'],
            lastError: row.last_error || undefined,
            lastTestedAt: row.last_tested_at ? Number(row.last_tested_at) : undefined,
          }))
        : undefined;

    const folders: ChatFolder[] | undefined =
      folderRes.data && folderRes.data.length > 0
        ? folderRes.data.map((row) => ({
            id: String(row.id),
            name: String(row.name),
            createdAt: Number(row.created_at || Date.now()),
          }))
        : undefined;

    const messagesByChat = new Map<string, ChatMessage[]>();
    for (const row of msgRes.data || []) {
      const chatId = String(row.chat_id);
      const list = messagesByChat.get(chatId) || [];
      list.push({
        id: String(row.id),
        role: row.role === 'user' ? 'user' : 'assistant',
        content: String(row.content || ''),
        reasoning: row.reasoning || undefined,
        originalPrompt: row.original_prompt || undefined,
        optimizedPrompt: row.optimized_prompt || undefined,
        promptUsed: row.prompt_used || undefined,
        attachments: Array.isArray(row.attachments) ? row.attachments : undefined,
        toolCalls: Array.isArray(row.tool_calls) ? row.tool_calls : undefined,
        autonomousSteps: Array.isArray(row.autonomous_steps) ? row.autonomous_steps : undefined,
        endpointName: row.endpoint_name || undefined,
        modelId: row.model_id || undefined,
        error: row.error || undefined,
        createdAt: Number(row.created_at || Date.now()),
      });
      messagesByChat.set(chatId, list);
    }

    const chats: ChatSession[] | undefined =
      chatRes.data && chatRes.data.length > 0
        ? chatRes.data.map((row) => ({
            id: String(row.id),
            title: String(row.title || 'New Chat'),
            endpointId: String(row.endpoint_id || ''),
            modelId: String(row.model_id || ''),
            folderId: row.folder_id || null,
            pinned: Boolean(row.pinned),
            personaId: row.persona_id || undefined,
            compactedSummary: row.compacted_summary || undefined,
            createdAt: Number(row.created_at || Date.now()),
            updatedAt: Number(row.updated_at || Date.now()),
            messages: messagesByChat.get(String(row.id)) || [],
          }))
        : undefined;

    const memories: MemoryItem[] | undefined =
      memRes.data && memRes.data.length > 0
        ? memRes.data.map((row) => ({
            id: String(row.id),
            content: String(row.content || ''),
            category: String(row.category || 'general'),
            enabled: row.enabled !== false,
            createdAt: Number(row.created_at || Date.now()),
            updatedAt: Number(row.updated_at || Date.now()),
          }))
        : undefined;

    const personas: PersonaProfile[] | undefined =
      personaRes.data && personaRes.data.length > 0
        ? personaRes.data.map((row) => ({
            id: String(row.id),
            name: String(row.name),
            description: String(row.description || ''),
            systemPrompt: String(row.system_prompt || ''),
            temperature: Number(row.temperature ?? 0.7),
            isBuiltin: Boolean(row.is_builtin),
          }))
        : undefined;

    const slashCommands: SlashCommand[] | undefined =
      cmdRes.data && cmdRes.data.length > 0
        ? cmdRes.data.map((row) => ({
            id: String(row.id),
            trigger: String(row.trigger),
            label: String(row.label),
            description: String(row.description || ''),
            template: String(row.template || ''),
            isBuiltin: Boolean(row.is_builtin),
          }))
        : undefined;

    const sRow = settingsRes.data;
    const agentSettings = sRow?.agent_settings
      ? { ...DEFAULT_AGENT_SETTINGS, ...sRow.agent_settings }
      : undefined;
    const appearance = sRow?.appearance
      ? { ...DEFAULT_APPEARANCE, ...sRow.appearance }
      : undefined;
    const toolSettings = sRow?.tool_settings
      ? {
          ...DEFAULT_TOOL_SETTINGS,
          ...sRow.tool_settings,
          enabledTools: {
            ...DEFAULT_TOOL_SETTINGS.enabledTools,
            ...(sRow.tool_settings.enabledTools || {}),
          },
        }
      : undefined;
    const securitySettings = sRow?.security_settings
      ? { ...DEFAULT_SECURITY_SETTINGS, ...sRow.security_settings }
      : undefined;

    return {
      ok: true,
      data: {
        endpoints,
        folders,
        chats,
        memories,
        personas,
        slashCommands,
        agentSettings,
        appearance,
        toolSettings,
        securitySettings,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to pull from Supabase.',
    };
  }
}

export async function pushEndpointsToSupabase(
  config: SupabaseConfig,
  endpoints: CustomEndpoint[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || endpoints.length === 0) return;
  const rows = endpoints.map((ep) => ({
    id: ep.id,
    name: ep.name,
    provider_id: ep.providerId,
    url: ep.url,
    api_mode: ep.apiMode,
    default_model: ep.defaultModel,
    discovered_models: ep.discoveredModels,
    context_length: ep.contextLength,
    api_key: ep.apiKey,
    use_for_new_chats: ep.useForNewChats,
    is_fallback: Boolean(ep.isFallback),
    discover_models: ep.discoverModels,
    status: ep.status,
    last_error: ep.lastError ?? null,
    last_tested_at: ep.lastTestedAt ?? null,
    updated_at: new Date().toISOString(),
  }));
  await client.from('endpoints').upsert(rows, { onConflict: 'id' });
}

export async function deleteEndpointFromSupabase(
  config: SupabaseConfig,
  endpointId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;
  await client.from('endpoints').delete().eq('id', endpointId);
}

export async function pushFoldersToSupabase(
  config: SupabaseConfig,
  folders: ChatFolder[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || folders.length === 0) return;
  const rows = folders.map((f) => ({
    id: f.id,
    name: f.name,
    created_at: f.createdAt,
    updated_at: new Date().toISOString(),
  }));
  await client.from('folders').upsert(rows, { onConflict: 'id' });
}

export async function deleteFolderFromSupabase(
  config: SupabaseConfig,
  folderId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;
  await client.from('folders').delete().eq('id', folderId);
}

export async function pushChatToSupabase(
  config: SupabaseConfig,
  chat: ChatSession
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;

  await client.from('chats').upsert(
    {
      id: chat.id,
      title: chat.title,
      endpoint_id: chat.endpointId,
      model_id: chat.modelId,
      folder_id: chat.folderId ?? null,
      pinned: Boolean(chat.pinned),
      persona_id: chat.personaId ?? null,
      compacted_summary: chat.compactedSummary ?? null,
      created_at: chat.createdAt,
      updated_at: chat.updatedAt,
    },
    { onConflict: 'id' }
  );

  if (chat.messages.length > 0) {
    const msgRows = chat.messages.map((m) => ({
      id: m.id,
      chat_id: chat.id,
      role: m.role,
      content: m.content,
      reasoning: m.reasoning ?? null,
      original_prompt: m.originalPrompt ?? null,
      optimized_prompt: m.optimizedPrompt ?? null,
      prompt_used: m.promptUsed ?? null,
      attachments: m.attachments ?? null,
      tool_calls: m.toolCalls ?? null,
      autonomous_steps: m.autonomousSteps ?? null,
      endpoint_name: m.endpointName ?? null,
      model_id: m.modelId ?? null,
      error: m.error ?? null,
      created_at: m.createdAt,
    }));
    await client.from('messages').upsert(msgRows, { onConflict: 'id' });
  }
}

export async function deleteChatFromSupabase(
  config: SupabaseConfig,
  chatId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;
  await client.from('chats').delete().eq('id', chatId);
}

export async function pushMemoriesToSupabase(
  config: SupabaseConfig,
  memories: MemoryItem[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || memories.length === 0) return;
  const rows = memories.map((m) => ({
    id: m.id,
    content: m.content,
    category: m.category,
    enabled: m.enabled,
    created_at: m.createdAt,
    updated_at: m.updatedAt,
  }));
  await client.from('memories').upsert(rows, { onConflict: 'id' });
}

export async function deleteMemoryFromSupabase(
  config: SupabaseConfig,
  memoryId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;
  await client.from('memories').delete().eq('id', memoryId);
}

export async function pushPersonasToSupabase(
  config: SupabaseConfig,
  personas: PersonaProfile[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || personas.length === 0) return;
  const rows = personas.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    system_prompt: p.systemPrompt,
    temperature: p.temperature,
    is_builtin: Boolean(p.isBuiltin),
    updated_at: new Date().toISOString(),
  }));
  await client.from('personas').upsert(rows, { onConflict: 'id' });
}

export async function deletePersonaFromSupabase(
  config: SupabaseConfig,
  personaId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;
  await client.from('personas').delete().eq('id', personaId);
}

export async function fetchPersonaPromptFromSupabase(
  config: SupabaseConfig,
  personaId: string
): Promise<{ ok: true; systemPrompt: string; found: boolean } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client
      .from('personas')
      .select('id, system_prompt')
      .eq('id', personaId)
      .maybeSingle();
    if (error) {
      return { ok: false, error: error.message };
    }
    return {
      ok: true,
      systemPrompt: typeof data?.system_prompt === 'string' ? data.system_prompt : '',
      found: Boolean(data),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to load persona prompt from Supabase.',
    };
  }
}

export async function pushSlashCommandsToSupabase(
  config: SupabaseConfig,
  commands: SlashCommand[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || commands.length === 0) return;
  const rows = commands.map((c) => ({
    id: c.id,
    trigger: c.trigger,
    label: c.label,
    description: c.description,
    template: c.template,
    is_builtin: Boolean(c.isBuiltin),
    updated_at: new Date().toISOString(),
  }));
  await client.from('slash_commands').upsert(rows, { onConflict: 'id' });
}

export async function deleteSlashCommandFromSupabase(
  config: SupabaseConfig,
  commandId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;
  await client.from('slash_commands').delete().eq('id', commandId);
}

export async function pushUserSettingsToSupabase(
  config: SupabaseConfig,
  settings: {
    agentSettings: AgentModeSettings;
    appearance: AppearanceSettings;
    toolSettings: ToolSettings;
    securitySettings: SecuritySettings;
  }
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;
  await client.from('user_settings').upsert(
    {
      id: 'default',
      agent_settings: settings.agentSettings,
      appearance: settings.appearance,
      tool_settings: settings.toolSettings,
      security_settings: settings.securitySettings,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
}

export async function pushAllToSupabase(
  config: SupabaseConfig,
  state: {
    endpoints: CustomEndpoint[];
    folders: ChatFolder[];
    chats: ChatSession[];
    memories: MemoryItem[];
    personas: PersonaProfile[];
    slashCommands: SlashCommand[];
    agentSettings: AgentModeSettings;
    appearance: AppearanceSettings;
    toolSettings: ToolSettings;
    securitySettings: SecuritySettings;
  }
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured(config)) {
    return { ok: false, error: 'Supabase is not configured.' };
  }
  try {
    await Promise.all([
      pushEndpointsToSupabase(config, state.endpoints),
      pushFoldersToSupabase(config, state.folders),
      pushMemoriesToSupabase(config, state.memories),
      pushPersonasToSupabase(config, state.personas),
      pushSlashCommandsToSupabase(config, state.slashCommands),
      pushUserSettingsToSupabase(config, {
        agentSettings: state.agentSettings,
        appearance: state.appearance,
        toolSettings: state.toolSettings,
        securitySettings: state.securitySettings,
      }),
    ]);
    for (const chat of state.chats) {
      await pushChatToSupabase(config, chat);
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to push data to Supabase.',
    };
  }
}
