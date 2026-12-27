import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDown, Loader2 } from 'lucide-react';
import type {
  AgentModeSettings,
  AgentModeType,
  AppearanceSettings,
  ArtifactPreview,
  AuthUserProfile,
  AutonomousStep,
  BackupPayload,
  ChatFolder,
  ChatMessage,
  ChatSession,
  CustomEndpoint,
  FileAttachment,
  LicenseReceiptRecord,
  LicenseState,
  MemoryItem,
  PaymentMode,
  PendingAgentPreview,
  PersonaProfile,
  SearchSourceItem,
  SecuritySettings,
  SettingsTab,
  SlashCommand,
  ToastItem,
  ToolCallRecord,
  ToolSettings,
  UsageStats,
} from './types';
import {
  BUILTIN_FOLDERS,
  BUILTIN_PERSONAS,
  BUILTIN_SLASH_COMMANDS,
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APPEARANCE,
  DEFAULT_LICENSE_STATE,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_THINKING_MODE,
  DEFAULT_TOOL_SETTINGS,
  MACHIAVELLI_PERSONA_ID,
  THINKING_MODE_CONFIGS,
  clearLocalUserData,
  createDefaultEndpoints,
  createPrimaryQwenEndpoint,
  cycleThinkingMode,
  dedupeEndpoints,
  ensureDefaultEndpoints,
  isBuiltinPresetEndpoint,
  isPrimaryQwenEndpoint,
  isValidThinkingMode,
  loadActiveChatId,
  loadActivePersonaId,
  loadAgentSettings,
  loadAppearance,
  loadChats,
  loadEndpoints,
  loadFolders,
  loadLastAuthUserId,
  loadLicenseState,
  loadMemories,
  loadOnboardingCompleted,
  loadPersonas,
  loadSecuritySettings,
  loadSlashCommands,
  loadSupabaseConfig,
  loadToolSettings,
  loadUsageStats,
  mergeWithBuiltinPersonas,
  migrateChats,
  migrateEndpoints,
  normalizeAgentSettings,
  purgeLegacyGlobalStorageKeys,
  repairPrimaryEndpoint,
  resolveChatSampling,
  saveActiveChatId,
  saveActivePersonaId,
  saveAgentSettings,
  saveAppearance,
  saveChats,
  saveEndpoints,
  saveFolders,
  saveLastAuthUserId,
  saveLicenseState,
  saveMemories,
  saveOnboardingCompleted,
  savePersonas,
  saveSecuritySettings,
  saveSlashCommands,
  saveToolSettings,
  saveUsageStats,
  setActiveStorageUserId,
  setStorageSupabaseMode,
} from './utils/storage';
import {
  EMPTY_USAGE_STATS,
  extractShareIdFromPath,
  generateUuidV4,
  recordUsageSample,
} from './utils/multiUserUtils';
import { generateChatTitle } from './utils/streamParser';
import { estimateChatTokens, estimateTokens, parseContextWindow } from './utils/tokenUtils';
import {
  applyMemoryLearningOperations,
  normalizeMemoryCategory,
  reconcileConsolidatedMemories,
  shouldAutoConsolidateMemories,
} from './utils/memoryUtils';
import {
  buildSystemContextPrompt,
  compactConversationHistory,
  consolidateMemoriesWithModel,
  executeAutonomousStep,
  extractAndRefineMemories,
  generateImageCompletion,
  optimizePrompt,
  planAutonomousSteps,
  runAgentPromptRedesign,
  streamChatCompletion,
} from './services/apiClient';
import {
  buildOpenAiToolsSchema,
  callWebSearchEndpoint,
} from './services/toolsEngine';
import {
  detectWebSearchIntent,
  formatSearchContextForPrompt,
  mergeUniqueSources,
  shouldRunLiveSearch,
} from './utils/liveSearchUtils';
import {
  clearImageMemoryCache,
  clearUserGeneratedImages,
  deleteGeneratedImage,
  formatGeneratedImageMarker,
  saveGeneratedImage,
  setActiveImageStoreUserId,
  setImageStoreSupabaseMode,
} from './utils/imageStore';
import {
  deleteChatFromSupabase,
  deleteEndpointFromSupabase,
  deleteFolderFromSupabase,
  deleteMemoriesFromSupabase,
  deleteMemoryFromSupabase,
  deletePersonaFromSupabase,
  deleteSlashCommandFromSupabase,
  fetchPersonaPromptFromSupabase,
  isSupabaseConfigured,
  pullAllFromSupabase,
  pushChatToSupabase,
  pushEndpointsToSupabase,
  pushFoldersToSupabase,
  pushLicenseToSupabase,
  pushMemoriesToSupabase,
  pushPersonasToSupabase,
  pushSlashCommandsToSupabase,
  pushUsageStatsToSupabase,
  pushUserSettingsToSupabase,
  resolveInitialAuthSession,
  signOutFromSupabase,
  subscribeToAuthChanges,
  updateChatSharingInSupabase,
} from './services/supabaseClient';
import { Sidebar } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { EmptyState } from './components/EmptyState';
import { MessageItem } from './components/MessageItem';
import { Composer } from './components/Composer';
import { SettingsModal } from './components/SettingsModal';
import { QuickUrlPopover } from './components/QuickUrlPopover';
import { ToastContainer } from './components/ToastContainer';
import { CanvasPreviewPanel } from './components/CanvasPreviewPanel';
import { PinLockScreen } from './components/PinLockScreen';
import { AuthScreen } from './components/AuthScreen';
import { OnboardingWizardModal } from './components/OnboardingWizardModal';
import { SharedChatView } from './components/SharedChatView';
import { PricingModal } from './components/PricingModal';
import { IndianCheckoutModal } from './components/IndianCheckoutModal';
import { KaggleByoeWizardModal } from './components/KaggleByoeWizardModal';
import { SparkleIcon } from './components/SparkleIcon';

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  // Read Supabase credentials exclusively from build-time env vars (never localStorage or UI)
  const supabaseConfig = useMemo(() => loadSupabaseConfig(), []);
  const supabaseEnabled = isSupabaseConfigured(supabaseConfig);

  // Enforce strict namespace mode before reading any local storage or IndexedDB records
  useMemo(() => {
    setStorageSupabaseMode(supabaseEnabled);
    setImageStoreSupabaseMode(supabaseEnabled);
    if (supabaseEnabled) {
      purgeLegacyGlobalStorageKeys();
    }
  }, [supabaseEnabled]);

  // Persistent State: in Supabase mode, start strictly empty until getSession() confirms a user
  const [endpoints, setEndpoints] = useState<CustomEndpoint[]>(() =>
    supabaseEnabled ? createDefaultEndpoints() : loadEndpoints()
  );
  const [folders, setFolders] = useState<ChatFolder[]>(() =>
    supabaseEnabled ? BUILTIN_FOLDERS : loadFolders()
  );
  const [chats, setChats] = useState<ChatSession[]>(() =>
    supabaseEnabled ? [] : loadChats()
  );
  const [activeChatId, setActiveChatId] = useState<string | null>(() => {
    if (supabaseEnabled) return null;
    const savedId = loadActiveChatId();
    const loadedChats = loadChats();
    if (savedId && loadedChats.some((c) => c.id === savedId)) return savedId;
    return null;
  });
  const [memories, setMemories] = useState<MemoryItem[]>(() =>
    supabaseEnabled ? [] : loadMemories()
  );
  const [personas, setPersonas] = useState<PersonaProfile[]>(() =>
    supabaseEnabled ? BUILTIN_PERSONAS : loadPersonas()
  );
  const [activePersonaId, setActivePersonaId] = useState<string>(() =>
    supabaseEnabled ? 'persona-default' : loadActivePersonaId()
  );
  const [slashCommands, setSlashCommands] = useState<SlashCommand[]>(() =>
    supabaseEnabled ? BUILTIN_SLASH_COMMANDS : loadSlashCommands()
  );
  const [agentSettings, setAgentSettings] = useState<AgentModeSettings>(() =>
    supabaseEnabled ? DEFAULT_AGENT_SETTINGS : loadAgentSettings()
  );
  const [appearance, setAppearance] = useState<AppearanceSettings>(() =>
    supabaseEnabled ? DEFAULT_APPEARANCE : loadAppearance()
  );
  const [toolSettings, setToolSettings] = useState<ToolSettings>(() =>
    supabaseEnabled ? DEFAULT_TOOL_SETTINGS : loadToolSettings()
  );
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings>(() =>
    supabaseEnabled ? DEFAULT_SECURITY_SETTINGS : loadSecuritySettings()
  );
  const [usageStats, setUsageStats] = useState<UsageStats>(() =>
    supabaseEnabled ? { ...EMPTY_USAGE_STATS } : loadUsageStats()
  );
  const [license, setLicense] = useState<LicenseState>(() =>
    supabaseEnabled ? { ...DEFAULT_LICENSE_STATE } : loadLicenseState()
  );
  const [onboardingCompleted, setOnboardingCompleted] = useState<boolean>(() =>
    supabaseEnabled ? false : loadOnboardingCompleted()
  );
  const [onboardingOpen, setOnboardingOpen] = useState(false);

  // Lightweight client route tracking for public /share/:shareId links
  const [currentPath, setCurrentPath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const sharedChatId = useMemo(() => extractShareIdFromPath(currentPath), [currentPath]);

  // Supabase Auth session state
  const [authUser, setAuthUser] = useState<AuthUserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(() => supabaseEnabled && !sharedChatId);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const [initialAuthError, setInitialAuthError] = useState<string | null>(null);
  const [initialAuthNotice, setInitialAuthNotice] = useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  // Selected Endpoint & Model for new chats / current session
  const defaultEp = useMemo(
    () => endpoints.find((e) => e.useForNewChats) ?? endpoints[0],
    [endpoints]
  );
  const [selectedEndpointId, setSelectedEndpointId] = useState<string>(
    () => defaultEp?.id ?? ''
  );
  const [selectedModelId, setSelectedModelId] = useState<string>(
    () => defaultEp?.defaultModel ?? ''
  );
  const [pendingFolderId, setPendingFolderId] = useState<string | null>(null);

  // Ephemeral UI State
  const [isLocked, setIsLocked] = useState<boolean>(() => {
    if (supabaseEnabled) return false;
    const sec = loadSecuritySettings();
    return Boolean(sec.pinEnabled && sec.pinHash && sec.pinSalt);
  });
  const [inputValue, setInputValue] = useState('');
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('endpoints');
  const [settingsOpenMobileMenu, setSettingsOpenMobileMenu] = useState(true);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [kaggleWizardOpen, setKaggleWizardOpen] = useState(false);
  const [quickUrlOpen, setQuickUrlOpen] = useState(false);
  const [activeArtifact, setActiveArtifact] = useState<ArtifactPreview | null>(null);
  const [streamingByChat, setStreamingByChat] = useState<Record<string, string>>({});
  const [redesigningByChat, setRedesigningByChat] = useState<Record<string, boolean>>({});
  const [isCompacting, setIsCompacting] = useState(false);
  const [isConsolidatingMemories, setIsConsolidatingMemories] = useState(false);
  const [lastSuccessAt, setLastSuccessAt] = useState<number | null>(null);
  const [pendingPreview, setPendingPreview] = useState<PendingAgentPreview | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);

  const activeRunsRef = useRef<Map<string, { controller: AbortController; messageId?: string }>>(
    new Map()
  );
  const activeChatIdRef = useRef<string | null>(activeChatId);
  activeChatIdRef.current = activeChatId;
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const touchStartYRef = useRef<number | null>(null);
  const programmaticScrollRef = useRef(false);
  const hydratedUserIdRef = useRef<string | null>(null);
  const machiavelliLoadedRef = useRef(false);
  const licenseRef = useRef<LicenseState>(license);
  licenseRef.current = license;
  const memoriesRef = useRef<MemoryItem[]>(memories);
  memoriesRef.current = memories;
  const consolidatingRef = useRef(false);
  const lastConsolidatedAtRef = useRef(0);

  const activeRunKey = activeChatId ?? '__new__';
  const streamingMessageId = activeChatId ? (streamingByChat[activeChatId] ?? null) : null;
  const isRedesigning = Boolean(redesigningByChat[activeRunKey]);
  const streamingChatIds = useMemo(() => Object.keys(streamingByChat), [streamingByChat]);

  useEffect(() => {
    const handlePopState = () => setCurrentPath(window.location.pathname);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const activeUserId = supabaseEnabled ? authUser?.id ?? null : null;
  const authUserIdRef = useRef<string | null>(authUser?.id ?? null);
  authUserIdRef.current = authUser?.id ?? null;

  // Persist strictly to user-namespaced localStorage ONLY when local mode OR after the signed-in user hydrates
  const canPersistLocally =
    !sharedChatId && (!supabaseEnabled || Boolean(authUser?.id && hydratedUserId === authUser.id));
  useEffect(() => {
    if (canPersistLocally) saveEndpoints(endpoints, activeUserId);
  }, [canPersistLocally, endpoints, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveFolders(folders, activeUserId);
  }, [canPersistLocally, folders, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveChats(chats, activeUserId);
  }, [canPersistLocally, chats, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveActiveChatId(activeChatId, activeUserId);
  }, [canPersistLocally, activeChatId, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveMemories(memories, activeUserId);
  }, [canPersistLocally, memories, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) savePersonas(personas, activeUserId);
  }, [canPersistLocally, personas, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveActivePersonaId(activePersonaId, activeUserId);
  }, [canPersistLocally, activePersonaId, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveSlashCommands(slashCommands, activeUserId);
  }, [canPersistLocally, slashCommands, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveAgentSettings(agentSettings, activeUserId);
  }, [canPersistLocally, agentSettings, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveAppearance(appearance, activeUserId);
  }, [canPersistLocally, appearance, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveToolSettings(toolSettings, activeUserId);
  }, [canPersistLocally, toolSettings, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveSecuritySettings(securitySettings, activeUserId);
  }, [canPersistLocally, securitySettings, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveUsageStats(usageStats, activeUserId);
  }, [canPersistLocally, usageStats, activeUserId]);
  useEffect(() => {
    if (canPersistLocally) saveLicenseState(license, activeUserId);
  }, [canPersistLocally, license, activeUserId]);

  useEffect(() => {
    if (canPersistLocally) saveOnboardingCompleted(onboardingCompleted, activeUserId);
  }, [canPersistLocally, onboardingCompleted, activeUserId]);

  const resetInMemoryUserState = useCallback(() => {
    hydratedUserIdRef.current = null;
    machiavelliLoadedRef.current = false;
    setHydratedUserId(null);
    setActiveStorageUserId(null);
    setActiveImageStoreUserId(null);
    clearImageMemoryCache();

    const freshDefaults = createDefaultEndpoints();
    setEndpoints(freshDefaults);
    setSelectedEndpointId(freshDefaults[0]?.id ?? '');
    setSelectedModelId(freshDefaults[0]?.defaultModel ?? '');
    setFolders(BUILTIN_FOLDERS);
    setChats([]);
    setActiveChatId(null);
    setMemories([]);
    setPersonas(BUILTIN_PERSONAS);
    setActivePersonaId('persona-default');
    setSlashCommands(BUILTIN_SLASH_COMMANDS);
    setAgentSettings(DEFAULT_AGENT_SETTINGS);
    setAppearance(DEFAULT_APPEARANCE);
    setToolSettings(DEFAULT_TOOL_SETTINGS);
    setSecuritySettings(DEFAULT_SECURITY_SETTINGS);
    setUsageStats({ ...EMPTY_USAGE_STATS });
    const resetLic = { ...DEFAULT_LICENSE_STATE };
    licenseRef.current = resetLic;
    setLicense(resetLic);
    setOnboardingCompleted(false);
    setIsLocked(false);
    setPendingFolderId(null);
    setPendingPreview(null);
    setActiveArtifact(null);
    setInputValue('');
    setLastSuccessAt(null);
    setStreamingByChat({});
    setRedesigningByChat({});
    setIsCompacting(false);
    setIsConsolidatingMemories(false);
  }, []);

  // Apply Dark / Light theme class and universal font scale to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (appearance.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const clampedScale = Math.min(130, Math.max(85, Math.round(Number(appearance.fontScale) || 100)));
    root.style.fontSize = `${clampedScale}%`;
  }, [appearance.theme, appearance.fontScale]);

  const addToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = createId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Initialize Supabase Auth session + handle URL callbacks / PKCE / password recovery + subscribe to changes
  useEffect(() => {
    if (!supabaseEnabled || sharedChatId) {
      setAuthLoading(false);
      return;
    }
    let mounted = true;
    setAuthLoading(true);
    void (async () => {
      const resolved = await resolveInitialAuthSession(supabaseConfig);
      if (!mounted) return;
      if (resolved.authError) setInitialAuthError(resolved.authError);
      if (resolved.authNotice) setInitialAuthNotice(resolved.authNotice);
      if (resolved.isPasswordRecovery) setIsPasswordRecovery(true);
      if (resolved.user?.id) {
        setActiveStorageUserId(resolved.user.id);
        setActiveImageStoreUserId(resolved.user.id);
      } else {
        setActiveStorageUserId(null);
        setActiveImageStoreUserId(null);
        clearImageMemoryCache();
      }
      setAuthUser(resolved.user);
      setAuthLoading(false);
    })();
    const unsubscribe = subscribeToAuthChanges(supabaseConfig, (user, event) => {
      if (!mounted) return;
      const prevId = authUserIdRef.current;
      const nextId = user?.id ?? null;

      // Never wipe state, clear storage, or re-hydrate defaults on periodic token refreshes
      if (event === 'TOKEN_REFRESHED') {
        if (nextId && prevId && nextId !== prevId) {
          clearLocalUserData(prevId);
          void clearUserGeneratedImages(prevId);
          resetInMemoryUserState();
          setActiveStorageUserId(nextId);
          setActiveImageStoreUserId(nextId);
          setAuthUser(user);
        }
        setAuthLoading(false);
        return;
      }

      const switchedAccount = Boolean(prevId && nextId && prevId !== nextId);

      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT' || switchedAccount) {
        if (prevId) {
          clearLocalUserData(prevId);
          void clearUserGeneratedImages(prevId);
        } else {
          purgeLegacyGlobalStorageKeys();
        }
        resetInMemoryUserState();
        if (event === 'SIGNED_OUT') {
          setIsPasswordRecovery(false);
        }
      }

      if (nextId) {
        setActiveStorageUserId(nextId);
        setActiveImageStoreUserId(nextId);
      }

      setAuthUser((prev) => {
        if (!user && event !== 'SIGNED_OUT') return prev;
        return prev?.id === user?.id && prev?.email === user?.email ? prev : user;
      });
      setAuthLoading(false);
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [supabaseEnabled, supabaseConfig, sharedChatId, resetInMemoryUserState]);

  // Strict per-user pull from Supabase whenever an authenticated user signs in
  useEffect(() => {
    if (!supabaseEnabled || !authUser?.id || sharedChatId || isPasswordRecovery) return;
    if (hydratedUserIdRef.current === authUser.id) return;

    let cancelled = false;
    machiavelliLoadedRef.current = false;

    // Prevent stale localStorage, IndexedDB images, or PIN lock from a previous account leaking into a new account
    const prevUserId = loadLastAuthUserId();
    const isDifferentUser = Boolean(prevUserId && prevUserId !== authUser.id);
    if (isDifferentUser) {
      clearLocalUserData(prevUserId);
      void clearUserGeneratedImages(prevUserId);
      resetInMemoryUserState();
    } else {
      purgeLegacyGlobalStorageKeys();
    }
    setActiveStorageUserId(authUser.id);
    setActiveImageStoreUserId(authUser.id);
    saveLastAuthUserId(authUser.id);

    void (async () => {
      let res = await pullAllFromSupabase(supabaseConfig, authUser.id);
      // Retry once after brief delay if JWT/session just finished settling after sign-up
      if (!res.ok && !cancelled) {
        await new Promise((r) => setTimeout(r, 1400));
        if (cancelled) return;
        res = await pullAllFromSupabase(supabaseConfig, authUser.id);
      }
      if (cancelled) return;

      const cachedLocalEndpoints = loadEndpoints(authUser.id);
      const mergePreservingSavedUrls = (
        incoming: CustomEndpoint[]
      ): { endpoints: CustomEndpoint[]; preservedAny: boolean } => {
        let preservedAny = false;
        const merged = incoming.map((ep) => {
          if (ep.url.trim()) return ep;
          const localMatch = cachedLocalEndpoints.find(
            (localEp) =>
              localEp.url.trim() &&
              (localEp.id === ep.id || localEp.providerId === ep.providerId)
          );
          if (localMatch) {
            preservedAny = true;
            return {
              ...ep,
              url: localMatch.url,
              status: localMatch.status !== 'untested' ? localMatch.status : ep.status,
              lastTestedAt: localMatch.lastTestedAt ?? ep.lastTestedAt,
            };
          }
          return ep;
        });
        return { endpoints: merged, preservedAny };
      };

      if (!res.ok) {
        // Initialize safe defaults while preserving any saved non-empty endpoint URLs
        const fallbackEndpoints = mergePreservingSavedUrls(ensureDefaultEndpoints([], {})).endpoints;
        setEndpoints(fallbackEndpoints);
        const preferredFallback =
          fallbackEndpoints.find((e) => e.useForNewChats) ?? fallbackEndpoints[0];
        setSelectedEndpointId(preferredFallback?.id ?? '');
        setSelectedModelId(preferredFallback?.defaultModel ?? '');
        setFolders(BUILTIN_FOLDERS);
        setChats([]);
        setActiveChatId(null);
        setMemories([]);
        setPersonas(mergeWithBuiltinPersonas(BUILTIN_PERSONAS, { preservePrivatePrompt: true }));
        setSlashCommands(BUILTIN_SLASH_COMMANDS);
        setAgentSettings(DEFAULT_AGENT_SETTINGS);
        setToolSettings(DEFAULT_TOOL_SETTINGS);
        setSecuritySettings(DEFAULT_SECURITY_SETTINGS);
        setIsLocked(false);
        setUsageStats({ ...EMPTY_USAGE_STATS });
        hydratedUserIdRef.current = authUser.id;
        setHydratedUserId(authUser.id);
        addToast('error', `Cloud sync warning: ${res.error}`);
        return;
      }

      const d = res.data;
      const primaryDeleted = Boolean(d.agentSettings?.primaryQwenDeleted);
      const epMigration = migrateEndpoints(d.endpoints ?? []);
      const rawEnsuredEndpoints = ensureDefaultEndpoints(epMigration.endpoints, {
        primaryQwenDeleted: primaryDeleted,
      });
      const preservedMerge = mergePreservingSavedUrls(rawEnsuredEndpoints);
      const dedupedMerge = dedupeEndpoints(preservedMerge.endpoints);
      const ensuredEndpoints = dedupedMerge.endpoints;
      setEndpoints(ensuredEndpoints);
      const obsoleteIds = Array.from(
        new Set([...epMigration.removedIds, ...epMigration.replacedIds, ...dedupedMerge.removedIds])
      );
      const didRepairOrAdd =
        epMigration.changed ||
        dedupedMerge.changed ||
        obsoleteIds.length > 0 ||
        rawEnsuredEndpoints.length !== epMigration.endpoints.length ||
        preservedMerge.preservedAny;
      if (didRepairOrAdd) {
        saveEndpoints(ensuredEndpoints, authUser.id);
      }
      if (obsoleteIds.length > 0 || didRepairOrAdd) {
        void pushEndpointsToSupabase(supabaseConfig, authUser.id, ensuredEndpoints, {
          deleteObsoleteIds: obsoleteIds,
        }).catch(() => {});
      }
      const preferred =
        ensuredEndpoints.find((e) => e.useForNewChats) ?? ensuredEndpoints[0];
      if (preferred) {
        setSelectedEndpointId(preferred.id);
        setSelectedModelId(preferred.defaultModel || preferred.discoveredModels[0] || '');
      } else {
        setSelectedEndpointId('');
        setSelectedModelId('');
      }

      if (d.folders && d.folders.length > 0) {
        const cleanedFolders = d.folders.filter(
          (f) => f.id !== 'folder-general' && f.id !== 'folder-coding'
        );
        setFolders(cleanedFolders.length > 0 ? cleanedFolders : BUILTIN_FOLDERS);
      } else {
        setFolders(BUILTIN_FOLDERS);
      }

      const chatMigration = migrateChats(d.chats ?? []);
      setChats(chatMigration.chats);
      setActiveChatId(null);
      setMemories(d.memories ?? []);
      setPersonas(
        mergeWithBuiltinPersonas(d.personas ?? BUILTIN_PERSONAS, { preservePrivatePrompt: true })
      );
      machiavelliLoadedRef.current = true;
      setSlashCommands(d.slashCommands && d.slashCommands.length > 0 ? d.slashCommands : BUILTIN_SLASH_COMMANDS);

      const resolvedAgentSettings = d.agentSettings
        ? normalizeAgentSettings(d.agentSettings)
        : DEFAULT_AGENT_SETTINGS;
      const resolvedAppearance = d.appearance ?? appearance;
      const resolvedToolSettings = d.toolSettings ?? DEFAULT_TOOL_SETTINGS;
      const resolvedSecuritySettings = d.securitySettings ?? DEFAULT_SECURITY_SETTINGS;

      setAgentSettings(resolvedAgentSettings);
      if (d.appearance) setAppearance(d.appearance);
      setToolSettings(resolvedToolSettings);
      setSecuritySettings(resolvedSecuritySettings);
      setIsLocked(
        Boolean(
          resolvedSecuritySettings.pinEnabled &&
            resolvedSecuritySettings.pinHash &&
            resolvedSecuritySettings.pinSalt
        )
      );
      setUsageStats(d.usageStats ?? { ...EMPTY_USAGE_STATS });
      setOnboardingCompleted(d.onboardingCompleted);

      // Restore Lifetime License from Supabase (cross-browser / cross-device / incognito persistence)
      const currentLicense = licenseRef.current;
      let resolvedLicense: LicenseState = currentLicense;
      const localBelongsToUser =
        !currentLicense.activeReceipt?.userEmail ||
        !authUser.email ||
        currentLicense.activeReceipt.userEmail.toLowerCase() === authUser.email.toLowerCase();

      if (d.license) {
        const cloudTs = d.license.updatedAt ?? d.license.unlockedAt ?? 0;
        const localTs = currentLicense.updatedAt ?? currentLicense.unlockedAt ?? 0;
        if (d.license.unlocked) {
          resolvedLicense = {
            ...d.license,
            backendUrl:
              d.license.backendUrl || currentLicense.backendUrl || DEFAULT_LICENSE_STATE.backendUrl,
            attempts:
              d.license.attempts.length > 0
                ? d.license.attempts
                : localBelongsToUser
                  ? currentLicense.attempts
                  : [],
          };
        } else if (currentLicense.unlocked && localBelongsToUser && localTs > cloudTs) {
          resolvedLicense = currentLicense;
          void pushLicenseToSupabase(supabaseConfig, authUser.id, currentLicense).catch(() => {});
        } else {
          resolvedLicense = {
            ...DEFAULT_LICENSE_STATE,
            ...d.license,
            backendUrl:
              currentLicense.backendUrl || d.license.backendUrl || DEFAULT_LICENSE_STATE.backendUrl,
          };
        }
      } else if (currentLicense.unlocked) {
        if (localBelongsToUser) {
          resolvedLicense = currentLicense;
          void pushLicenseToSupabase(supabaseConfig, authUser.id, currentLicense).catch(() => {});
        } else {
          resolvedLicense = { ...DEFAULT_LICENSE_STATE };
        }
      }
      licenseRef.current = resolvedLicense;
      setLicense(resolvedLicense);

      hydratedUserIdRef.current = authUser.id;
      setHydratedUserId(authUser.id);

      // Brand-new account: safely initialize default user_settings row in Supabase
      if (!d.hasRemoteSettings) {
        void pushUserSettingsToSupabase(supabaseConfig, authUser.id, {
          agentSettings: resolvedAgentSettings,
          appearance: resolvedAppearance,
          toolSettings: resolvedToolSettings,
          securitySettings: resolvedSecuritySettings,
          onboardingCompleted: d.onboardingCompleted,
          license: resolvedLicense,
        }).catch(() => {});
      }

      const skipAutoWizard =
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('autostart') === '1';
      if (!d.onboardingCompleted && !skipAutoWizard) {
        setOnboardingOpen(true);
      } else {
        setOnboardingOpen(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [supabaseEnabled, supabaseConfig, authUser?.id, sharedChatId, isPasswordRecovery, addToast]);

  // Background user settings sync to Supabase when changed (after initial hydration)
  useEffect(() => {
    if (!supabaseEnabled || !authUser?.id || hydratedUserId !== authUser.id) return;
    const timer = window.setTimeout(() => {
      void pushUserSettingsToSupabase(supabaseConfig, authUser.id, {
        agentSettings,
        appearance,
        toolSettings,
        securitySettings,
        onboardingCompleted,
        license,
      }).catch(() => {});
    }, 800);
    return () => window.clearTimeout(timer);
  }, [
    supabaseEnabled,
    supabaseConfig,
    authUser?.id,
    hydratedUserId,
    agentSettings,
    appearance,
    toolSettings,
    securitySettings,
    onboardingCompleted,
    license,
  ]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) ?? null,
    [chats, activeChatId]
  );

  const effectiveEndpointId = activeChat?.endpointId || selectedEndpointId || defaultEp?.id || '';
  const activeEndpoint = useMemo(
    () => endpoints.find((e) => e.id === effectiveEndpointId) ?? endpoints[0],
    [endpoints, effectiveEndpointId]
  );

  const activeModelId =
    activeChat?.modelId ||
    selectedModelId ||
    activeEndpoint?.defaultModel ||
    activeEndpoint?.discoveredModels[0] ||
    '';

  const currentPersonaId = activeChat?.personaId || activePersonaId;
  const activePersona = useMemo(
    () => personas.find((p) => p.id === currentPersonaId) ?? personas[0],
    [personas, currentPersonaId]
  );

  // Live Context & Token Meter calculations
  const contextWindow = useMemo(
    () => parseContextWindow(activeEndpoint?.contextLength),
    [activeEndpoint?.contextLength]
  );

  const estimatedTokens = useMemo(
    () =>
      estimateChatTokens({
        messages: activeChat?.messages ?? [],
        systemPrompt: activePersona?.systemPrompt,
        memories,
        compactedSummary: activeChat?.compactedSummary,
        draftText: inputValue,
      }),
    [activeChat, activePersona?.systemPrompt, memories, inputValue]
  );

  const syncChatAsync = useCallback(
    (chatToSync: ChatSession) => {
      if (!supabaseEnabled || !authUser?.id) return;
      void pushChatToSupabase(supabaseConfig, authUser.id, chatToSync).catch(() => {});
    },
    [supabaseEnabled, supabaseConfig, authUser?.id]
  );

  // Non-intrusive scroll tracking: pauses auto-scroll the instant the user scrolls upward
  const pauseAutoScroll = useCallback(() => {
    isNearBottomRef.current = false;
    setShowJumpToBottom(true);
  }, []);

  const handleFeedWheel = useCallback(
    (e: React.WheelEvent<HTMLElement>) => {
      if (e.deltaY < 0) {
        pauseAutoScroll();
      }
    },
    [pauseAutoScroll]
  );

  const handleFeedTouchStart = useCallback((e: React.TouchEvent<HTMLElement>) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  }, []);

  const handleFeedTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const currentY = e.touches[0]?.clientY;
      if (
        touchStartYRef.current !== null &&
        typeof currentY === 'number' &&
        currentY > touchStartYRef.current + 4
      ) {
        pauseAutoScroll();
      }
    },
    [pauseAutoScroll]
  );

  const handleFeedTouchEnd = useCallback(() => {
    touchStartYRef.current = null;
  }, []);

  const handleFeedScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const currentTop = el.scrollTop;
    const distanceFromBottom = el.scrollHeight - currentTop - el.clientHeight;
    const movedUp = currentTop < lastScrollTopRef.current - 2;
    lastScrollTopRef.current = currentTop;

    if (programmaticScrollRef.current) {
      programmaticScrollRef.current = false;
      return;
    }

    if (movedUp && distanceFromBottom > 24) {
      pauseAutoScroll();
      return;
    }

    const nearBottom = distanceFromBottom <= 80;
    isNearBottomRef.current = nearBottom;
    setShowJumpToBottom(!nearBottom);
  }, [pauseAutoScroll]);

  const scrollToBottomIfFollowing = useCallback(() => {
    if (!isNearBottomRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    programmaticScrollRef.current = true;
    el.scrollTop = el.scrollHeight;
    lastScrollTopRef.current = el.scrollTop;
  }, []);

  const handleJumpToBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    isNearBottomRef.current = true;
    setShowJumpToBottom(false);
    if (!el) return;
    programmaticScrollRef.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    lastScrollTopRef.current = el.scrollHeight;
  }, []);

  useEffect(() => {
    scrollToBottomIfFollowing();
  }, [activeChatId, activeChat?.messages.length, scrollToBottomIfFollowing]);

  const registerChatRun = useCallback(
    (runKey: string, controller: AbortController, messageId?: string) => {
      activeRunsRef.current.set(runKey, { controller, messageId });
      if (messageId) {
        setStreamingByChat((prev) =>
          prev[runKey] === messageId ? prev : { ...prev, [runKey]: messageId }
        );
      }
    },
    []
  );

  const clearChatRun = useCallback((runKey: string, controller?: AbortController) => {
    const existing = activeRunsRef.current.get(runKey);
    if (controller && existing && existing.controller !== controller) {
      return;
    }
    activeRunsRef.current.delete(runKey);
    setStreamingByChat((prev) => {
      if (!(runKey in prev)) return prev;
      const next = { ...prev };
      delete next[runKey];
      return next;
    });
    setRedesigningByChat((prev) => {
      if (!(runKey in prev)) return prev;
      const next = { ...prev };
      delete next[runKey];
      return next;
    });
  }, []);

  const setChatRedesigning = useCallback((runKey: string, active: boolean) => {
    setRedesigningByChat((prev) => {
      if (active) {
        return prev[runKey] ? prev : { ...prev, [runKey]: true };
      }
      if (!(runKey in prev)) return prev;
      const next = { ...prev };
      delete next[runKey];
      return next;
    });
  }, []);

  const handleStopStreaming = useCallback((targetRunKey?: string) => {
    const key = targetRunKey ?? activeChatIdRef.current ?? '__new__';
    const run = activeRunsRef.current.get(key);
    if (run) {
      run.controller.abort();
      activeRunsRef.current.delete(key);
    }
    setChats((prev) =>
      prev.map((chat) => {
        if (chat.id !== key) return chat;
        return {
          ...chat,
          messages: chat.messages.map((m) => {
            if (!m.phase) return m;
            if (m.phase === 'generating-image' && !m.content) {
              return {
                ...m,
                phase: undefined,
                isThinking: false,
                generatedImage: undefined,
                content: 'Image generation cancelled.',
              };
            }
            return { ...m, phase: undefined, isThinking: false };
          }),
        };
      })
    );
    setStreamingByChat((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setRedesigningByChat((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const stopAllStreaming = useCallback(() => {
    for (const { controller } of activeRunsRef.current.values()) {
      controller.abort();
    }
    activeRunsRef.current.clear();
    setChats((prev) =>
      prev.map((chat) => ({
        ...chat,
        messages: chat.messages.map((m) => {
          if (!m.phase) return m;
          if (m.phase === 'generating-image' && !m.content) {
            return {
              ...m,
              phase: undefined,
              isThinking: false,
              generatedImage: undefined,
              content: 'Image generation cancelled.',
            };
          }
          return { ...m, phase: undefined, isThinking: false };
        }),
      }))
    );
    setStreamingByChat({});
    setRedesigningByChat({});
  }, []);

  const handleNewChat = useCallback(
    (folderId?: string | null) => {
      setPendingPreview(null);
      setActiveChatId(null);
      setPendingFolderId(folderId ?? null);
      const ep = endpoints.find((e) => e.useForNewChats) ?? endpoints[0];
      if (ep) {
        setSelectedEndpointId(ep.id);
        setSelectedModelId(ep.defaultModel || ep.discoveredModels[0] || '');
      }
      isNearBottomRef.current = true;
      setShowJumpToBottom(false);
    },
    [endpoints]
  );

  const handleSelectEndpointAndModel = (endpointId: string, modelId: string) => {
    setSelectedEndpointId(endpointId);
    setSelectedModelId(modelId);
    if (activeChatId) {
      setChats((prev) =>
        prev.map((c) => {
          if (c.id !== activeChatId) return c;
          const updated = { ...c, endpointId, modelId };
          syncChatAsync(updated);
          return updated;
        })
      );
    }
  };

  const handleSaveEndpoint = (saved: CustomEndpoint) => {
    setEndpoints((prev) => {
      const exists = prev.some((ep) => ep.id === saved.id);
      let next = exists
        ? prev.map((ep) =>
            ep.id === saved.id
              ? { ...saved, url: saved.url.trim() ? saved.url : ep.url }
              : ep
          )
        : [...prev, saved];

      if (saved.useForNewChats) {
        next = next.map((ep) =>
          ep.id === saved.id ? ep : { ...ep, useForNewChats: false }
        );
      }
      if (saved.isFallback) {
        next = next.map((ep) =>
          ep.id === saved.id ? ep : { ...ep, isFallback: false }
        );
      }
      const deduped = dedupeEndpoints(next, { preferredEndpointId: saved.id });
      const cleanNext = deduped.endpoints;
      // Persist immediately to scoped localStorage and Supabase so stale pulls can't revert the URL
      if (!sharedChatId && (!supabaseEnabled || activeUserId)) {
        saveEndpoints(cleanNext, activeUserId);
      }
      if (supabaseEnabled && authUser?.id) {
        void pushEndpointsToSupabase(supabaseConfig, authUser.id, cleanNext, {
          preferredEndpointId: saved.id,
          deleteObsoleteIds: deduped.removedIds,
        }).catch((err) => {
          const msg = err instanceof Error ? err.message : 'Cloud sync failed.';
          addToast('error', `URL saved on this device, but cloud sync failed: ${msg}`);
        });
      }
      return cleanNext;
    });

    if (saved.useForNewChats || saved.id === selectedEndpointId || !selectedEndpointId) {
      setSelectedEndpointId(saved.id);
      if (saved.defaultModel) {
        setSelectedModelId(saved.defaultModel);
      }
    }
  };

  const handleDeleteEndpoint = (endpointId: string) => {
    const target = endpoints.find((ep) => ep.id === endpointId);
    const deletingPrimary = isPrimaryQwenEndpoint(target);
    const deletingPreset = isBuiltinPresetEndpoint(target);
    if (!deletingPreset && endpoints.length <= 1) return;

    setEndpoints((prev) => {
      if (!deletingPreset && prev.length <= 1) return prev;
      const next = prev.filter((ep) => ep.id !== endpointId);
      if (endpointId === selectedEndpointId) {
        if (next[0]) {
          setSelectedEndpointId(next[0].id);
          setSelectedModelId(next[0].defaultModel || '');
        } else {
          setSelectedEndpointId('');
          setSelectedModelId('');
        }
      }
      if (supabaseEnabled && authUser?.id) {
        void deleteEndpointFromSupabase(supabaseConfig, authUser.id, endpointId).catch(() => {});
      }
      return next;
    });

    if (deletingPrimary) {
      const nextAgentSettings = {
        ...agentSettings,
        primaryQwenDeleted: true,
      };
      setAgentSettings(nextAgentSettings);
      if (supabaseEnabled && authUser?.id) {
        void pushUserSettingsToSupabase(supabaseConfig, authUser.id, {
          agentSettings: nextAgentSettings,
          appearance,
          toolSettings,
          securitySettings,
          onboardingCompleted,
        }).catch(() => {});
      }
    }
    addToast(
      'info',
      deletingPreset && target
        ? `Removed default model (${target.name}).`
        : 'Endpoint removed.'
    );
  };

  const handleRestoreDefaultModels = () => {
    if (agentSettings.primaryQwenDeleted) {
      const nextAgentSettings = {
        ...agentSettings,
        primaryQwenDeleted: false,
      };
      setAgentSettings(nextAgentSettings);
      if (supabaseEnabled && authUser?.id) {
        void pushUserSettingsToSupabase(supabaseConfig, authUser.id, {
          agentSettings: nextAgentSettings,
          appearance,
          toolSettings,
          securitySettings,
          onboardingCompleted,
        }).catch(() => {});
      }
    }

    const existingPrimary = endpoints.find((ep) => isPrimaryQwenEndpoint(ep));
    const targetPrimary = existingPrimary
      ? repairPrimaryEndpoint(existingPrimary, { forceResetDiscovered: true })
      : createPrimaryQwenEndpoint(true);

    setEndpoints((prev) => {
      const hasExisting = prev.some((ep) => isPrimaryQwenEndpoint(ep));
      const next = hasExisting
        ? prev.map((ep) =>
            isPrimaryQwenEndpoint(ep)
              ? repairPrimaryEndpoint(ep, { forceResetDiscovered: true })
              : { ...ep, useForNewChats: false }
          )
        : [
            targetPrimary,
            ...prev.map((ep) => ({ ...ep, useForNewChats: false })),
          ];
      const deduped = dedupeEndpoints(next, { preferredEndpointId: targetPrimary.id });
      const cleanNext = deduped.endpoints;
      if (!sharedChatId && (!supabaseEnabled || activeUserId)) {
        saveEndpoints(cleanNext, activeUserId);
      }
      if (supabaseEnabled && authUser?.id) {
        void pushEndpointsToSupabase(supabaseConfig, authUser.id, cleanNext, {
          preferredEndpointId: targetPrimary.id,
          deleteObsoleteIds: deduped.removedIds,
        }).catch(() => {});
      }
      return cleanNext;
    });

    setSelectedEndpointId(targetPrimary.id);
    setSelectedModelId(targetPrimary.defaultModel);
    addToast(
      'success',
      existingPrimary
        ? `Reset ${targetPrimary.name} to default settings.`
        : `Restored ${targetPrimary.name}.`
    );
  };

  const markEndpointStatus = useCallback(
    (endpointId: string, status: CustomEndpoint['status'], lastError?: string) => {
      if (status === 'connected') {
        setLastSuccessAt(Date.now());
      }
      setEndpoints((prev) =>
        prev.map((ep) =>
          ep.id === endpointId
            ? { ...ep, status, lastError, lastTestedAt: Date.now() }
            : ep
        )
      );
    },
    []
  );

  // Quietly self-learn & distill all memory types after a reply, updating conflicts & compressing when needed
  const runMemoryConsolidation = useCallback(
    async (
      endpoint: CustomEndpoint,
      modelId: string,
      options?: { silent?: boolean }
    ) => {
      if (consolidatingRef.current) return;
      const snapshot = memoriesRef.current;
      const enabledCount = snapshot.filter((m) => m.enabled && m.content.trim()).length;
      if (enabledCount < 2) {
        if (!options?.silent) {
          addToast('info', 'Add at least 2 active memories before compressing.');
        }
        return;
      }

      consolidatingRef.current = true;
      setIsConsolidatingMemories(true);
      try {
        const res = await consolidateMemoriesWithModel({
          endpoint,
          modelId,
          memories: snapshot,
        });
        if (!res.ok) {
          if (!options?.silent) addToast('error', `Memory refinement failed: ${res.error}`);
          return;
        }

        const reconciled = reconcileConsolidatedMemories({
          existing: memoriesRef.current,
          refinedItems: res.items,
          createIdFn: createId,
        });

        memoriesRef.current = reconciled.nextMemories;
        setMemories(reconciled.nextMemories);
        lastConsolidatedAtRef.current = Date.now();

        if (supabaseEnabled && authUser?.id) {
          if (reconciled.upserted.length > 0) {
            void pushMemoriesToSupabase(supabaseConfig, authUser.id, reconciled.upserted).catch(
              () => {}
            );
          }
          if (reconciled.deletedIds.length > 0) {
            void deleteMemoriesFromSupabase(
              supabaseConfig,
              authUser.id,
              reconciled.deletedIds
            ).catch(() => {});
          }
        }

        if (!options?.silent) {
          addToast(
            'success',
            `Refined ${reconciled.beforeEnabledCount} → ${reconciled.afterEnabledCount} essential memories for your model.`
          );
        } else if (reconciled.deletedIds.length > 0) {
          addToast(
            'info',
            `Refined & compressed memories (${reconciled.beforeEnabledCount} → ${reconciled.afterEnabledCount}) for efficiency.`
          );
        }
      } finally {
        consolidatingRef.current = false;
        setIsConsolidatingMemories(false);
      }
    },
    [supabaseEnabled, supabaseConfig, authUser?.id, addToast]
  );

  const runAutoMemoryExtraction = useCallback(
    async (
      endpoint: CustomEndpoint,
      modelId: string,
      latestUserPrompt: string,
      assistantReply?: string
    ) => {
      if (!agentSettings.autoSaveMemories) return;
      const ops = await extractAndRefineMemories({
        endpoint,
        modelId,
        userMessage: latestUserPrompt,
        assistantMessage: assistantReply,
        existingMemories: memoriesRef.current,
      });
      if (ops.length === 0) return;

      const applied = applyMemoryLearningOperations({
        existing: memoriesRef.current,
        operations: ops,
        createIdFn: createId,
      });

      if (applied.upserted.length === 0) return;

      memoriesRef.current = applied.nextMemories;
      setMemories(applied.nextMemories);

      if (supabaseEnabled && authUser?.id) {
        void pushMemoriesToSupabase(supabaseConfig, authUser.id, applied.upserted).catch(
          () => {}
        );
      }

      const summaryParts: string[] = [];
      if (applied.addedCount > 0) {
        summaryParts.push(
          `learned ${applied.addedCount} new memor${applied.addedCount === 1 ? 'y' : 'ies'}`
        );
      }
      if (applied.updatedCount > 0) {
        summaryParts.push(
          `refined ${applied.updatedCount} existing memor${applied.updatedCount === 1 ? 'y' : 'ies'}`
        );
      }
      if (summaryParts.length > 0) {
        addToast('info', `Self-learned: ${summaryParts.join(' & ')}.`);
      }

      // Automatically reduce & refine once active memories cross the efficiency threshold
      const cooldownElapsed = Date.now() - lastConsolidatedAtRef.current > 120000;
      if (cooldownElapsed && shouldAutoConsolidateMemories(applied.nextMemories)) {
        void runMemoryConsolidation(endpoint, modelId, { silent: true });
      }
    },
    [
      agentSettings.autoSaveMemories,
      supabaseEnabled,
      supabaseConfig,
      authUser?.id,
      addToast,
      runMemoryConsolidation,
    ]
  );

  // Step 2 core streaming handler: streams the actual answer (`stream: true`) using functional
  // state updates by message id, automatic fallback endpoint retry, and guaranteed non-empty content.
  const streamAssistantReply = useCallback(
    async (params: {
      chatId: string;
      historyForModel: ChatMessage[];
      assistantMessageId: string;
      endpoint: CustomEndpoint;
      modelId: string;
      compactedSummary?: string;
      latestUserPrompt?: string;
      allowFallback?: boolean;
    }) => {
      const {
        chatId,
        historyForModel,
        assistantMessageId,
        endpoint,
        modelId,
        compactedSummary,
        latestUserPrompt,
        allowFallback = true,
      } = params;

      const controller = new AbortController();
      registerChatRun(chatId, controller, assistantMessageId);

      // === IMAGE GENERATION ENDPOINT PATH (POST /images/generations, no SSE) ===
      if (endpoint.apiMode === 'image-generation') {
        const lastUserMsg = [...historyForModel].reverse().find((m) => m.role === 'user');
        const finalPrompt = (
          lastUserMsg?.promptUsed ||
          lastUserMsg?.content ||
          latestUserPrompt ||
          ''
        ).trim();
        const selectedSize = endpoint.defaultImageSize || '1024x1024';

        setChats((prev) =>
          prev.map((chat) =>
            chat.id !== chatId
              ? chat
              : {
                  ...chat,
                  updatedAt: Date.now(),
                  messages: chat.messages.map((m) =>
                    m.id === assistantMessageId
                      ? {
                          ...m,
                          content: '',
                          phase: 'generating-image',
                          error: undefined,
                          generatedImage: {
                            prompt: finalPrompt,
                            size: selectedSize,
                          },
                        }
                      : m
                  ),
                }
          )
        );

        const imgRes = await generateImageCompletion({
          endpoint,
          modelId,
          prompt: finalPrompt,
          size: selectedSize,
          signal: controller.signal,
        });

        if (imgRes.ok) {
          if (imgRes.dataUrl) {
            await saveGeneratedImage(assistantMessageId, imgRes.dataUrl);
          }
          markEndpointStatus(endpoint.id, 'connected');
          setUsageStats((prev) => {
            const next = recordUsageSample(prev, {
              tokensAdded: estimateTokens(finalPrompt),
              modelId: modelId || endpoint.defaultModel || endpoint.name,
              personaName: activePersona?.name || 'Image Generation',
              messagesAdded: 1,
            });
            if (supabaseEnabled && authUser?.id) {
              void pushUsageStatsToSupabase(supabaseConfig, authUser.id, next).catch(() => {});
            }
            return next;
          });

          const markerText = formatGeneratedImageMarker(finalPrompt);
          setChats((prev) =>
            prev.map((chat) => {
              if (chat.id !== chatId) return chat;
              const updated: ChatSession = {
                ...chat,
                updatedAt: Date.now(),
                messages: chat.messages.map((m) =>
                  m.id === assistantMessageId
                    ? {
                        ...m,
                        content: markerText,
                        isThinking: false,
                        phase: undefined,
                        error: undefined,
                        generatedImage: {
                          prompt: finalPrompt,
                          size: imgRes.size,
                          remoteUrl: imgRes.remoteUrl,
                          storedLocally: Boolean(imgRes.dataUrl),
                        },
                      }
                    : m
                ),
              };
              syncChatAsync(updated);
              return updated;
            })
          );
          clearChatRun(chatId, controller);
          if (activeChatIdRef.current === chatId) {
            scrollToBottomIfFollowing();
          }
          return;
        }

        if (imgRes.aborted || controller.signal.aborted) {
          clearChatRun(chatId, controller);
          return;
        }

        markEndpointStatus(endpoint.id, 'error', imgRes.error.message);
        const errFallback = `Error (${imgRes.error.code}): ${imgRes.error.message}`;
        setChats((prev) =>
          prev.map((chat) => {
            if (chat.id !== chatId) return chat;
            const updated: ChatSession = {
              ...chat,
              updatedAt: Date.now(),
              messages: chat.messages.map((m) =>
                m.id === assistantMessageId
                  ? {
                      ...m,
                      content: errFallback,
                      isThinking: false,
                      phase: undefined,
                      generatedImage: undefined,
                      error: imgRes.error,
                    }
                  : m
              ),
            };
            syncChatAsync(updated);
            return updated;
          })
        );
        clearChatRun(chatId, controller);
        return;
      }

      let effectivePersonaPrompt = activePersona?.systemPrompt;
      if (
        activePersona?.id === MACHIAVELLI_PERSONA_ID &&
        isSupabaseConfigured(supabaseConfig) &&
        (!machiavelliLoadedRef.current || !effectivePersonaPrompt?.trim())
      ) {
        const fetched = await fetchPersonaPromptFromSupabase(
          supabaseConfig,
          MACHIAVELLI_PERSONA_ID,
          authUser?.id
        );
        if (fetched.ok) {
          effectivePersonaPrompt = fetched.systemPrompt;
          machiavelliLoadedRef.current = true;
          setPersonas((prev) =>
            prev.map((p) =>
              p.id === MACHIAVELLI_PERSONA_ID
                ? { ...p, systemPrompt: fetched.systemPrompt }
                : p
            )
          );
        }
      }

      const fallbackQuery =
        latestUserPrompt ||
        [...historyForModel].reverse().find((m) => m.role === 'user')?.content ||
        '';
      let systemPrompt = buildSystemContextPrompt({
        personaSystemPrompt: effectivePersonaPrompt,
        memories,
        compactedSummary,
        latestQueryText: fallbackQuery,
      });

      const liveSearchOn = Boolean(agentSettings.liveSearchEnabled);
      const searchDecision =
        liveSearchOn && fallbackQuery.trim()
          ? shouldRunLiveSearch(fallbackQuery)
          : { run: false as const, mode: 'none' as const };
      const initialToolCalls: ToolCallRecord[] = [];
      let initialSources: SearchSourceItem[] = [];
      let preSearchExecuted = false;

      // Smart Pre-Search Mode — only runs when shouldRunLiveSearch genuinely needs live data
      if (searchDecision.run) {
        preSearchExecuted = true;
        const intent = detectWebSearchIntent(fallbackQuery);
        const statusLabel =
          searchDecision.mode === 'read_url'
            ? 'Reading URL...'
            : searchDecision.mode === 'github'
              ? 'Searching GitHub...'
              : 'Searching the web...';
        const extraPages: Array<{ url: string; title?: string; content: string }> = [];
        let anySearchError: string | undefined;

        setChats((prev) =>
          prev.map((chat) =>
            chat.id !== chatId
              ? chat
              : {
                  ...chat,
                  messages: chat.messages.map((m) =>
                    m.id === assistantMessageId
                      ? { ...m, phase: 'tools', statusText: statusLabel }
                      : m
                  ),
                }
          )
        );

        try {
          if (searchDecision.mode === 'read_url' && intent.urlToRead) {
            const readRecord: ToolCallRecord = {
              id: `read_${Date.now()}`,
              name: 'read_url',
              args: JSON.stringify({ url: intent.urlToRead }),
              result: '',
              status: 'running',
            };
            initialToolCalls.push(readRecord);

            const res = await callWebSearchEndpoint(
              { action: 'read_url', url: intent.urlToRead },
              controller.signal
            );
            if (controller.signal.aborted) {
              clearChatRun(chatId, controller);
              return;
            }
            readRecord.status = res.ok ? 'done' : 'error';
            if (res.ok && res.content) {
              const pageUrl = res.url || intent.urlToRead;
              const isReddit = pageUrl.toLowerCase().includes('reddit.com');
              const isGithub = pageUrl.toLowerCase().includes('github.com');
              const pageSource: SearchSourceItem = {
                title: res.title || pageUrl,
                url: pageUrl,
                snippet: res.content.slice(0, 300),
                source: isReddit ? 'reddit' : isGithub ? 'github' : 'web',
                meta: res.provider,
              };
              initialSources = mergeUniqueSources([pageSource]).slice(0, 4);
              extraPages.push({ url: pageUrl, title: res.title, content: res.content });
              readRecord.result = JSON.stringify({
                provider: res.provider,
                url: pageUrl,
                title: res.title,
                sources: initialSources,
              });
            } else {
              anySearchError = res.error || 'Could not read URL.';
              readRecord.result = JSON.stringify({ error: anySearchError });
            }
          } else {
            // Hard cap: 1 web search per user turn (route directly to github or search)
            const actionKind = searchDecision.mode === 'github' ? 'github' : 'search';
            const queryText =
              actionKind === 'github'
                ? fallbackQuery.trim().slice(0, 280)
                : intent.searchQuery;

            const res = await callWebSearchEndpoint(
              { action: actionKind, query: queryText, maxResults: 4 },
              controller.signal
            );
            if (controller.signal.aborted) {
              clearChatRun(chatId, controller);
              return;
            }

            const recSources: SearchSourceItem[] = [];
            if (res.ok && Array.isArray(res.results)) {
              for (const item of res.results.slice(0, 4)) {
                if (!item?.url) continue;
                const lowerUrl = item.url.toLowerCase();
                const inferredKind: SearchSourceItem['source'] =
                  actionKind === 'github' || lowerUrl.includes('github.com')
                    ? 'github'
                    : lowerUrl.includes('huggingface.co')
                      ? 'huggingface'
                      : lowerUrl.includes('wikipedia.org')
                        ? 'wikipedia'
                        : lowerUrl.includes('reddit.com')
                          ? 'reddit'
                          : 'web';
                const meta =
                  actionKind === 'github'
                    ? [
                        typeof item.stars === 'number' ? `★ ${item.stars}` : '',
                        item.language || '',
                      ]
                        .filter(Boolean)
                        .join(' · ') || undefined
                    : res.provider;
                recSources.push({
                  title: item.full_name || item.title || item.name || item.url,
                  url: item.url,
                  snippet: (item.description || item.snippet || '').slice(0, 300),
                  source: inferredKind,
                  meta,
                });
              }
              if (actionKind === 'github' && Array.isArray(res.issues)) {
                for (const iss of res.issues.slice(0, 2)) {
                  recSources.push({
                    title: iss.title,
                    url: iss.url,
                    snippet: (iss.snippet || '').slice(0, 300),
                    source: 'github',
                    meta: `issue · ${iss.state}`,
                  });
                }
              }
            } else if (res.error) {
              anySearchError = res.error;
            }

            initialSources = mergeUniqueSources(recSources).slice(0, 4);
            initialToolCalls.push({
              id: `${actionKind}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: actionKind === 'github' ? 'github_search' : 'web_search',
              args: JSON.stringify({ query: queryText }),
              result: JSON.stringify({
                provider: res.provider,
                sources: initialSources,
                error: res.error,
              }),
              status: res.ok && initialSources.length > 0 ? 'done' : 'error',
            });
          }
        } catch (err) {
          if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
            clearChatRun(chatId, controller);
            return;
          }
          anySearchError = err instanceof Error ? err.message : 'Live search unavailable.';
        } finally {
          // Always clear Searching/Reading UI state so chat never stays stuck
          setChats((prev) =>
            prev.map((chat) =>
              chat.id !== chatId
                ? chat
                : {
                    ...chat,
                    messages: chat.messages.map((m) =>
                      m.id === assistantMessageId
                        ? {
                            ...m,
                            phase: controller.signal.aborted ? undefined : 'thinking',
                            statusText: undefined,
                            toolCalls:
                              initialToolCalls.length > 0 ? [...initialToolCalls] : m.toolCalls,
                            sources: initialSources.length > 0 ? [...initialSources] : undefined,
                          }
                        : m
                    ),
                  }
            )
          );
        }

        if (initialSources.length === 0 && extraPages.length === 0 && anySearchError) {
          addToast('info', `Web search skipped: ${anySearchError}`);
        }

        // Only inject web context when verified results actually exist
        if (initialSources.length > 0 || extraPages.length > 0) {
          const groundedSearchContext = formatSearchContextForPrompt(
            initialSources,
            intent.urlToRead || fallbackQuery.trim().slice(0, 260),
            extraPages
          );
          if (groundedSearchContext) {
            systemPrompt = `${systemPrompt}\n\n${groundedSearchContext}`;
          }
        }
      }

      const toolsSchema = buildOpenAiToolsSchema(toolSettings, {
        liveSearchActive: searchDecision.run && !preSearchExecuted,
      });

      let fallbackPromise: Promise<void> | null = null;
      let settled = false;
      let firstTokenAt: number | null = null;
      const streamRequestedAt = performance.now();

      const sampling = resolveChatSampling(
        agentSettings,
        activePersona && activePersona.id !== 'persona-default'
          ? { temperature: activePersona.temperature }
          : undefined
      );

      try {
        await streamChatCompletion(
          endpoint,
          modelId,
          historyForModel,
          {
            temperature: sampling.temperature,
            topP: sampling.topP,
            topK: sampling.topK,
            maxTokens: agentSettings.maxTokens,
            repeatPenalty: sampling.repeatPenalty,
            enableThinking: sampling.enableThinking,
            reasoningEffort: sampling.reasoningEffort,
            systemPrompt,
            tools: toolsSchema.length > 0 ? toolsSchema : undefined,
            toolSettings,
            enableTextToolTags: searchDecision.run && !preSearchExecuted,
            initialToolCalls,
            initialSources,
            initialWebSearchCount: preSearchExecuted ? 1 : 0,
          },
          controller.signal,
          {
            onPhaseChange: (phase) => {
              setChats((prev) =>
                prev.map((chat) =>
                  chat.id !== chatId
                    ? chat
                    : {
                        ...chat,
                        messages: chat.messages.map((m) =>
                          m.id === assistantMessageId ? { ...m, phase } : m
                        ),
                      }
                )
              );
            },
            onToolCallUpdate: (toolCalls, sources) => {
              setChats((prev) =>
                prev.map((chat) =>
                  chat.id !== chatId
                    ? chat
                    : {
                        ...chat,
                        messages: chat.messages.map((m) =>
                          m.id === assistantMessageId
                            ? {
                                ...m,
                                toolCalls,
                                sources: sources.length > 0 ? sources : m.sources,
                              }
                            : m
                        ),
                      }
                )
              );
            },
            onToken: ({ content, reasoning, isThinking }) => {
              if (firstTokenAt === null && (content || reasoning)) {
                firstTokenAt = performance.now();
              }
              setChats((prev) =>
                prev.map((chat) =>
                  chat.id !== chatId
                    ? chat
                    : {
                        ...chat,
                        updatedAt: Date.now(),
                        messages: chat.messages.map((m) =>
                          m.id === assistantMessageId
                            ? {
                                ...m,
                                content,
                                reasoning,
                                isThinking,
                                phase: content ? 'streaming' : 'thinking',
                                error: undefined,
                              }
                            : m
                        ),
                      }
                )
              );
              window.requestAnimationFrame(() => {
                if (activeChatIdRef.current === chatId) {
                  scrollToBottomIfFollowing();
                }
              });
            },
            onComplete: ({ content, reasoning, toolCalls, sources }) => {
              settled = true;
              markEndpointStatus(endpoint.id, 'connected');

              // Measure lightweight streaming usage & tokens/sec
              const completedAt = performance.now();
              const durationSec = Math.max(0.15, (completedAt - (firstTokenAt ?? streamRequestedAt)) / 1000);
              const outputTokens = estimateTokens(`${content}${reasoning || ''}`);
              const promptTokens = estimateTokens(latestUserPrompt || '');
              const tps = outputTokens > 0 ? outputTokens / durationSec : undefined;
              setUsageStats((prev) => {
                const next = recordUsageSample(prev, {
                  tokensAdded: promptTokens + outputTokens,
                  tokensPerSecond: tps,
                  modelId: modelId || endpoint.defaultModel || endpoint.name,
                  personaName: activePersona?.name || 'Default Assistant',
                  messagesAdded: 1,
                });
                if (supabaseEnabled && authUser?.id) {
                  void pushUsageStatsToSupabase(supabaseConfig, authUser.id, next).catch(() => {});
                }
                return next;
              });

              setChats((prev) =>
                prev.map((chat) => {
                  if (chat.id !== chatId) return chat;
                  const updated: ChatSession = {
                    ...chat,
                    updatedAt: Date.now(),
                    messages: chat.messages.map((m) =>
                      m.id === assistantMessageId
                        ? {
                            ...m,
                            content,
                            reasoning,
                            toolCalls: toolCalls && toolCalls.length > 0 ? toolCalls : m.toolCalls,
                            sources: sources && sources.length > 0 ? sources : m.sources,
                            isThinking: false,
                            phase: undefined,
                            error: undefined,
                          }
                        : m
                    ),
                  };
                  syncChatAsync(updated);
                  return updated;
                })
              );
              clearChatRun(chatId, controller);
              if (activeChatIdRef.current === chatId) {
                scrollToBottomIfFollowing();
              }
              if (latestUserPrompt) {
                void runAutoMemoryExtraction(endpoint, modelId, latestUserPrompt, content);
              }
            },
            onError: (error) => {
              settled = true;
              markEndpointStatus(endpoint.id, 'error', error.message);

              // Automatic Fallback Endpoint switch on 404 / ERR_NGROK_3200 / network disconnect
              const fallbackEp = allowFallback
                ? endpoints.find((ep) => ep.isFallback && ep.id !== endpoint.id)
                : undefined;
              const isRecoverableConnectionFailure =
                Boolean(error.isNgrokOffline) ||
                error.code === 'HTTP_404' ||
                error.code === 'ERR_NGROK_3200' ||
                error.code === 'NETWORK_OR_CORS' ||
                error.code === 'TIMEOUT';

              if (fallbackEp && isRecoverableConnectionFailure) {
                const fallbackModel =
                  fallbackEp.defaultModel || fallbackEp.discoveredModels[0] || 'default';
                addToast(
                  'info',
                  `${endpoint.name} unreachable — switched to fallback: ${fallbackEp.name}`
                );
                if (activeChatIdRef.current === chatId) {
                  setSelectedEndpointId(fallbackEp.id);
                  setSelectedModelId(fallbackModel);
                }
                setChats((prev) =>
                  prev.map((chat) =>
                    chat.id !== chatId
                      ? chat
                      : {
                          ...chat,
                          endpointId: fallbackEp.id,
                          modelId: fallbackModel,
                          messages: chat.messages.map((m) =>
                            m.id === assistantMessageId
                              ? {
                                  ...m,
                                  phase: 'thinking',
                                  error: undefined,
                                  endpointName: fallbackEp.name,
                                  modelId: fallbackModel,
                                }
                              : m
                          ),
                        }
                  )
                );
                fallbackPromise = streamAssistantReply({
                  chatId,
                  historyForModel,
                  assistantMessageId,
                  endpoint: fallbackEp,
                  modelId: fallbackModel,
                  compactedSummary,
                  latestUserPrompt,
                  allowFallback: false,
                });
                return;
              }

              // Never leave assistant `content` silently empty when an HTTP/network error occurs
              const errorContentFallback = `Error (${error.code}): ${error.message}`;
              setChats((prev) =>
                prev.map((chat) => {
                  if (chat.id !== chatId) return chat;
                  const updated: ChatSession = {
                    ...chat,
                    updatedAt: Date.now(),
                    messages: chat.messages.map((m) =>
                      m.id === assistantMessageId
                        ? {
                            ...m,
                            content: m.content.trim() ? m.content : errorContentFallback,
                            isThinking: false,
                            phase: undefined,
                            error,
                          }
                        : m
                    ),
                  };
                  syncChatAsync(updated);
                  return updated;
                })
              );
              clearChatRun(chatId, controller);
            },
          }
        );

        if (fallbackPromise) {
          await fallbackPromise;
        }
      } catch (err) {
        if (!controller.signal.aborted && !settled) {
          const msg = err instanceof Error ? err.message : 'Unexpected streaming error.';
          setChats((prev) =>
            prev.map((chat) => {
              if (chat.id !== chatId) return chat;
              const updated: ChatSession = {
                ...chat,
                updatedAt: Date.now(),
                messages: chat.messages.map((m) =>
                  m.id === assistantMessageId
                    ? {
                        ...m,
                        content: m.content.trim() ? m.content : `Error (UNEXPECTED): ${msg}`,
                        isThinking: false,
                        phase: undefined,
                        error: { code: 'UNEXPECTED', message: msg },
                      }
                    : m
                ),
              };
              syncChatAsync(updated);
              return updated;
            })
          );
          clearChatRun(chatId, controller);
        }
      } finally {
        if (!settled) {
          setChats((prev) =>
            prev.map((chat) =>
              chat.id !== chatId
                ? chat
                : {
                    ...chat,
                    messages: chat.messages.map((m) =>
                      m.id === assistantMessageId && (m.phase || m.statusText || m.isThinking)
                        ? { ...m, isThinking: false, phase: undefined, statusText: undefined }
                        : m
                    ),
                  }
            )
          );
          clearChatRun(chatId, controller);
        }
      }
    },
    [
      activePersona?.id,
      activePersona?.name,
      activePersona?.systemPrompt,
      memories,
      agentSettings.temperature,
      agentSettings.topP,
      agentSettings.manualTemperature,
      agentSettings.manualTopP,
      agentSettings.maxTokens,
      agentSettings.repeatPenalty,
      agentSettings.enableThinking,
      agentSettings.thinkingMode,
      supabaseEnabled,
      supabaseConfig,
      authUser?.id,
      markEndpointStatus,
      scrollToBottomIfFollowing,
      syncChatAsync,
      runAutoMemoryExtraction,
      endpoints,
      addToast,
      registerChatRun,
      clearChatRun,
    ]
  );

  // Commits user + assistant placeholder messages into state and streams Step 2 response
  const commitAndStream = useCallback(
    async (params: {
      rawUserText: string;
      promptToSend: string;
      wasOptimized: boolean;
      targetChatId: string | null;
      editingUserMessageId?: string;
      attachments?: FileAttachment[];
    }) => {
      const {
        rawUserText,
        promptToSend,
        wasOptimized,
        targetChatId,
        editingUserMessageId,
        attachments,
      } = params;
      if (!activeEndpoint) {
        addToast('error', 'Please add an endpoint in Settings first.');
        setSettingsTab('endpoints');
        setSettingsOpenMobileMenu(false);
        setSettingsOpen(true);
        return;
      }

      const now = Date.now();
      const userMessage: ChatMessage = {
        id: createId('msg-u'),
        role: 'user',
        content: rawUserText,
        optimizedPrompt: wasOptimized ? promptToSend : undefined,
        promptUsed: promptToSend,
        attachments,
        createdAt: now,
      };
      const isImageEp = activeEndpoint.apiMode === 'image-generation';
      const assistantMessage: ChatMessage = {
        id: createId('msg-a'),
        role: 'assistant',
        content: '',
        reasoning: '',
        isThinking: false,
        phase: isImageEp ? 'generating-image' : 'thinking',
        generatedImage: isImageEp
          ? {
              prompt: promptToSend,
              size: activeEndpoint.defaultImageSize || '1024x1024',
            }
          : undefined,
        originalPrompt: wasOptimized ? rawUserText : undefined,
        optimizedPrompt: wasOptimized ? promptToSend : undefined,
        promptUsed: promptToSend,
        endpointName: activeEndpoint.name,
        modelId: activeModelId || activeEndpoint.defaultModel,
        createdAt: now + 1,
      };

      let finalChatId = targetChatId;
      let historyForModel: ChatMessage[] = [];
      let compactedSummary: string | undefined;

      if (finalChatId && chats.some((c) => c.id === finalChatId)) {
        const existing = chats.find((c) => c.id === finalChatId)!;
        compactedSummary = existing.compactedSummary;
        let baseMessages = existing.messages;
        if (editingUserMessageId) {
          const editIdx = baseMessages.findIndex((m) => m.id === editingUserMessageId);
          if (editIdx !== -1) {
            baseMessages = baseMessages.slice(0, editIdx);
          }
        }
        historyForModel = [...baseMessages, userMessage];
        setChats((prev) =>
          prev.map((c) =>
            c.id === finalChatId
              ? {
                  ...c,
                  endpointId: activeEndpoint.id,
                  modelId: activeModelId || activeEndpoint.defaultModel,
                  personaId: currentPersonaId,
                  updatedAt: now,
                  messages: [...baseMessages, userMessage, assistantMessage],
                }
              : c
          )
        );
      } else {
        finalChatId = createId('chat');
        const newSession: ChatSession = {
          id: finalChatId,
          title: generateChatTitle(rawUserText),
          endpointId: activeEndpoint.id,
          modelId: activeModelId || activeEndpoint.defaultModel,
          folderId: pendingFolderId,
          personaId: currentPersonaId,
          createdAt: now,
          updatedAt: now,
          messages: [userMessage, assistantMessage],
        };
        historyForModel = [userMessage];
        setChats((prev) => [newSession, ...prev]);
        if (activeChatIdRef.current === targetChatId) {
          setActiveChatId(finalChatId);
        }
        setPendingFolderId(null);
      }

      await streamAssistantReply({
        chatId: finalChatId,
        historyForModel,
        assistantMessageId: assistantMessage.id,
        endpoint: activeEndpoint,
        modelId: activeModelId || activeEndpoint.defaultModel,
        compactedSummary,
        latestUserPrompt: rawUserText,
      });
    },
    [
      activeEndpoint,
      activeModelId,
      addToast,
      chats,
      currentPersonaId,
      streamAssistantReply,
      pendingFolderId,
    ]
  );

  // Entry point when user presses Send (Agent OFF, Prompt Optimizer, or Autonomous Loop)
  const handleSendMessage = useCallback(
    async (
      rawText: string,
      editingUserMessageId?: string,
      attachments?: FileAttachment[]
    ) => {
      const trimmed = rawText.trim();
      if ((!trimmed && (!attachments || attachments.length === 0)) || streamingMessageId || isRedesigning) {
        return;
      }

      if (!activeEndpoint) {
        addToast('error', 'Configure an endpoint in Settings to start chatting.');
        setSettingsTab('endpoints');
        setSettingsOpenMobileMenu(false);
        setSettingsOpen(true);
        return;
      }

      const resolvedModelId = activeModelId || activeEndpoint.defaultModel;
      setInputValue('');
      setPendingPreview(null);
      isNearBottomRef.current = true;
      setShowJumpToBottom(false);

      const isImageEndpoint = activeEndpoint.apiMode === 'image-generation';
      const optimizerEndpoint = isImageEndpoint
        ? endpoints.find(
            (ep) =>
              ep.apiMode !== 'image-generation' &&
              Boolean(ep.url.trim()) &&
              !ep.url.includes('your-ngrok-url')
          )
        : activeEndpoint;
      const optimizerModelId = isImageEndpoint
        ? optimizerEndpoint?.defaultModel || optimizerEndpoint?.discoveredModels[0] || ''
        : resolvedModelId;

      // Direct send when Agent Mode is OFF, or when using an image endpoint without a text optimizer
      if (
        !agentSettings.enabled ||
        (isImageEndpoint && (agentSettings.mode === 'autonomous-loop' || !optimizerEndpoint))
      ) {
        await commitAndStream({
          rawUserText: trimmed,
          promptToSend: trimmed,
          wasOptimized: false,
          targetChatId: activeChatId,
          editingUserMessageId,
          attachments,
        });
        return;
      }

      // === FEATURE 1: AUTONOMOUS AGENT LOOP (Plan -> Execute -> Synthesize) ===
      if (agentSettings.mode === 'autonomous-loop') {
        const now = Date.now();
        const userMessageId = createId('msg-u');
        const assistantMessageId = createId('msg-a');

        const existingChat = activeChatId ? chats.find((c) => c.id === activeChatId) : undefined;
        let priorMessages: ChatMessage[] = existingChat ? existingChat.messages : [];
        if (existingChat && editingUserMessageId) {
          const editIdx = priorMessages.findIndex((m) => m.id === editingUserMessageId);
          if (editIdx !== -1) priorMessages = priorMessages.slice(0, editIdx);
        }

        const userMessage: ChatMessage = {
          id: userMessageId,
          role: 'user',
          content: trimmed,
          promptUsed: trimmed,
          attachments,
          createdAt: now,
        };
        const placeholderAssistant: ChatMessage = {
          id: assistantMessageId,
          role: 'assistant',
          content: '',
          reasoning: '',
          isThinking: false,
          phase: 'planning',
          promptUsed: trimmed,
          autonomousSteps: [],
          endpointName: activeEndpoint.name,
          modelId: resolvedModelId,
          createdAt: now + 1,
        };

        const targetChatId = existingChat ? existingChat.id : createId('chat');
        if (existingChat) {
          setChats((prev) =>
            prev.map((c) =>
              c.id === targetChatId
                ? {
                    ...c,
                    endpointId: activeEndpoint.id,
                    modelId: resolvedModelId,
                    updatedAt: now,
                    messages: [...priorMessages, userMessage, placeholderAssistant],
                  }
                : c
            )
          );
        } else {
          setChats((prev) => [
            {
              id: targetChatId,
              title: generateChatTitle(trimmed),
              endpointId: activeEndpoint.id,
              modelId: resolvedModelId,
              folderId: pendingFolderId,
              personaId: currentPersonaId,
              createdAt: now,
              updatedAt: now,
              messages: [userMessage, placeholderAssistant],
            },
            ...prev,
          ]);
          setActiveChatId(targetChatId);
          setPendingFolderId(null);
        }

        const loopController = new AbortController();
        registerChatRun(targetChatId, loopController, assistantMessageId);

        const updateStepsOnMessage = (
          steps: AutonomousStep[],
          phase: ChatMessage['phase'] = 'executing'
        ) => {
          setChats((prev) =>
            prev.map((c) =>
              c.id !== targetChatId
                ? c
                : {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMessageId ? { ...m, autonomousSteps: [...steps], phase } : m
                    ),
                  }
            )
          );
        };

        // Step A: Plan
        const planRes = await planAutonomousSteps(
          activeEndpoint,
          resolvedModelId,
          trimmed,
          loopController.signal
        );

        if (!planRes.ok && planRes.aborted) {
          handleStopStreaming(targetChatId);
          return;
        }

        const stepTitles = planRes.ok
          ? planRes.steps
          : ['Analyze the request carefully', 'Formulate the final solution'];

        const steps: AutonomousStep[] = stepTitles.map((title, idx) => ({
          id: createId(`step-${idx + 1}`),
          index: idx + 1,
          title,
          status: 'pending',
        }));
        updateStepsOnMessage(steps, 'executing');

        // Step B: Execute each planned step sequentially
        const completedFindings: Array<{ title: string; output: string }> = [];
        for (let i = 0; i < steps.length; i += 1) {
          if (loopController.signal.aborted) {
            handleStopStreaming(targetChatId);
            return;
          }
          steps[i] = { ...steps[i], status: 'running' };
          updateStepsOnMessage(steps, 'executing');

          const stepRes = await executeAutonomousStep({
            endpoint: activeEndpoint,
            modelId: resolvedModelId,
            userGoal: trimmed,
            stepTitle: steps[i].title,
            stepIndex: i + 1,
            totalSteps: steps.length,
            priorFindings: completedFindings,
            signal: loopController.signal,
          });

          if (!stepRes.ok && stepRes.aborted) {
            handleStopStreaming(targetChatId);
            return;
          }

          if (stepRes.ok) {
            steps[i] = { ...steps[i], status: 'done', output: stepRes.output };
            completedFindings.push({ title: steps[i].title, output: stepRes.output });
          } else {
            steps[i] = { ...steps[i], status: 'error', output: stepRes.error.message };
          }
          updateStepsOnMessage(steps, 'executing');
        }

        // Step C: Synthesize final streamed response using step scratchpad
        if (loopController.signal.aborted) {
          handleStopStreaming(targetChatId);
          return;
        }
        updateStepsOnMessage(steps, 'thinking');
        const synthesisPrompt =
          completedFindings.length > 0
            ? `${trimmed}\n\nSynthesize a clear, complete final response based on these verified step findings:\n${completedFindings
                .map((f, idx) => `Step ${idx + 1} (${f.title}):\n${f.output}`)
                .join('\n\n')}`
            : trimmed;

        const synthesisUserMsg: ChatMessage = {
          ...userMessage,
          promptUsed: synthesisPrompt,
        };

        await streamAssistantReply({
          chatId: targetChatId,
          historyForModel: [...priorMessages, synthesisUserMsg],
          assistantMessageId,
          endpoint: activeEndpoint,
          modelId: resolvedModelId,
          compactedSummary: existingChat?.compactedSummary,
          latestUserPrompt: trimmed,
        });
        return;
      }

      // === PROMPT OPTIMIZER: PREVIEW & EDIT MODE ===
      if (agentSettings.executionMode === 'preview-edit') {
        const previewRunKey = activeChatId ?? '__new__';
        const previewOriginChatId = activeChatId;
        const controller = new AbortController();
        registerChatRun(previewRunKey, controller);
        setChatRedesigning(previewRunKey, true);

        const redesign = await runAgentPromptRedesign(
          optimizerEndpoint ?? activeEndpoint,
          optimizerModelId || resolvedModelId,
          trimmed,
          agentSettings,
          controller.signal
        );

        clearChatRun(previewRunKey, controller);

        if (!redesign.ok && redesign.aborted) {
          return;
        }

        if (!redesign.ok) {
          addToast('info', 'Prompt optimization unavailable — sending your original prompt.');
          await commitAndStream({
            rawUserText: trimmed,
            promptToSend: trimmed,
            wasOptimized: false,
            targetChatId: previewOriginChatId,
            editingUserMessageId,
            attachments,
          });
          return;
        }

        setPendingPreview({
          originalPrompt: trimmed,
          optimizedPrompt: redesign.optimizedPrompt,
          chatId: previewOriginChatId,
          editingUserMessageId,
          attachments,
        });
        return;
      }

      // === PROMPT OPTIMIZER: AUTO-SEND 2-STEP PIPELINE (Guaranteed Step 1 -> Step 2) ===
      const now = Date.now();
      const userMessageId = createId('msg-u');
      const assistantMessageId = createId('msg-a');

      const existingChat = activeChatId ? chats.find((c) => c.id === activeChatId) : undefined;
      let priorMessages: ChatMessage[] = existingChat ? existingChat.messages : [];
      if (existingChat && editingUserMessageId) {
        const editIdx = priorMessages.findIndex((m) => m.id === editingUserMessageId);
        if (editIdx !== -1) {
          priorMessages = priorMessages.slice(0, editIdx);
        }
      }

      const initialUserMessage: ChatMessage = {
        id: userMessageId,
        role: 'user',
        content: trimmed,
        promptUsed: trimmed,
        attachments,
        createdAt: now,
      };
      const placeholderAssistant: ChatMessage = {
        id: assistantMessageId,
        role: 'assistant',
        content: '',
        reasoning: '',
        isThinking: false,
        phase: 'optimizing',
        promptUsed: trimmed,
        endpointName: activeEndpoint.name,
        modelId: resolvedModelId,
        createdAt: now + 1,
      };

      const targetChatId = existingChat ? existingChat.id : createId('chat');
      if (existingChat) {
        setChats((prev) =>
          prev.map((c) =>
            c.id === targetChatId
              ? {
                  ...c,
                  endpointId: activeEndpoint.id,
                  modelId: resolvedModelId,
                  updatedAt: now,
                  messages: [...priorMessages, initialUserMessage, placeholderAssistant],
                }
              : c
          )
        );
      } else {
        setChats((prev) => [
          {
            id: targetChatId,
            title: generateChatTitle(trimmed),
            endpointId: activeEndpoint.id,
            modelId: resolvedModelId,
            folderId: pendingFolderId,
            personaId: currentPersonaId,
            createdAt: now,
            updatedAt: now,
            messages: [initialUserMessage, placeholderAssistant],
          },
          ...prev,
        ]);
        setActiveChatId(targetChatId);
        setPendingFolderId(null);
      }

      const step1Controller = new AbortController();
      registerChatRun(targetChatId, step1Controller, assistantMessageId);
      setChatRedesigning(targetChatId, true);

      // === Step 1 (Isolated Prompt Rewrite — stream: false, returns plain string only) ===
      let optimizedText = '';
      try {
        optimizedText = await optimizePrompt({
          endpoint: optimizerEndpoint ?? activeEndpoint,
          modelId: optimizerModelId || resolvedModelId,
          rawText: trimmed,
          agentSettings,
          signal: step1Controller.signal,
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          handleStopStreaming(targetChatId);
          return;
        }
        // Any non-abort error automatically falls back to raw prompt so Step 2 always runs
        optimizedText = '';
      } finally {
        setChatRedesigning(targetChatId, false);
      }

      if (step1Controller.signal.aborted) {
        handleStopStreaming(targetChatId);
        return;
      }

      const cleanedOptimized = optimizedText.trim();
      const finalPrompt = cleanedOptimized || trimmed;
      const wasOptimized = Boolean(cleanedOptimized);

      // Save Step 1 output ONLY to metadata (`optimizedPrompt`) — NEVER to `assistantMessage.content`
      setChats((prev) =>
        prev.map((c) =>
          c.id !== targetChatId
            ? c
            : {
                ...c,
                updatedAt: Date.now(),
                messages: c.messages.map((m) => {
                  if (m.id === userMessageId) {
                    return {
                      ...m,
                      optimizedPrompt: wasOptimized ? cleanedOptimized : undefined,
                      promptUsed: finalPrompt,
                    };
                  }
                  if (m.id === assistantMessageId) {
                    return {
                      ...m,
                      content: '',
                      phase: isImageEndpoint ? 'generating-image' : 'thinking',
                      generatedImage: isImageEndpoint
                        ? {
                            prompt: finalPrompt,
                            size: activeEndpoint.defaultImageSize || '1024x1024',
                          }
                        : undefined,
                      originalPrompt: wasOptimized ? trimmed : undefined,
                      optimizedPrompt: wasOptimized ? cleanedOptimized : undefined,
                      promptUsed: finalPrompt,
                    };
                  }
                  return m;
                }),
              }
        )
      );

      // === Step 2 (Guaranteed Final Answer — stream: true with normal system prompt + history) ===
      const finalUserMessage: ChatMessage = {
        ...initialUserMessage,
        optimizedPrompt: wasOptimized ? cleanedOptimized : undefined,
        promptUsed: finalPrompt,
      };
      const historyForModel = [...priorMessages, finalUserMessage];

      await streamAssistantReply({
        chatId: targetChatId,
        historyForModel,
        assistantMessageId,
        endpoint: activeEndpoint,
        modelId: resolvedModelId,
        compactedSummary: existingChat?.compactedSummary,
        latestUserPrompt: trimmed,
      });
    },
    [
      activeChatId,
      activeEndpoint,
      activeModelId,
      addToast,
      agentSettings,
      chats,
      commitAndStream,
      currentPersonaId,
      endpoints,
      streamAssistantReply,
      handleStopStreaming,
      isRedesigning,
      pendingFolderId,
      streamingMessageId,
      registerChatRun,
      clearChatRun,
      setChatRedesigning,
    ]
  );

  const handleApprovePreview = async (promptToSend: string, useOriginal: boolean) => {
    if (!pendingPreview) return;
    const snap = pendingPreview;
    setPendingPreview(null);
    isNearBottomRef.current = true;
    setShowJumpToBottom(false);
    await commitAndStream({
      rawUserText: snap.originalPrompt,
      promptToSend,
      wasOptimized: !useOriginal,
      targetChatId: snap.chatId,
      editingUserMessageId: snap.editingUserMessageId,
      attachments: snap.attachments,
    });
  };

  const handleRetryError = async (assistantMessageId: string) => {
    if (!activeChat || !activeEndpoint || streamingMessageId || isRedesigning) return;
    const idx = activeChat.messages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;

    isNearBottomRef.current = true;
    setShowJumpToBottom(false);
    const historyUpToUser = activeChat.messages.slice(0, idx);
    const prevAssistant = activeChat.messages[idx];

    setChats((prev) =>
      prev.map((c) =>
        c.id !== activeChat.id
          ? c
          : {
              ...c,
              updatedAt: Date.now(),
              messages: c.messages.map((m) =>
                m.id === assistantMessageId
                  ? {
                      ...m,
                      content: '',
                      reasoning: '',
                      isThinking: false,
                      phase:
                        activeEndpoint.apiMode === 'image-generation'
                          ? 'generating-image'
                          : 'thinking',
                      error: undefined,
                      endpointName: activeEndpoint.name,
                      modelId: activeModelId || activeEndpoint.defaultModel,
                    }
                  : m
              ),
            }
      )
    );

    await streamAssistantReply({
      chatId: activeChat.id,
      historyForModel: historyUpToUser,
      assistantMessageId: prevAssistant.id,
      endpoint: activeEndpoint,
      modelId: activeModelId || activeEndpoint.defaultModel,
      compactedSummary: activeChat.compactedSummary,
    });
  };

  // Feature #12: Fork conversation from any message
  const handleForkFromMessage = (messageId: string) => {
    if (!activeChat) return;
    const idx = activeChat.messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;

    const now = Date.now();
    const clonedMessages: ChatMessage[] = activeChat.messages
      .slice(0, idx + 1)
      .map((m, i) => ({
        ...m,
        id: createId(m.role === 'user' ? 'msg-u' : 'msg-a'),
        createdAt: now + i,
      }));

    const forkedChat: ChatSession = {
      id: createId('chat'),
      title: `Branch: ${activeChat.title.replace(/^Branch:\s*/i, '')}`.slice(0, 48),
      endpointId: activeChat.endpointId,
      modelId: activeChat.modelId,
      folderId: activeChat.folderId ?? null,
      personaId: activeChat.personaId,
      compactedSummary: activeChat.compactedSummary,
      messages: clonedMessages,
      createdAt: now,
      updatedAt: now,
    };

    setChats((prev) => [forkedChat, ...prev]);
    setActiveChatId(forkedChat.id);
    syncChatAsync(forkedChat);
    addToast('success', 'Branched conversation into a new chat.');
  };

  // Feature #8: Compact Chat History using active Custom Endpoint
  const handleCompactChat = async () => {
    if (!activeChat || !activeEndpoint || isCompacting || streamingMessageId) return;
    if (activeChat.messages.length < 4) {
      addToast('info', 'Chat needs at least 4 messages before compacting.');
      return;
    }

    setIsCompacting(true);
    const keepRecentCount = 2;
    const olderMessages = activeChat.messages.slice(0, -keepRecentCount);
    const recentMessages = activeChat.messages.slice(-keepRecentCount);

    const res = await compactConversationHistory({
      endpoint: activeEndpoint,
      modelId: activeModelId || activeEndpoint.defaultModel,
      existingSummary: activeChat.compactedSummary,
      messagesToCompact: olderMessages,
    });
    setIsCompacting(false);

    if (!res.ok) {
      addToast('error', `Compaction failed: ${res.error}`);
      return;
    }

    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== activeChat.id) return c;
        const updated: ChatSession = {
          ...c,
          compactedSummary: res.summary,
          messages: recentMessages,
          updatedAt: Date.now(),
        };
        syncChatAsync(updated);
        return updated;
      })
    );
    addToast('success', `Compacted ${olderMessages.length} older messages into a memory recap.`);
  };

  const handleEditUserMessage = (messageId: string, newText: string) => {
    void handleSendMessage(newText, messageId);
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      addToast('success', 'Copied to clipboard.');
    } catch {
      addToast('info', 'Clipboard access unavailable in this context.');
    }
  };

  const handleDeleteChat = (chatId: string) => {
    const target = chats.find((c) => c.id === chatId);
    if (target) {
      void Promise.all(target.messages.map((m) => deleteGeneratedImage(m.id))).catch(() => {});
    }
    handleStopStreaming(chatId);
    setChats((prev) => prev.filter((c) => c.id !== chatId));
    if (activeChatId === chatId) {
      setActiveChatId(null);
    }
    if (supabaseEnabled && authUser?.id) {
      void deleteChatFromSupabase(supabaseConfig, authUser.id, chatId).catch(() => {});
    }
    addToast('info', 'Chat deleted.');
  };

  const handleRenameChat = (chatId: string, newTitle: string) => {
    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== chatId) return c;
        const updated = { ...c, title: newTitle, updatedAt: Date.now() };
        syncChatAsync(updated);
        return updated;
      })
    );
  };

  const handleTogglePinChat = (chatId: string) => {
    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== chatId) return c;
        const updated = { ...c, pinned: !c.pinned };
        syncChatAsync(updated);
        return updated;
      })
    );
  };

  const handleCopyShareLink = async (chat: ChatSession) => {
    if (!chat.shareId) return;
    const shareUrl = `${window.location.origin}/share/${chat.shareId}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      addToast('success', 'Link copied ✓');
    } catch {
      addToast('info', shareUrl);
    }
  };

  const handleToggleShareChat = async (chatId: string) => {
    const target = chats.find((c) => c.id === chatId);
    if (!target) return;

    const nextIsPublic = !target.isPublic;
    const nextShareId = nextIsPublic ? target.shareId || generateUuidV4() : target.shareId ?? null;

    setChats((prev) =>
      prev.map((c) =>
        c.id === chatId ? { ...c, isPublic: nextIsPublic, shareId: nextShareId } : c
      )
    );

    if (supabaseEnabled && authUser?.id) {
      const res = await updateChatSharingInSupabase(
        supabaseConfig,
        authUser.id,
        target,
        nextIsPublic,
        nextShareId
      );
      if (!res.ok) {
        addToast('error', `Could not update share status: ${res.error}`);
        return;
      }
    }

    if (nextIsPublic && nextShareId) {
      const shareUrl = `${window.location.origin}/share/${nextShareId}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
        addToast('success', 'Link copied ✓');
      } catch {
        addToast('success', `Shared link ready: ${shareUrl}`);
      }
    } else {
      addToast('info', 'Stopped sharing — public link revoked.');
    }
  };

  const handleMoveChatToFolder = (chatId: string, folderId: string | null) => {
    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== chatId) return c;
        const updated = { ...c, folderId };
        syncChatAsync(updated);
        return updated;
      })
    );
  };

  const handleCreateFolder = (name: string) => {
    const newFolder: ChatFolder = {
      id: createId('folder'),
      name,
      createdAt: Date.now(),
    };
    setFolders((prev) => {
      const next = [...prev, newFolder];
      if (supabaseEnabled && authUser?.id) {
        void pushFoldersToSupabase(supabaseConfig, authUser.id, [newFolder]).catch(() => {});
      }
      return next;
    });
    addToast('success', `Created folder "${name}".`);
  };

  const handleDeleteFolder = (folderId: string) => {
    setFolders((prev) => prev.filter((f) => f.id !== folderId));
    setChats((prev) =>
      prev.map((c) => (c.folderId === folderId ? { ...c, folderId: null } : c))
    );
    if (supabaseEnabled && authUser?.id) {
      void deleteFolderFromSupabase(supabaseConfig, authUser.id, folderId).catch(() => {});
    }
    addToast('info', 'Folder deleted.');
  };

  const handleAddMemory = (content: string, category: string) => {
    const now = Date.now();
    const mem: MemoryItem = {
      id: createId('mem'),
      content: content.trim(),
      category: normalizeMemoryCategory(category),
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    setMemories((prev) => [mem, ...prev]);
    if (supabaseEnabled && authUser?.id) {
      void pushMemoriesToSupabase(supabaseConfig, authUser.id, [mem]).catch(() => {});
    }
    addToast('success', 'Memory added.');
  };

  const handleConsolidateMemories = useCallback(() => {
    if (!activeEndpoint || activeEndpoint.apiMode === 'image-generation') {
      const textEp = endpoints.find(
        (ep) =>
          ep.apiMode !== 'image-generation' &&
          Boolean(ep.url.trim()) &&
          !ep.url.includes('your-ngrok-url')
      );
      if (!textEp) {
        addToast('error', 'Configure a live text model endpoint first to refine memories.');
        return;
      }
      void runMemoryConsolidation(
        textEp,
        textEp.defaultModel || textEp.discoveredModels[0] || ''
      );
      return;
    }
    void runMemoryConsolidation(
      activeEndpoint,
      activeModelId || activeEndpoint.defaultModel || ''
    );
  }, [activeEndpoint, activeModelId, endpoints, runMemoryConsolidation, addToast]);

  const handleUpdateMemory = (memory: MemoryItem) => {
    setMemories((prev) => prev.map((m) => (m.id === memory.id ? memory : m)));
    if (supabaseEnabled && authUser?.id) {
      void pushMemoriesToSupabase(supabaseConfig, authUser.id, [memory]).catch(() => {});
    }
  };

  const handleDeleteMemory = (id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
    if (supabaseEnabled && authUser?.id) {
      void deleteMemoryFromSupabase(supabaseConfig, authUser.id, id).catch(() => {});
    }
  };

  const handleLoadMachiavelliPrompt = useCallback(async (): Promise<void> => {
    if (!supabaseEnabled || !authUser?.id) return;
    const res = await fetchPersonaPromptFromSupabase(
      supabaseConfig,
      MACHIAVELLI_PERSONA_ID,
      authUser.id
    );
    if (!res.ok) return;
    machiavelliLoadedRef.current = true;
    setPersonas((prev) =>
      prev.map((p) =>
        p.id === MACHIAVELLI_PERSONA_ID ? { ...p, systemPrompt: res.systemPrompt } : p
      )
    );
  }, [supabaseEnabled, supabaseConfig, authUser?.id]);

  const handleSelectPersona = (persona: PersonaProfile) => {
    setActivePersonaId(persona.id);
    if (persona.id === 'persona-default') {
      const mode = isValidThinkingMode(agentSettings.thinkingMode)
        ? agentSettings.thinkingMode
        : DEFAULT_THINKING_MODE;
      const cfg = THINKING_MODE_CONFIGS[mode];
      setAgentSettings((prev) => ({
        ...prev,
        temperature: prev.manualTemperature ?? cfg.temperature,
      }));
    } else {
      setAgentSettings((prev) => ({ ...prev, temperature: persona.temperature }));
    }
    if (activeChatId) {
      setChats((prev) =>
        prev.map((c) => {
          if (c.id !== activeChatId) return c;
          const updated = { ...c, personaId: persona.id };
          syncChatAsync(updated);
          return updated;
        })
      );
    }
    if (persona.id === MACHIAVELLI_PERSONA_ID && supabaseEnabled) {
      void handleLoadMachiavelliPrompt();
    }
    addToast('info', `Persona: ${persona.name}`);
  };

  const handleCycleThinkingMode = useCallback(() => {
    setAgentSettings((prev) => {
      const current = isValidThinkingMode(prev.thinkingMode)
        ? prev.thinkingMode
        : DEFAULT_THINKING_MODE;
      const nextMode = cycleThinkingMode(current);
      const cfg = THINKING_MODE_CONFIGS[nextMode];
      return {
        ...prev,
        thinkingMode: nextMode,
        enableThinking: cfg.enableThinking,
        temperature: prev.manualTemperature ?? cfg.temperature,
        topP: prev.manualTopP ?? cfg.topP,
      };
    });
  }, []);

  const handleToggleLiveSearch = useCallback(() => {
    setAgentSettings((prev) => {
      const next = !prev.liveSearchEnabled;
      addToast(
        'info',
        next
          ? 'Live Search ON (GitHub, Hugging Face, Wikipedia, Reddit & Web)'
          : 'Live Search OFF'
      );
      return { ...prev, liveSearchEnabled: next };
    });
  }, [addToast]);

  const handleCreatePersona = (data: Omit<PersonaProfile, 'id'>) => {
    const persona: PersonaProfile = { ...data, id: createId('persona') };
    setPersonas((prev) => [...prev, persona]);
    setActivePersonaId(persona.id);
    setAgentSettings((prev) => ({ ...prev, temperature: persona.temperature }));
    if (supabaseEnabled && authUser?.id) {
      void pushPersonasToSupabase(supabaseConfig, authUser.id, [persona]).catch(() => {});
    }
    addToast('success', `Created persona "${persona.name}".`);
  };

  const handleDeletePersona = (personaId: string) => {
    setPersonas((prev) => prev.filter((p) => p.id !== personaId));
    if (activePersonaId === personaId) setActivePersonaId('persona-default');
    if (supabaseEnabled && authUser?.id) {
      void deletePersonaFromSupabase(supabaseConfig, authUser.id, personaId).catch(() => {});
    }
  };

  const handleAddSlashCommand = (data: Omit<SlashCommand, 'id'>) => {
    const cmd: SlashCommand = { ...data, id: createId('cmd') };
    setSlashCommands((prev) => [...prev, cmd]);
    if (supabaseEnabled && authUser?.id) {
      void pushSlashCommandsToSupabase(supabaseConfig, authUser.id, [cmd]).catch(() => {});
    }
    addToast('success', `Added command ${cmd.trigger}`);
  };

  const handleDeleteSlashCommand = (id: string) => {
    setSlashCommands((prev) => prev.filter((c) => c.id !== id));
    if (supabaseEnabled && authUser?.id) {
      void deleteSlashCommandFromSupabase(supabaseConfig, authUser.id, id).catch(() => {});
    }
  };

  const handleSignOut = async () => {
    const departingUserId = authUser?.id ?? null;
    stopAllStreaming();
    setSettingsOpen(false);
    setOnboardingOpen(false);
    await signOutFromSupabase(supabaseConfig);
    clearLocalUserData(departingUserId);
    await clearUserGeneratedImages(departingUserId);
    resetInMemoryUserState();
    setInitialAuthError(null);
    setInitialAuthNotice(null);
    setIsPasswordRecovery(false);
    setAuthUser(null);
    addToast('info', 'Signed out cleanly.');
  };

  const handleUpdateLicense = useCallback(
    (updater: (prev: LicenseState) => LicenseState) => {
      const prev = licenseRef.current;
      const nextRaw = updater(prev);
      const next: LicenseState = {
        ...nextRaw,
        updatedAt: Date.now(),
      };
      licenseRef.current = next;
      setLicense(next);
      if (canPersistLocally) {
        saveLicenseState(next, activeUserId);
      }
      if (supabaseEnabled && authUser?.id && prev.unlocked !== next.unlocked) {
        void pushLicenseToSupabase(supabaseConfig, authUser.id, next).catch(() => {});
      }
    },
    [canPersistLocally, activeUserId, supabaseEnabled, supabaseConfig, authUser?.id]
  );

  const handleTogglePaymentMode = useCallback(
    (mode: PaymentMode) => {
      handleUpdateLicense((prev) => ({ ...prev, paymentMode: mode }));
    },
    [handleUpdateLicense]
  );

  const handlePaymentSuccess = useCallback(
    (record: LicenseReceiptRecord) => {
      const now = Date.now();
      const prev = licenseRef.current;
      const nextLicense: LicenseState = {
        ...prev,
        unlocked: true,
        licenseId: record.licenseId,
        unlockedAt: record.createdAt || now,
        activeReceipt: record,
        attempts: [record, ...prev.attempts.filter((a) => a.id !== record.id)].slice(0, 25),
        updatedAt: now,
      };
      licenseRef.current = nextLicense;
      setLicense(nextLicense);
      if (canPersistLocally) {
        saveLicenseState(nextLicense, activeUserId);
      }
      if (supabaseEnabled && authUser?.id) {
        void pushLicenseToSupabase(supabaseConfig, authUser.id, nextLicense).then((res) => {
          if (!res.ok) {
            addToast(
              'error',
              `License unlocked on this device, but cloud backup failed: ${res.error}`
            );
          }
        });
      }
      addToast(
        'success',
        `Lifetime Access Unlocked! License ID: ${record.licenseId}`
      );
    },
    [addToast, canPersistLocally, supabaseEnabled, supabaseConfig, authUser?.id]
  );

  const handlePaymentFailed = useCallback(
    (record: LicenseReceiptRecord) => {
      handleUpdateLicense((prev) => ({
        ...prev,
        attempts: [record, ...prev.attempts],
      }));
      addToast('error', record.failureReason || 'Payment failed. Please retry.');
    },
    [addToast, handleUpdateLicense]
  );

  const handleLaunchKaggleWizard = useCallback(() => {
    setCheckoutOpen(false);
    setPricingOpen(false);
    setKaggleWizardOpen(true);
  }, []);

  const handleCompleteOnboardingWithEndpoint = (endpoint: CustomEndpoint) => {
    handleSaveEndpoint(endpoint);
    setOnboardingCompleted(true);
    setOnboardingOpen(false);
    if (supabaseEnabled && authUser?.id) {
      void pushUserSettingsToSupabase(supabaseConfig, authUser.id, {
        agentSettings,
        appearance,
        toolSettings,
        securitySettings,
        onboardingCompleted: true,
      }).catch(() => {});
    }
    addToast('success', `Connected "${endpoint.name}" — ready to chat!`);
  };

  const handleSkipOnboarding = () => {
    setOnboardingCompleted(true);
    setOnboardingOpen(false);
    if (supabaseEnabled && authUser?.id) {
      void pushUserSettingsToSupabase(supabaseConfig, authUser.id, {
        agentSettings,
        appearance,
        toolSettings,
        securitySettings,
        onboardingCompleted: true,
      }).catch(() => {});
    }
  };

  const handleImportBackup = (data: BackupPayload) => {
    // Strip share metadata from imported backups so they never claim another user's public share link
    const sanitizedChats = data.chats.map(({ shareId: _s, isPublic: _p, ...rest }) => ({
      ...rest,
      shareId: null,
      isPublic: false,
    }));
    setEndpoints(data.endpoints);
    setChats(sanitizedChats);
    if (data.folders) setFolders(data.folders);
    if (data.memories) setMemories(data.memories);
    if (data.personas) {
      setPersonas(mergeWithBuiltinPersonas(data.personas, { preservePrivatePrompt: false }));
    }
    if (data.slashCommands) setSlashCommands(data.slashCommands);
    setAgentSettings(normalizeAgentSettings(data.agentSettings));
    setAppearance(data.appearance);
    if (data.toolSettings) setToolSettings(data.toolSettings);
    setActiveChatId(sanitizedChats[0]?.id ?? null);
    const nextEp = data.endpoints.find((e) => e.useForNewChats) ?? data.endpoints[0];
    if (nextEp) {
      setSelectedEndpointId(nextEp.id);
      setSelectedModelId(nextEp.defaultModel || '');
    }
  };

  const isBusy = Boolean(streamingMessageId) || isRedesigning;

  // Public Read-Only Shared Chat View (/share/:shareId — zero login required)
  if (sharedChatId) {
    return (
      <SharedChatView
        shareId={sharedChatId}
        supabaseConfig={supabaseConfig}
        onNavigateHome={() => {
          window.history.pushState({}, '', '/');
          setCurrentPath('/');
        }}
      />
    );
  }

  // Supabase Auth Session Gate (strict multi-user isolation)
  if (supabaseEnabled && authLoading) {
    return (
      <div className="min-h-dvh w-full bg-[#131314] text-[#E3E3E3] flex flex-col items-center justify-center gap-3">
        <SparkleIcon className="w-8 h-8" />
        <div className="inline-flex items-center gap-2 text-xs text-[#9AA0A6]">
          <Loader2 className="w-4 h-4 animate-spin text-[#4285F4]" />
          <span>Loading your workspace...</span>
        </div>
      </div>
    );
  }

  if (supabaseEnabled && isPasswordRecovery) {
    return (
      <AuthScreen
        supabaseConfig={supabaseConfig}
        initialMode="recovery"
        initialError={initialAuthError}
        initialNotice={initialAuthNotice}
        onAuthenticated={(user) => {
          setIsPasswordRecovery(false);
          setInitialAuthError(null);
          setInitialAuthNotice(null);
          setAuthUser(user);
          setAuthLoading(false);
        }}
        onPasswordRecovered={(user) => {
          setIsPasswordRecovery(false);
          setInitialAuthError(null);
          setInitialAuthNotice(null);
          if (user) {
            setAuthUser(user);
            addToast('success', 'Password updated successfully.');
          } else {
            setInitialAuthNotice('Password updated! Please sign in with your new password.');
            setAuthUser(null);
          }
          setAuthLoading(false);
        }}
      />
    );
  }

  if (supabaseEnabled && !authUser) {
    return (
      <AuthScreen
        supabaseConfig={supabaseConfig}
        initialError={initialAuthError}
        initialNotice={initialAuthNotice}
        onAuthenticated={(user) => {
          setInitialAuthError(null);
          setInitialAuthNotice(null);
          setAuthUser((prev) =>
            prev?.id === user.id && prev?.email === user.email ? prev : user
          );
          setAuthLoading(false);
        }}
      />
    );
  }

  // Full-screen PIN Lock gate when enabled
  if (isLocked && securitySettings.pinEnabled && securitySettings.pinHash) {
    return (
      <PinLockScreen
        pinHash={securitySettings.pinHash}
        pinSalt={securitySettings.pinSalt}
        onUnlock={() => setIsLocked(false)}
      />
    );
  }

  return (
    <div className="h-[100dvh] w-full flex overflow-hidden bg-white dark:bg-[#131314] text-[#1F1F1F] dark:text-[#E3E3E3]">
      {/* Collapsible Left Sidebar with Folders, Pinning, Share Links & Account Sign Out */}
      <Sidebar
        chats={chats}
        folders={folders}
        activeChatId={activeChatId}
        streamingChatIds={streamingChatIds}
        activeEndpoint={activeEndpoint}
        authUser={authUser}
        licenseUnlocked={license.unlocked}
        desktopCollapsed={desktopSidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onToggleDesktopCollapse={() => setDesktopSidebarCollapsed((prev) => !prev)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onNewChat={handleNewChat}
        onSelectChat={(id) => {
          setPendingPreview(null);
          setActiveChatId(id);
          isNearBottomRef.current = true;
          setShowJumpToBottom(false);
        }}
        onRenameChat={handleRenameChat}
        onDeleteChat={handleDeleteChat}
        onTogglePinChat={handleTogglePinChat}
        onToggleShareChat={(id) => void handleToggleShareChat(id)}
        onCopyShareLink={(chat) => void handleCopyShareLink(chat)}
        onMoveChatToFolder={handleMoveChatToFolder}
        onCreateFolder={handleCreateFolder}
        onDeleteFolder={handleDeleteFolder}
        onOpenKaggleWizard={() => setKaggleWizardOpen(true)}
        onOpenLicenseModal={() => setPricingOpen(true)}
        onOpenSettings={() => {
          setSettingsTab('endpoints');
          setSettingsOpenMobileMenu(true);
          setSettingsOpen(true);
        }}
        onSignOut={() => void handleSignOut()}
      />

      {/* Main Chat Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full relative">
        <TopHeader
          endpoints={endpoints}
          activeEndpoint={activeEndpoint}
          activeModelId={activeModelId}
          licenseUnlocked={license.unlocked}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onSelectEndpointAndModel={handleSelectEndpointAndModel}
          onOpenLicenseModal={() => setPricingOpen(true)}
          onOpenSettings={() => {
            setSettingsTab('endpoints');
            setSettingsOpenMobileMenu(false);
            setSettingsOpen(true);
          }}
        />

        {/* Scrollable Chat Viewport or Empty State */}
        <main
          ref={scrollContainerRef}
          onScroll={handleFeedScroll}
          onWheel={handleFeedWheel}
          onTouchStart={handleFeedTouchStart}
          onTouchMove={handleFeedTouchMove}
          onTouchEnd={handleFeedTouchEnd}
          className="flex-1 overflow-y-auto flex flex-col"
        >
          {!activeChat || activeChat.messages.length === 0 ? (
            <EmptyState
              activeEndpoint={activeEndpoint}
              onSelectPrompt={(prompt) => void handleSendMessage(prompt)}
              onOpenQuickUrl={() => setQuickUrlOpen(true)}
            />
          ) : (
            <div className="max-w-[780px] w-full mx-auto px-4 sm:px-6 pt-3 pb-8">
              {activeChat.compactedSummary && (
                <div className="mb-4 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/60 dark:bg-[#1E1F20]/70 px-3.5 py-2.5 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                  <span className="font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                    Compacted Conversation Recap:
                  </span>{' '}
                  <span className="whitespace-pre-wrap">{activeChat.compactedSummary}</span>
                </div>
              )}

              {activeChat.messages.map((msg) => (
                <MessageItem
                  key={msg.id}
                  message={msg}
                  isStreaming={streamingMessageId === msg.id}
                  compactMode={appearance.compactMode}
                  onCopy={handleCopyText}
                  onEditUserMessage={handleEditUserMessage}
                  onRetryError={handleRetryError}
                  onForkFromMessage={handleForkFromMessage}
                  onPreviewArtifact={setActiveArtifact}
                  onOpenQuickUrl={() => setQuickUrlOpen(true)}
                  onStopStreaming={() => activeChat && handleStopStreaming(activeChat.id)}
                />
              ))}
            </div>
          )}
        </main>

        {/* Bottom Composer Wrapper + Floating Jump-to-Bottom Button */}
        <div className="relative shrink-0">
          <AnimatePresence>
            {showJumpToBottom && activeChat && activeChat.messages.length > 0 && (
              <motion.button
                type="button"
                initial={{ opacity: 0, y: 8, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.92 }}
                transition={{ duration: 0.14 }}
                onClick={handleJumpToBottom}
                aria-label="Jump to bottom"
                title="Jump to bottom"
                className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 z-30 w-9 h-9 rounded-full bg-white dark:bg-[#282A2C] hover:bg-[#F0F4F9] dark:hover:bg-[#333537] text-[#1F1F1F] dark:text-[#E3E3E3] border border-[#DDE3EA] dark:border-[#444746] shadow-lg flex items-center justify-center transition-colors cursor-pointer"
              >
                <ArrowDown className="w-4 h-4" />
              </motion.button>
            )}
          </AnimatePresence>

          <Composer
            value={inputValue}
            onChange={setInputValue}
            onSend={(text, atts) => void handleSendMessage(text, undefined, atts)}
            onStop={() => handleStopStreaming(activeRunKey)}
            isBusy={isBusy}
            isRedesigning={isRedesigning}
            agentSettings={agentSettings}
            onCycleThinkingMode={handleCycleThinkingMode}
            onToggleLiveSearch={handleToggleLiveSearch}
            onSetAgentMode={(enabled: boolean, mode?: AgentModeType) => {
              if (enabled && !license.unlocked) {
                addToast(
                  'info',
                  'Unlock Lumina Lifetime Access (₹159 one-time) for unlimited Agent Mode.'
                );
                setPricingOpen(true);
                return;
              }
              setAgentSettings((prev) => {
                const nextMode = mode ?? prev.mode;
                addToast(
                  'info',
                  enabled
                    ? `Agent Mode ON (${
                        nextMode === 'autonomous-loop'
                          ? 'Autonomous Loop'
                          : prev.executionMode === 'auto-send'
                            ? 'Prompt Optimizer'
                            : 'Prompt Optimizer · Preview'
                      })`
                    : 'Agent Mode OFF'
                );
                return { ...prev, enabled, mode: nextMode };
              });
            }}
            personas={personas}
            activePersonaId={currentPersonaId}
            onSelectPersona={handleSelectPersona}
            onCreatePersona={handleCreatePersona}
            onDeletePersona={handleDeletePersona}
            onOpenMarketplace={() => {
              setSettingsTab('marketplace');
              setSettingsOpenMobileMenu(false);
              setSettingsOpen(true);
            }}
            slashCommands={slashCommands}
            estimatedTokens={estimatedTokens}
            contextWindow={contextWindow}
            canCompact={Boolean(activeChat && activeChat.messages.length >= 4)}
            isCompacting={isCompacting}
            onCompactChat={() => void handleCompactChat()}
            pendingPreview={pendingPreview}
            onApprovePreview={handleApprovePreview}
            onCancelPreview={() => setPendingPreview(null)}
            onToast={addToast}
          />
        </div>
      </div>

      {/* Live HTML / SVG / Mermaid Artifact Canvas Panel */}
      <CanvasPreviewPanel
        artifact={activeArtifact}
        isDark={appearance.theme === 'dark'}
        onClose={() => setActiveArtifact(null)}
      />

      {/* Quick 1-Tap Mobile/Desktop Ngrok URL Updater (for error banners & empty state) */}
      <QuickUrlPopover
        open={quickUrlOpen}
        endpoint={activeEndpoint}
        licenseUnlocked={license.unlocked}
        onClose={() => setQuickUrlOpen(false)}
        onUpdateEndpoint={handleSaveEndpoint}
        onRequestUnlock={() => {
          setQuickUrlOpen(false);
          setPricingOpen(true);
        }}
        onOpenFullSettings={() => {
          setSettingsTab('endpoints');
          setSettingsOpenMobileMenu(false);
          setSettingsOpen(true);
        }}
        onToast={addToast}
      />

      {/* First-Time User Onboarding Wizard */}
      <OnboardingWizardModal
        open={onboardingOpen}
        onCompleteWithEndpoint={handleCompleteOnboardingWithEndpoint}
        onSkip={handleSkipOnboarding}
      />

      {/* ChatGPT Web-Style Full-Screen Settings Overlay */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        openMobileMenu={settingsOpenMobileMenu}
        endpoints={endpoints}
        activeEndpointId={activeEndpoint?.id ?? ''}
        lastSuccessAt={lastSuccessAt}
        chats={chats}
        folders={folders}
        memories={memories}
        personas={personas}
        activePersonaId={currentPersonaId}
        slashCommands={slashCommands}
        agentSettings={agentSettings}
        appearance={appearance}
        securitySettings={securitySettings}
        supabaseConfig={supabaseConfig}
        authUser={authUser}
        usageStats={usageStats}
        license={license}
        onClose={() => setSettingsOpen(false)}
        onOpenLicenseModal={() => setPricingOpen(true)}
        onOpenKaggleWizard={() => {
          setSettingsOpen(false);
          setKaggleWizardOpen(true);
        }}
        onUpdateLicense={handleUpdateLicense}
        onSaveEndpoint={handleSaveEndpoint}
        onDeleteEndpoint={handleDeleteEndpoint}
        onRestoreDefaultModels={handleRestoreDefaultModels}
        onSelectEndpoint={(epId) => {
          const ep = endpoints.find((e) => e.id === epId);
          if (ep) {
            handleSelectEndpointAndModel(ep.id, ep.defaultModel || ep.discoveredModels[0] || '');
          }
        }}
        onResetKaggleTimer={() => {
          setLastSuccessAt(Date.now());
          addToast('info', 'Kaggle 40-minute session timer reset.');
        }}
        onUpdateAgentSettings={setAgentSettings}
        onUpdateAppearance={setAppearance}
        onSelectPersona={handleSelectPersona}
        onCreatePersona={handleCreatePersona}
        onDeletePersona={handleDeletePersona}
        onAddMemory={handleAddMemory}
        onUpdateMemory={handleUpdateMemory}
        onDeleteMemory={handleDeleteMemory}
        isConsolidatingMemories={isConsolidatingMemories}
        onConsolidateMemories={handleConsolidateMemories}
        onAddSlashCommand={handleAddSlashCommand}
        onDeleteSlashCommand={handleDeleteSlashCommand}
        onUpdateSecuritySettings={setSecuritySettings}
        onLockNow={() => setIsLocked(true)}
        onImportBackup={handleImportBackup}
        onClearHistory={() => {
          stopAllStreaming();
          setChats([]);
          setActiveChatId(null);
          void clearUserGeneratedImages(activeUserId);
        }}
        onToast={addToast}
      />

      {/* One-Time Lifetime Access Plan Modal (INR ₹159) */}
      <PricingModal
        open={pricingOpen}
        license={license}
        onClose={() => setPricingOpen(false)}
        onProceedToCheckout={() => {
          setPricingOpen(false);
          setCheckoutOpen(true);
        }}
        onTogglePaymentMode={handleTogglePaymentMode}
        onOpenLicenseReceipt={() => {
          setPricingOpen(false);
          setSettingsTab('license');
          setSettingsOpenMobileMenu(false);
          setSettingsOpen(true);
        }}
        onOpenKaggleWizard={handleLaunchKaggleWizard}
      />

      {/* Indian-Only (INR ₹) Checkout Window */}
      <IndianCheckoutModal
        open={checkoutOpen}
        paymentMode={license.paymentMode}
        backendUrl={license.backendUrl}
        authUser={authUser}
        onClose={() => setCheckoutOpen(false)}
        onBackToPlan={() => {
          setCheckoutOpen(false);
          setPricingOpen(true);
        }}
        onTogglePaymentMode={handleTogglePaymentMode}
        onPaymentSuccess={handlePaymentSuccess}
        onPaymentFailed={handlePaymentFailed}
        onLaunchKaggleWizard={handleLaunchKaggleWizard}
      />

      {/* Post-Payment Guided Kaggle BYOE (Unlimited Free GPU) Setup Wizard */}
      <KaggleByoeWizardModal
        open={kaggleWizardOpen}
        unlocked={license.unlocked}
        licenseId={license.licenseId}
        endpoints={endpoints}
        onClose={() => setKaggleWizardOpen(false)}
        onSaveEndpoint={handleSaveEndpoint}
        onRequestUnlock={() => {
          setKaggleWizardOpen(false);
          setCheckoutOpen(true);
        }}
        onToast={addToast}
      />

      {/* Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
