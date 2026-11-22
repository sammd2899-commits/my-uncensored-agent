import { createClient, type AuthChangeEvent, type Session, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AgentModeSettings,
  AppearanceSettings,
  AuthUserProfile,
  ChatFolder,
  ChatMessage,
  ChatSession,
  CustomEndpoint,
  FeedbackCategory,
  ImageSizeOption,
  MarketplaceCategory,
  MarketplacePersona,
  MemoryItem,
  PersonaProfile,
  PublicSharedChat,
  SecuritySettings,
  SlashCommand,
  SupabaseConfig,
  ToolSettings,
  UsageStats,
} from '../types';
import { formatGeneratedImageMarker, parseGeneratedImageMarker } from '../utils/imageStore';
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APPEARANCE,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_TOOL_SETTINGS,
  MACHIAVELLI_PERSONA_ID,
} from '../utils/storage';
import {
  EMPTY_USAGE_STATS,
  MARKETPLACE_LIMITS,
  isValidUuid,
  validateFeedbackInput,
  validateMarketplacePersonaInput,
} from '../utils/multiUserUtils';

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
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return cachedClient;
}

function toAuthProfile(session: Session | null): AuthUserProfile | null {
  if (!session?.user?.id) return null;
  return {
    id: session.user.id,
    email: session.user.email || '',
  };
}

// ============================================================
// Supabase Auth Helpers
// ============================================================

export async function getCurrentAuthUser(config: SupabaseConfig): Promise<AuthUserProfile | null> {
  const client = getSupabaseClient(config);
  if (!client) return null;
  try {
    const { data, error } = await client.auth.getSession();
    if (error) return null;
    return toAuthProfile(data.session);
  } catch {
    return null;
  }
}

export function subscribeToAuthChanges(
  config: SupabaseConfig,
  onChange: (user: AuthUserProfile | null, event: AuthChangeEvent) => void
): () => void {
  const client = getSupabaseClient(config);
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((event, session) => {
    onChange(toAuthProfile(session), event);
  });
  return () => {
    data.subscription.unsubscribe();
  };
}

export async function signInWithEmailPassword(
  config: SupabaseConfig,
  email: string,
  password: string
): Promise<{ ok: true; user: AuthUserProfile } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) return { ok: false, error: error.message };
    const profile = toAuthProfile(data.session);
    if (!profile) return { ok: false, error: 'Could not establish session. Please try again.' };
    return { ok: true, user: profile };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Sign-in failed.',
    };
  }
}

export async function signUpWithEmailPassword(
  config: SupabaseConfig,
  email: string,
  password: string
): Promise<
  | { ok: true; user: AuthUserProfile | null; needsEmailConfirmation: boolean }
  | { ok: false; error: string }
> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.auth.signUp({
      email: email.trim(),
      password,
    });
    if (error) return { ok: false, error: error.message };
    const profile = toAuthProfile(data.session);
    return {
      ok: true,
      user: profile,
      needsEmailConfirmation: !profile,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Sign-up failed.',
    };
  }
}

export async function sendPasswordResetEmail(
  config: SupabaseConfig,
  email: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
      redirectTo,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not send reset email.',
    };
  }
}

export async function signOutFromSupabase(config: SupabaseConfig): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;
  try {
    await client.auth.signOut();
  } catch {
    // Ignore sign-out errors
  }
}

// ============================================================
// Multi-User Cloud Pull & Push (RLS + user_id scoped)
// ============================================================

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
  onboardingCompleted: boolean;
  usageStats?: UsageStats;
}

