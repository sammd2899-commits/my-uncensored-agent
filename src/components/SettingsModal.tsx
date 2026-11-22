import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Brain,
  Database,
  Download,
  Gauge,
  Lock,
  MessageSquarePlus,
  Moon,
  Palette,
  RotateCcw,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Store,
  Sun,
  Terminal,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AgentModeSettings,
  AppearanceSettings,
  AuthUserProfile,
  BackupPayload,
  ChatFolder,
  ChatSession,
  CustomEndpoint,
  MemoryItem,
  PersonaProfile,
  SecuritySettings,
  SettingsTab,
  SlashCommand,
  SupabaseConfig,
  UsageStats,
} from '../types';
import {
  DEFAULT_AGENT_SYSTEM_PROMPT,
  parseBackupJson,
  serializeBackup,
} from '../utils/storage';
import {
  decryptBackupJson,
  encryptBackupJson,
  isEncryptedBackup,
} from '../utils/cryptoUtils';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { CustomEndpointsPanel } from './CustomEndpointsPanel';
import {
  MemoryPanel,
  ModelParametersPanel,
  PersonasPanel,
  SecurityPanel,
  SlashCommandsPanel,
} from './SettingsTabsExtra';
import {
  FeedbackPanel,
  MarketplacePanel,
  UsageSpeedPanel,
} from './SettingsTabsMultiUser';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  endpoints: CustomEndpoint[];
  activeEndpointId: string;
  lastSuccessAt: number | null;
  chats: ChatSession[];
  folders: ChatFolder[];
  memories: MemoryItem[];
  personas: PersonaProfile[];
  activePersonaId: string;
  slashCommands: SlashCommand[];
  agentSettings: AgentModeSettings;
  appearance: AppearanceSettings;
  securitySettings: SecuritySettings;
  supabaseConfig: SupabaseConfig;
  authUser: AuthUserProfile | null;
  usageStats: UsageStats;
  onClose: () => void;
  onSaveEndpoint: (endpoint: CustomEndpoint) => void;
  onDeleteEndpoint: (endpointId: string) => void;
  onSelectEndpoint: (endpointId: string) => void;
  onResetKaggleTimer: () => void;
  onUpdateAgentSettings: (next: AgentModeSettings) => void;
  onUpdateAppearance: (next: AppearanceSettings) => void;
  onSelectPersona: (persona: PersonaProfile) => void;
  onCreatePersona: (persona: Omit<PersonaProfile, 'id'>) => void;
  onDeletePersona: (personaId: string) => void;
  onAddMemory: (content: string, category: string) => void;
  onUpdateMemory: (memory: MemoryItem) => void;
  onDeleteMemory: (id: string) => void;
  onAddSlashCommand: (cmd: Omit<SlashCommand, 'id'>) => void;
  onDeleteSlashCommand: (id: string) => void;
  onUpdateSecuritySettings: (next: SecuritySettings) => void;
  onLockNow: () => void;
  onImportBackup: (data: BackupPayload) => void;
  onClearHistory: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const NAV_ITEMS: Array<{
  id: SettingsTab;
  group?: string;
  label: string;
  icon: typeof Server;
}> = [
  { id: 'endpoints', group: 'Providers', label: 'Custom Endpoints', icon: Server },
  { id: 'parameters', group: 'Intelligence', label: 'Model Parameters', icon: SlidersHorizontal },
  { id: 'agent', label: 'Agent Mode', icon: Wand2 },
  { id: 'personas', label: 'Personas', icon: Sparkles },
  { id: 'marketplace', label: 'Persona Marketplace', icon: Store },
  { id: 'memory', label: 'Memory & Context', icon: Brain },
  { id: 'commands', label: 'Slash Commands', icon: Terminal },
  { id: 'usage', group: 'Workspace', label: 'Usage & Speed', icon: Gauge },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'security', label: 'Security', icon: ShieldCheck },
  { id: 'data', label: 'Data & Backup', icon: Database },
  { id: 'feedback', label: 'Send Feedback', icon: MessageSquarePlus },
];