export async function pullAllFromSupabase(
  config: SupabaseConfig,
  userId: string
): Promise<{ ok: true; data: CloudPullPayload } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Not authenticated.' };

  try {
    const [
      epRes,
      folderRes,
      chatRes,
      msgRes,
      memRes,
      personaRes,
      globalPersonaRes,
      cmdRes,
      settingsRes,
      usageRes,
    ] = await Promise.all([
      client.from('endpoints').select('*').eq('user_id', userId).limit(50),
      client
        .from('folders')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .limit(50),
      client
        .from('chats')
        .select('*')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(100),
      client
        .from('messages')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .limit(1500),
      client
        .from('memories')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(200),
      client.from('personas').select('*').eq('user_id', userId).limit(50),
      client
        .from('global_personas')
        .select('id, name, description, system_prompt, temperature, is_builtin')
        .limit(20),
      client.from('slash_commands').select('*').eq('user_id', userId).limit(50),
      client.from('user_settings').select('*').eq('user_id', userId).maybeSingle(),
      client.from('usage_stats').select('*').eq('user_id', userId).maybeSingle(),
    ]);

    const coreErr =
      epRes.error ||
      folderRes.error ||
      chatRes.error ||
      msgRes.error ||
      memRes.error ||
      personaRes.error ||
      cmdRes.error ||
      settingsRes.error;
    if (coreErr) {
      return { ok: false, error: coreErr.message };
    }

    const VALID_IMAGE_SIZES = new Set<string>(['1024x1024', '768x1344', '1344x768', '512x512']);
    const endpoints: CustomEndpoint[] | undefined =
      epRes.data && epRes.data.length > 0
        ? epRes.data.map((row) => {
            const apiMode = (row.api_mode || 'chat-completions') as CustomEndpoint['apiMode'];
            const rawCtx = String(row.context_length || 'Auto');
            const defaultImageSize: ImageSizeOption | undefined =
              apiMode === 'image-generation' && VALID_IMAGE_SIZES.has(rawCtx)
                ? (rawCtx as ImageSizeOption)
                : apiMode === 'image-generation'
                  ? '1024x1024'
                  : undefined;
            return {
              id: String(row.id),
              name: String(row.name),
              providerId: String(row.provider_id),
              url: String(row.url),
              apiMode,
              defaultModel: String(row.default_model || ''),
              discoveredModels: Array.isArray(row.discovered_models) ? row.discovered_models : [],
              contextLength: apiMode === 'image-generation' ? 'Auto' : rawCtx,
              defaultImageSize,
              apiKey: String(row.api_key || ''),
              useForNewChats: Boolean(row.use_for_new_chats),
              isFallback: Boolean(row.is_fallback),
              discoverModels: row.discover_models !== false,
              status: (row.status || 'untested') as CustomEndpoint['status'],
              lastError: row.last_error || undefined,
              lastTestedAt: row.last_tested_at ? Number(row.last_tested_at) : undefined,
            };
          })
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
      const contentStr = String(row.content || '');
      const markerPrompt = parseGeneratedImageMarker(contentStr);
      list.push({
        id: String(row.id),
        role: row.role === 'user' ? 'user' : 'assistant',
        content: contentStr,
        reasoning: row.reasoning || undefined,
        originalPrompt: row.original_prompt || undefined,
        optimizedPrompt: row.optimized_prompt || undefined,
        promptUsed: row.prompt_used || undefined,
        attachments: Array.isArray(row.attachments) ? row.attachments : undefined,
        toolCalls: Array.isArray(row.tool_calls) ? row.tool_calls : undefined,
        autonomousSteps: Array.isArray(row.autonomous_steps) ? row.autonomous_steps : undefined,
        generatedImage: markerPrompt
          ? { prompt: markerPrompt, storedLocally: true }
          : undefined,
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
            isPublic: Boolean(row.is_public),
            shareId: row.share_id ? String(row.share_id) : null,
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

    // Combine user personas + shared read-only global_personas (e.g. Machiavelli)
    const userPersonas: PersonaProfile[] = (personaRes.data || [])
      .filter((row) => String(row.id) !== MACHIAVELLI_PERSONA_ID)
      .map((row) => ({
        id: String(row.id),
        name: String(row.name),
        description: String(row.description || ''),
        systemPrompt: String(row.system_prompt || ''),
        temperature: Number(row.temperature ?? 0.7),
        isBuiltin: Boolean(row.is_builtin),
      }));

    const globalPersonas: PersonaProfile[] =
      !globalPersonaRes.error && Array.isArray(globalPersonaRes.data)
        ? globalPersonaRes.data.map((row) => ({
            id: String(row.id),
            name: String(row.name),
            description: String(row.description || ''),
            systemPrompt: String(row.system_prompt || ''),
            temperature: Number(row.temperature ?? 0.7),
            isBuiltin: true,
          }))
        : [];

    const combinedPersonas = [...userPersonas, ...globalPersonas];
    const personas = combinedPersonas.length > 0 ? combinedPersonas : undefined;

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
    const onboardingCompleted = Boolean(sRow?.onboarding_completed);

    const uRow = !usageRes.error ? usageRes.data : null;
    const usageStats: UsageStats | undefined = uRow
      ? {
          totalMessages: Number(uRow.total_messages || 0),
          totalTokens: Number(uRow.total_tokens || 0),
          speedSamplesCount: Number(uRow.speed_samples_count || 0),
          speedTpsSum: Number(uRow.speed_tps_sum || 0),
          modelCounts:
            uRow.model_counts && typeof uRow.model_counts === 'object' ? uRow.model_counts : {},
          personaCounts:
            uRow.persona_counts && typeof uRow.persona_counts === 'object'
              ? uRow.persona_counts
              : {},
          updatedAt: uRow.updated_at ? Date.parse(String(uRow.updated_at)) || Date.now() : Date.now(),
        }
      : { ...EMPTY_USAGE_STATS };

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
        onboardingCompleted,
        usageStats,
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
  userId: string,
  endpoints: CustomEndpoint[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || endpoints.length === 0) return;
  const rows = endpoints.map((ep) => ({
    id: ep.id,
    user_id: userId,
    name: ep.name,
    provider_id: ep.providerId,
    url: ep.url,
    api_mode: ep.apiMode,
    default_model: ep.defaultModel,
    discovered_models: ep.discoveredModels,
    context_length:
      ep.apiMode === 'image-generation'
        ? ep.defaultImageSize || '1024x1024'
        : ep.contextLength,
    api_key: ep.apiKey,
    use_for_new_chats: ep.useForNewChats,
    is_fallback: Boolean(ep.isFallback),
    discover_models: ep.discoverModels,
    status: ep.status,
    last_error: ep.lastError ?? null,
    last_tested_at: ep.lastTestedAt ?? null,
    updated_at: new Date().toISOString(),
  }));
  await client.from('endpoints').upsert(rows, { onConflict: 'user_id,id' });
}

export async function deleteEndpointFromSupabase(
  config: SupabaseConfig,
  userId: string,
  endpointId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('endpoints').delete().eq('user_id', userId).eq('id', endpointId);
}

export async function pushFoldersToSupabase(
  config: SupabaseConfig,
  userId: string,
  folders: ChatFolder[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || folders.length === 0) return;
  const rows = folders.map((f) => ({
    id: f.id,
    user_id: userId,
    name: f.name,
    created_at: f.createdAt,
    updated_at: new Date().toISOString(),
  }));
  await client.from('folders').upsert(rows, { onConflict: 'user_id,id' });
}

export async function deleteFolderFromSupabase(
  config: SupabaseConfig,
  userId: string,
  folderId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('folders').delete().eq('user_id', userId).eq('id', folderId);
}

export async function pushChatToSupabase(
  config: SupabaseConfig,
  userId: string,
  chat: ChatSession
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;

  await client.from('chats').upsert(
    {
      id: chat.id,
      user_id: userId,
      title: chat.title,
      endpoint_id: chat.endpointId,
      model_id: chat.modelId,
      folder_id: chat.folderId ?? null,
      pinned: Boolean(chat.pinned),
      persona_id: chat.personaId ?? null,
      compacted_summary: chat.compactedSummary ?? null,
      is_public: Boolean(chat.isPublic),
      share_id: chat.shareId ?? null,
      created_at: chat.createdAt,
      updated_at: chat.updatedAt,
    },
    { onConflict: 'id' }
  );

  if (chat.messages.length > 0) {
    const msgRows = chat.messages.map((m) => {
      // Never write raw base64 PNG strings into Supabase free-tier database rows
      const isRawImageData = m.content.trim().startsWith('data:image/');
      const safeContent =
        m.generatedImage && !m.error
          ? formatGeneratedImageMarker(m.generatedImage.prompt || m.promptUsed || 'Generated image')
          : isRawImageData
            ? formatGeneratedImageMarker(m.promptUsed || 'Generated image')
            : m.content;

      return {
        id: m.id,
        user_id: userId,
        chat_id: chat.id,
        role: m.role,
        content: safeContent,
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
      };
    });
    await client.from('messages').upsert(msgRows, { onConflict: 'id' });
  }
}

export async function deleteChatFromSupabase(
  config: SupabaseConfig,
  userId: string,
  chatId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('chats').delete().eq('user_id', userId).eq('id', chatId);
}

export async function updateChatSharingInSupabase(
  config: SupabaseConfig,
  userId: string,
  chat: ChatSession,
  isPublic: boolean,
  shareId: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Sign in to share chats.' };
  try {
    // Ensure chat & messages exist in DB before exposing public link
    await pushChatToSupabase(config, userId, {
      ...chat,
      isPublic,
      shareId,
    });
    const { error } = await client
      .from('chats')
      .update({
        is_public: isPublic,
        share_id: shareId,
        updated_at: Date.now(),
      })
      .eq('id', chat.id)
      .eq('user_id', userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to update chat sharing.',
    };
  }
}

export async function fetchPublicSharedChat(
  config: SupabaseConfig,
  shareId: string
): Promise<{ ok: true; chat: PublicSharedChat } | { ok: false; error: string }> {
  if (!isValidUuid(shareId)) {
    return { ok: false, error: 'Invalid share link.' };
  }
  const client = getSupabaseClient(config);
  if (!client) {
    return { ok: false, error: 'Shared chat service is not configured.' };
  }
  try {
    const { data: chatRow, error: chatErr } = await client
      .from('chats')
      .select('id, title, model_id, share_id, is_public, created_at, updated_at')
      .eq('share_id', shareId)
      .eq('is_public', true)
      .maybeSingle();

    if (chatErr) return { ok: false, error: chatErr.message };
    if (!chatRow) {
      return { ok: false, error: 'This shared chat link does not exist or sharing was revoked.' };
    }

    const { data: msgRows, error: msgErr } = await client
      .from('messages')
      .select(
        'id, chat_id, role, content, reasoning, original_prompt, optimized_prompt, endpoint_name, model_id, created_at'
      )
      .eq('chat_id', chatRow.id)
      .order('created_at', { ascending: true })
      .limit(200);

    if (msgErr) return { ok: false, error: msgErr.message };

    const messages: ChatMessage[] = (msgRows || []).map((row) => ({
      id: String(row.id),
      role: row.role === 'user' ? 'user' : 'assistant',
      content: String(row.content || ''),
      reasoning: row.reasoning || undefined,
      originalPrompt: row.original_prompt || undefined,
      optimizedPrompt: row.optimized_prompt || undefined,
      endpointName: row.endpoint_name || undefined,
      modelId: row.model_id || undefined,
      createdAt: Number(row.created_at || Date.now()),
    }));

    return {
      ok: true,
      chat: {
        id: String(chatRow.id),
        title: String(chatRow.title || 'Shared Chat'),
        modelId: String(chatRow.model_id || ''),
        shareId: String(chatRow.share_id),
        createdAt: Number(chatRow.created_at || Date.now()),
        updatedAt: Number(chatRow.updated_at || Date.now()),
        messages,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to load shared chat.',
    };
  }
}

export async function pushMemoriesToSupabase(
  config: SupabaseConfig,
  userId: string,
  memories: MemoryItem[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || memories.length === 0) return;
  const rows = memories.map((m) => ({
    id: m.id,
    user_id: userId,
    content: m.content,
    category: m.category,
    enabled: m.enabled,
    created_at: m.createdAt,
    updated_at: m.updatedAt,
  }));
  await client.from('memories').upsert(rows, { onConflict: 'user_id,id' });
}

export async function deleteMemoryFromSupabase(
  config: SupabaseConfig,
  userId: string,
  memoryId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('memories').delete().eq('user_id', userId).eq('id', memoryId);
}

export async function pushPersonasToSupabase(
  config: SupabaseConfig,
  userId: string,
  personas: PersonaProfile[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  // Never write global Machiavelli into a user's personal personas table
  const userOwned = personas.filter((p) => p.id !== MACHIAVELLI_PERSONA_ID);
  if (userOwned.length === 0) return;
  const rows = userOwned.map((p) => ({
    id: p.id,
    user_id: userId,
    name: p.name,
    description: p.description,
    system_prompt: p.systemPrompt,
    temperature: p.temperature,
    is_builtin: Boolean(p.isBuiltin),
    updated_at: new Date().toISOString(),
  }));
  await client.from('personas').upsert(rows, { onConflict: 'user_id,id' });
}

export async function deletePersonaFromSupabase(
  config: SupabaseConfig,
  userId: string,
  personaId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || personaId === MACHIAVELLI_PERSONA_ID) return;
  await client.from('personas').delete().eq('user_id', userId).eq('id', personaId);
}

/**
 * Loads a shared built-in persona's system_prompt dynamically from `global_personas`
 * (read-only for all authenticated users via RLS). Never logs or persists the prompt.
 */
export async function fetchPersonaPromptFromSupabase(
  config: SupabaseConfig,
  personaId: string
): Promise<{ ok: true; systemPrompt: string; found: boolean } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const { data: globalRow, error: globalErr } = await client
      .from('global_personas')
      .select('id, system_prompt')
      .eq('id', personaId)
      .maybeSingle();

    if (!globalErr && globalRow) {
      return {
        ok: true,
        systemPrompt: typeof globalRow.system_prompt === 'string' ? globalRow.system_prompt : '',
        found: true,
      };
    }

    // Fallback to personal personas table only if global_personas is unavailable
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
  userId: string,
  commands: SlashCommand[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || commands.length === 0) return;
  const rows = commands.map((c) => ({
    id: c.id,
    user_id: userId,
    trigger: c.trigger,
    label: c.label,
    description: c.description,
    template: c.template,
    is_builtin: Boolean(c.isBuiltin),
    updated_at: new Date().toISOString(),
  }));
  await client.from('slash_commands').upsert(rows, { onConflict: 'user_id,id' });
}

export async function deleteSlashCommandFromSupabase(
  config: SupabaseConfig,
  userId: string,
  commandId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('slash_commands').delete().eq('user_id', userId).eq('id', commandId);
}

export async function pushUserSettingsToSupabase(
  config: SupabaseConfig,
  userId: string,
  settings: {
    agentSettings: AgentModeSettings;
    appearance: AppearanceSettings;
    toolSettings: ToolSettings;
    securitySettings: SecuritySettings;
    onboardingCompleted: boolean;
  }
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('user_settings').upsert(
    {
      id: userId,
      user_id: userId,
      agent_settings: settings.agentSettings,
      appearance: settings.appearance,
      tool_settings: settings.toolSettings,
      security_settings: settings.securitySettings,
      onboarding_completed: Boolean(settings.onboardingCompleted),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
}

export async function pushUsageStatsToSupabase(
  config: SupabaseConfig,
  userId: string,
  stats: UsageStats
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('usage_stats').upsert(
    {
      user_id: userId,
      total_messages: stats.totalMessages,
      total_tokens: stats.totalTokens,
      speed_samples_count: stats.speedSamplesCount,
      speed_tps_sum: stats.speedTpsSum,
      model_counts: stats.modelCounts,
      persona_counts: stats.personaCounts,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
}

// ============================================================
// Persona Marketplace (Free-Tier Optimized, Paginated 20/page)
// ============================================================

export async function fetchMarketplacePersonas(
  config: SupabaseConfig,
  params: {
    page: number;
    pageSize?: number;
    category: MarketplaceCategory;
    search: string;
    userId?: string | null;
  }
): Promise<
  | { ok: true; items: MarketplacePersona[]; totalCount: number; userPublishedCount: number }
  | { ok: false; error: string }
> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  const pageSize = params.pageSize ?? MARKETPLACE_LIMITS.PAGE_SIZE;
  const from = Math.max(0, (params.page - 1) * pageSize);
  const to = from + pageSize - 1;

  try {
    let query = client
      .from('marketplace_personas')
      .select(
        'id, user_id, name, short_description, category, system_prompt, author_name, imports_count, created_at',
        { count: 'exact' }
      )
      .order('imports_count', { ascending: false })
      .order('created_at', { ascending: false });

    if (params.category && params.category !== 'All') {
      query = query.eq('category', params.category);
    }
    const q = params.search.trim().replace(/[%_,]/g, '');
    if (q) {
      query = query.or(`name.ilike.%${q}%,short_description.ilike.%${q}%`);
    }

    const [listRes, ownCountRes] = await Promise.all([
      query.range(from, to),
      params.userId
        ? client
            .from('marketplace_personas')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', params.userId)
        : Promise.resolve({ count: 0, error: null }),
    ]);

    if (listRes.error) return { ok: false, error: listRes.error.message };

    const items: MarketplacePersona[] = (listRes.data || []).map((row) => ({
      id: String(row.id),
      userId: row.user_id ? String(row.user_id) : null,
      name: String(row.name),
      shortDescription: String(row.short_description || ''),
      category: (row.category || 'General') as MarketplacePersona['category'],
      systemPrompt: String(row.system_prompt || ''),
      authorName: String(row.author_name || 'Community'),
      importsCount: Number(row.imports_count || 0),
      createdAt: String(row.created_at || new Date().toISOString()),
    }));

    return {
      ok: true,
      items,
      totalCount: listRes.count ?? items.length,
      userPublishedCount: ownCountRes.count ?? 0,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to load marketplace personas.',
    };
  }
}

export async function publishMarketplacePersona(
  config: SupabaseConfig,
  userId: string,
  payload: {
    name: string;
    shortDescription: string;
    category: MarketplacePersona['category'];
    systemPrompt: string;
    authorName: string;
    currentUserPublishedCount: number;
  }
): Promise<{ ok: true; item: MarketplacePersona } | { ok: false; error: string }> {
  const check = validateMarketplacePersonaInput(payload);
  if (!check.ok) return check;

  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Sign in to publish personas.' };

  try {
    const { data, error } = await client
      .from('marketplace_personas')
      .insert({
        user_id: userId,
        name: payload.name.trim(),
        short_description: payload.shortDescription.trim(),
        category: payload.category,
        system_prompt: payload.systemPrompt.trim(),
        author_name: (payload.authorName.trim() || 'Anonymous').slice(0, 40),
      })
      .select(
        'id, user_id, name, short_description, category, system_prompt, author_name, imports_count, created_at'
      )
      .single();

    if (error) return { ok: false, error: error.message };
    return {
      ok: true,
      item: {
        id: String(data.id),
        userId: data.user_id ? String(data.user_id) : userId,
        name: String(data.name),
        shortDescription: String(data.short_description),
        category: (data.category || 'General') as MarketplacePersona['category'],
        systemPrompt: String(data.system_prompt),
        authorName: String(data.author_name || 'Community'),
        importsCount: Number(data.imports_count || 0),
        createdAt: String(data.created_at || new Date().toISOString()),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to publish persona.',
    };
  }
}

export async function deleteMarketplacePersona(
  config: SupabaseConfig,
  userId: string,
  personaId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Sign in required.' };
  try {
    const { error } = await client
      .from('marketplace_personas')
      .delete()
      .eq('id', personaId)
      .eq('user_id', userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete persona.',
    };
  }
}

export async function incrementMarketplacePersonaImports(
  config: SupabaseConfig,
  personaId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !isValidUuid(personaId)) return;
  try {
    await client.rpc('increment_marketplace_imports', { target_persona_id: personaId });
  } catch {
    // Non-critical counter update
  }
}

// ============================================================
// Feedback & Bug Reports
// ============================================================

export async function submitFeedbackToSupabase(
  config: SupabaseConfig,
  userId: string,
  category: FeedbackCategory,
  message: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const check = validateFeedbackInput({ category, message });
  if (!check.ok) return check;

  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Sign in to submit feedback.' };

  try {
    const { error } = await client.from('feedback').insert({
      user_id: userId,
      category,
      message: message.trim(),
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to submit feedback.',
    };
  }
}