export function SettingsModal({
  open,
  initialTab = 'endpoints',
  endpoints,
  activeEndpointId,
  lastSuccessAt,
  chats,
  folders,
  memories,
  personas,
  activePersonaId,
  slashCommands,
  agentSettings,
  appearance,
  securitySettings,
  supabaseConfig,
  authUser,
  usageStats,
  onClose,
  onSaveEndpoint,
  onDeleteEndpoint,
  onSelectEndpoint,
  onResetKaggleTimer,
  onUpdateAgentSettings,
  onUpdateAppearance,
  onSelectPersona,
  onCreatePersona,
  onDeletePersona,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onAddSlashCommand,
  onDeleteSlashCommand,
  onUpdateSecuritySettings,
  onLockNow,
  onImportBackup,
  onClearHistory,
  onToast,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [confirmClear, setConfirmClear] = useState(false);
  const [backupPassword, setBackupPassword] = useState('');
  const [pendingEncryptedImport, setPendingEncryptedImport] = useState<string | null>(null);
  const [decryptPassword, setDecryptPassword] = useState('');
  const [showIosInstallTip, setShowIosInstallTip] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setConfirmClear(false);
      setPendingEncryptedImport(null);
      setDecryptPassword('');
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  const handleExport = async () => {
    const plainJson = serializeBackup({
      endpoints,
      chats,
      folders,
      memories,
      personas,
      slashCommands,
      agentSettings,
      appearance,
    });

    let finalPayload = plainJson;
    let suffix = '';
    if (backupPassword.trim()) {
      finalPayload = await encryptBackupJson(plainJson, backupPassword.trim());
      suffix = '-encrypted';
    }

    const blob = new Blob([finalPayload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumina-backup${suffix}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(
      'success',
      backupPassword.trim()
        ? 'Exported AES-GCM encrypted backup.'
        : 'Exported endpoints, memories, and chats as JSON.'
    );
  };

  const applyParsedBackup = (rawJson: string) => {
    const parsed = parseBackupJson(rawJson);
    if (!parsed.ok) {
      onToast('error', parsed.error);
      return;
    }
    onImportBackup(parsed.data);
    onToast(
      'success',
      `Imported ${parsed.data.endpoints.length} endpoint(s) and ${parsed.data.chats.length} chat(s).`
    );
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (isEncryptedBackup(text)) {
        setPendingEncryptedImport(text);
        setDecryptPassword('');
        onToast('info', 'Encrypted backup detected — enter password below to decrypt.');
        return;
      }
      applyParsedBackup(text);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDecryptAndImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEncryptedImport || !decryptPassword.trim()) return;
    try {
      const plain = await decryptBackupJson(pendingEncryptedImport, decryptPassword.trim());
      setPendingEncryptedImport(null);
      setDecryptPassword('');
      applyParsedBackup(plain);
    } catch {
      onToast('error', 'Wrong decryption password or corrupted encrypted backup.');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-modal-title"
            initial={{ opacity: 0, y: 18, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full h-full sm:h-[min(90vh,860px)] sm:max-w-5xl sm:rounded-3xl bg-white dark:bg-[#1E1F20] border-0 sm:border border-[#DDE3EA] dark:border-[#333537] shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Modal Top Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[#DDE3EA] dark:border-[#333537] shrink-0">
              <h2
                id="settings-modal-title"
                className="text-base font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]"
              >
                Settings
              </h2>
              <div className="flex items-center gap-2">
                {!isInstalled && isInstallable && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await install();
                      if (ok) onToast('success', 'Lumina installed on your device!');
                    }}
                    className="h-8 px-3 rounded-full bg-[#1A73E8]/12 hover:bg-[#1A73E8]/20 border border-[#4285F4]/35 text-xs font-medium text-[#1A73E8] dark:text-[#8AB4F8] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Install App</span>
                  </button>
                )}
                {!isInstalled && !isInstallable && isIOS && (
                  <button
                    type="button"
                    onClick={() => setShowIosInstallTip((prev) => !prev)}
                    className="h-8 px-3 rounded-full bg-[#F0F4F9] dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <Smartphone className="w-3.5 h-3.5 text-[#4285F4]" />
                    <span>Install App</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close settings"
                  className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {showIosInstallTip && !isInstalled && (
              <div className="px-5 py-2.5 bg-[#1A73E8]/10 border-b border-[#4285F4]/25 flex items-center justify-between gap-3 text-xs text-[#1F1F1F] dark:text-[#E3E3E3]">
                <span>
                  On iOS Safari, tap <strong>Share</strong> then <strong>Add to Home Screen</strong> to install Lumina.
                </span>
                <button
                  type="button"
                  onClick={() => setShowIosInstallTip(false)}
                  className="text-[#1A73E8] dark:text-[#8AB4F8] font-medium shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Body: Left Hermes Rail + Right Content Area */}
            <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
              <nav
                aria-label="Settings sections"
                className="md:w-60 shrink-0 border-b md:border-b-0 md:border-r border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/60 dark:bg-[#131314]/50 p-2 md:p-3 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto"
              >
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <div key={item.id} className="shrink-0">
                      {item.group && (
                        <div className="hidden md:block px-3 pt-2 pb-1 text-[11px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                          {item.group}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveTab(item.id)}
                        aria-current={active ? 'page' : undefined}
                        className={`w-full flex items-center gap-2.5 h-9 px-3 rounded-xl text-xs sm:text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#D3E3FD] dark:bg-[#282A2C] text-[#041E49] dark:text-[#E3E3E3]'
                            : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#1E1F20]'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    </div>
                  );
                })}
              </nav>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {activeTab === 'endpoints' && (
                  <CustomEndpointsPanel
                    endpoints={endpoints}
                    activeEndpointId={activeEndpointId}
                    kaggleTimerEnabled={agentSettings.kaggleTimerEnabled}
                    lastSuccessAt={lastSuccessAt}
                    onToggleKaggleTimer={(kaggleTimerEnabled) =>
                      onUpdateAgentSettings({ ...agentSettings, kaggleTimerEnabled })
                    }
                    onResetKaggleTimer={onResetKaggleTimer}
                    onSaveEndpoint={onSaveEndpoint}
                    onDeleteEndpoint={onDeleteEndpoint}
                    onSelectEndpoint={onSelectEndpoint}
                    onToast={onToast}
                  />
                )}

                {activeTab === 'parameters' && (
                  <ModelParametersPanel
                    agentSettings={agentSettings}
                    onUpdateAgentSettings={onUpdateAgentSettings}
                    onToast={onToast}
                  />
                )}

                {activeTab === 'memory' && (
                  <MemoryPanel
                    memories={memories}
                    autoSaveMemories={agentSettings.autoSaveMemories}
                    onToggleAutoSave={(autoSaveMemories) =>
                      onUpdateAgentSettings({ ...agentSettings, autoSaveMemories })
                    }
                    onAddMemory={onAddMemory}
                    onUpdateMemory={onUpdateMemory}
                    onDeleteMemory={onDeleteMemory}
                  />
                )}

                {activeTab === 'personas' && (
                  <PersonasPanel
                    personas={personas}
                    activePersonaId={activePersonaId}
                    onSelectPersona={onSelectPersona}
                    onCreatePersona={onCreatePersona}
                    onDeletePersona={onDeletePersona}
                  />
                )}

                {activeTab === 'marketplace' && (
                  <MarketplacePanel
                    supabaseConfig={supabaseConfig}
                    authUser={authUser}
                    existingPersonaNames={personas.map((p) => p.name)}
                    onImportPersona={onCreatePersona}
                    onToast={onToast}
                  />
                )}

                {activeTab === 'commands' && (
                  <SlashCommandsPanel
                    commands={slashCommands}
                    onAddCommand={onAddSlashCommand}
                    onDeleteCommand={onDeleteSlashCommand}
                  />
                )}

                {activeTab === 'usage' && <UsageSpeedPanel stats={usageStats} />}

                {activeTab === 'feedback' && (
                  <FeedbackPanel
                    supabaseConfig={supabaseConfig}
                    authUser={authUser}
                    onToast={onToast}
                  />
                )}

                {activeTab === 'security' && (
                  <SecurityPanel
                    security={securitySettings}
                    onUpdateSecurity={onUpdateSecuritySettings}
                    onLockNow={() => {
                      onClose();
                      onLockNow();
                    }}
                    onToast={onToast}
                  />
                )}

                {activeTab === 'agent' && (
                  <div className="space-y-6 max-w-2xl">
                    <div>
                      <h3 className="text-base font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                        Agent Mode — Optimizer & Autonomous Loop
                      </h3>
                      <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                        Choose between fast 2-step Prompt Optimization or a multi-step Plan → Execute → Synthesize Autonomous Agent Loop.
                      </p>
                    </div>

                    {/* Agent Mode Strategy */}
                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                        Agent Strategy
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAgentSettings({ ...agentSettings, mode: 'prompt-optimizer' })
                          }
                          className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                            agentSettings.mode === 'prompt-optimizer'
                              ? 'border-[#9B72CB] bg-[#9B72CB]/10'
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#131314]/50'
                          }`}
                        >
                          <div className="text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                            Prompt Optimizer
                          </div>
                          <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-1">
                            Rewrites raw prompts concisely, then streams the final answer immediately.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAgentSettings({ ...agentSettings, mode: 'autonomous-loop' })
                          }
                          className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                            agentSettings.mode === 'autonomous-loop'
                              ? 'border-[#9B72CB] bg-[#9B72CB]/10'
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#131314]/50'
                          }`}
                        >
                          <div className="text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                            Autonomous Loop
                          </div>
                          <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-1">
                            Plans 2–4 sequential steps, executes each against your Custom Endpoint, and synthesizes the final reply.
                          </p>
                        </button>
                      </div>
                    </div>

                    {/* Execution Mode Selector */}
                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                        Prompt Optimizer Execution Mode
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAgentSettings({ ...agentSettings, executionMode: 'auto-send' })
                          }
                          className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                            agentSettings.executionMode === 'auto-send'
                              ? 'border-[#4285F4] bg-[#4285F4]/10'
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#131314]/50'
                          }`}
                        >
                          <div className="text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                            Auto-Send
                          </div>
                          <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-1">
                            Automatically redesigns and dispatches the prompt immediately.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAgentSettings({
                              ...agentSettings,
                              executionMode: 'preview-edit',
                            })
                          }
                          className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                            agentSettings.executionMode === 'preview-edit'
                              ? 'border-[#4285F4] bg-[#4285F4]/10'
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#131314]/50'
                          }`}
                        >
                          <div className="text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                            Preview & Edit
                          </div>
                          <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-1">
                            Shows the redesigned prompt above the composer so you can Send, Edit, or Use Original.
                          </p>
                        </button>
                      </div>
                    </div>

                    {/* System Instructions Editor */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="agent-system-prompt"
                          className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]"
                        >
                          Optimizer System Instructions
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateAgentSettings({
                              ...agentSettings,
                              systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPT,
                            });
                            onToast('info', 'Restored default Agent Mode instructions.');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset to Default</span>
                        </button>
                      </div>
                      <textarea
                        id="agent-system-prompt"
                        rows={4}
                        value={agentSettings.systemPrompt}
                        onChange={(e) =>
                          onUpdateAgentSettings({ ...agentSettings, systemPrompt: e.target.value })
                        }
                        className="w-full p-3.5 rounded-2xl bg-[#F0F4F9]/60 dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs sm:text-sm font-mono text-[#1F1F1F] dark:text-[#E3E3E3] leading-relaxed focus:outline-none focus:border-[#4285F4]"
                      />
                    </div>
                  </div>
                )}

                {activeTab === 'appearance' && (
                  <div className="space-y-6 max-w-xl">
                    <div>
                      <h3 className="text-base font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                        Appearance
                      </h3>
                      <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                        Customize theme contrast and chat message density.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                        Theme
                      </span>
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => onUpdateAppearance({ ...appearance, theme: 'dark' })}
                          aria-pressed={appearance.theme === 'dark'}
                          className={`flex items-center gap-3 p-4 rounded-2xl border transition-all cursor-pointer ${
                            appearance.theme === 'dark'
                              ? 'border-[#4285F4] bg-[#4285F4]/10'
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#131314]/50 hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                          }`}
                        >
                          <Moon className="w-4 h-4 text-[#8AB4F8]" />
                          <div className="text-left">
                            <div className="text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                              Dark
                            </div>
                            <div className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                              #131314 canvas
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => onUpdateAppearance({ ...appearance, theme: 'light' })}
                          aria-pressed={appearance.theme === 'light'}
                          className={`flex items-center gap-3 p-4 rounded-2xl border transition-all cursor-pointer ${
                            appearance.theme === 'light'
                              ? 'border-[#4285F4] bg-[#4285F4]/10'
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#131314]/50 hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                          }`}
                        >
                          <Sun className="w-4 h-4 text-amber-500" />
                          <div className="text-left">
                            <div className="text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                              Light
                            </div>
                            <div className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                              Clean daylight
                            </div>
                          </div>
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#131314]/50 cursor-pointer">
                      <div>
                        <div className="text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                          Compact Mode
                        </div>
                        <div className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                          Tighter vertical spacing between messages to fit more on screen.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={appearance.compactMode}
                        onChange={(e) =>
                          onUpdateAppearance({ ...appearance, compactMode: e.target.checked })
                        }
                        className="w-4 h-4 accent-[#1A73E8] cursor-pointer"
                      />
                    </label>
                  </div>
                )}

                {activeTab === 'data' && (
                  <div className="space-y-6 max-w-xl">
                    <div>
                      <h3 className="text-base font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                        Data & Encrypted Backup
                      </h3>
                      <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                        Export or import endpoints, folders, memories, personas, and chats. Add an optional password to encrypt your backup with AES-GCM (Web Crypto API).
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#131314]/50 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5F6368] dark:text-[#9AA0A6] font-mono tabular-nums">
                      <span>Endpoints: {endpoints.length}</span>
                      <span>Chats: {chats.length}</span>
                      <span>Memories: {memories.length}</span>
                    </div>

                    <div className="space-y-2.5">
                      <label
                        htmlFor="backup-enc-password"
                        className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]"
                      >
                        Optional Export Encryption Password (AES-GCM 256-bit)
                      </label>
                      <input
                        id="backup-enc-password"
                        type="password"
                        value={backupPassword}
                        onChange={(e) => setBackupPassword(e.target.value)}
                        placeholder="Leave blank for plain JSON, or enter a password to encrypt"
                        className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleExport()}
                        className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        {backupPassword.trim() ? <Lock className="w-4 h-4" /> : <Download className="w-4 h-4" />}
                        <span>{backupPassword.trim() ? 'Export Encrypted' : 'Export JSON'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="h-10 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        <span>Import Backup</span>
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="application/json,.json"
                        onChange={handleImportFile}
                        className="hidden"
                      />
                    </div>

                    {pendingEncryptedImport && (
                      <form
                        onSubmit={handleDecryptAndImport}
                        className="p-4 rounded-2xl border border-[#4285F4]/40 bg-[#4285F4]/10 space-y-2.5"
                      >
                        <div className="text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                          Enter password to decrypt imported backup
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="password"
                            value={decryptPassword}
                            onChange={(e) => setDecryptPassword(e.target.value)}
                            placeholder="Backup decryption password"
                            autoFocus
                            className="flex-1 h-9 px-3 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs text-[#1F1F1F] dark:text-[#E3E3E3]"
                          />
                          <button
                            type="submit"
                            className="h-9 px-3.5 rounded-xl bg-[#1A73E8] text-white text-xs font-medium cursor-pointer"
                          >
                            Decrypt & Import
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Clear History with inline confirmation */}
                    <div className="pt-4 border-t border-[#DDE3EA] dark:border-[#333537] space-y-3">
                      <div>
                        <div className="text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                          Clear Chat History
                        </div>
                        <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                          Removes all saved conversations while keeping your custom endpoints and memories intact.
                        </p>
                      </div>

                      {confirmClear ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onClearHistory();
                              setConfirmClear(false);
                              onToast('success', 'Cleared all chat history.');
                            }}
                            className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer"
                          >
                            Confirm Clear ({chats.length} chats)
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClear(false)}
                            className="h-9 px-3.5 rounded-xl bg-[#F0F4F9] dark:bg-[#282A2C] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmClear(true)}
                          disabled={chats.length === 0}
                          className="h-10 px-4 rounded-xl border border-rose-500/35 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-sm font-medium inline-flex items-center gap-2 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>Clear History</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
