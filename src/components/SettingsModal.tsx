import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Award,
  Brain,
  Database,
  Download,
  Gauge,
  Lock,
  MessageSquarePlus,
  Moon,
  Palette,
  PanelLeft,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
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
  LicenseState,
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
  PersonasPanel,
  SecurityPanel,
  SlashCommandsPanel,
} from './SettingsTabsExtra';
import {
  FeedbackPanel,
  MarketplacePanel,
  UsageSpeedPanel,
} from './SettingsTabsMultiUser';
import { LicenseReceiptPanel } from './LicenseReceiptPanel';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  openMobileMenu?: boolean;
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
  license: LicenseState;
  onClose: () => void;
  onOpenLicenseModal: () => void;
  onOpenKaggleWizard: () => void;
  onUpdateLicense: (updater: (prev: LicenseState) => LicenseState) => void;
  onSaveEndpoint: (endpoint: CustomEndpoint) => void;
  onDeleteEndpoint: (endpointId: string) => void;
  onRestoreDefaultModels: () => void;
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
  isConsolidatingMemories?: boolean;
  onConsolidateMemories?: () => void;
  onAddSlashCommand: (cmd: Omit<SlashCommand, 'id'>) => void;
  onDeleteSlashCommand: (id: string) => void;
  onUpdateSecuritySettings: (next: SecuritySettings) => void;
  onLockNow: () => void;
  onImportBackup: (data: BackupPayload) => void;
  onClearHistory: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface SettingsNavItem {
  id: SettingsTab;
  label: string;
  icon: typeof Server;
  keywords: string;
}

interface SettingsNavGroup {
  title: string;
  items: SettingsNavItem[];
}

const SETTINGS_NAV_GROUPS: SettingsNavGroup[] = [
  {
    title: 'Workspace',
    items: [
      {
        id: 'endpoints',
        label: 'Custom Endpoints',
        icon: Server,
        keywords: 'api url ngrok kaggle lm studio vllm provider model key timer',
      },
      {
        id: 'agent',
        label: 'Agent Mode',
        icon: Wand2,
        keywords: 'optimizer autonomous loop rewrite preview auto-send instructions thinking reasoning',
      },
      {
        id: 'personas',
        label: 'Personas',
        icon: Sparkles,
        keywords: 'profiles system prompt machiavelli coding assistant',
      },
      {
        id: 'marketplace',
        label: 'Persona Marketplace',
        icon: Store,
        keywords: 'library community browse import publish prompts',
      },
      {
        id: 'commands',
        label: 'Slash Commands',
        icon: Terminal,
        keywords: 'templates shortcuts trigger /',
      },
    ],
  },
  {
    title: 'Personalization',
    items: [
      {
        id: 'memory',
        label: 'Memory & Context',
        icon: Brain,
        keywords: 'persistent facts preferences auto-save',
      },
      {
        id: 'appearance',
        label: 'Appearance',
        icon: Palette,
        keywords: 'theme dark light compact mode density',
      },
      {
        id: 'usage',
        label: 'Usage & Speed',
        icon: Gauge,
        keywords: 'tokens messages speed dashboard stats analytics',
      },
    ],
  },
  {
    title: 'Account & Data',
    items: [
      {
        id: 'license',
        label: 'License & Receipt',
        icon: Award,
        keywords: 'lifetime license receipt invoice payment inr rupees upi razorpay unlock',
      },
      {
        id: 'security',
        label: 'Security (PIN)',
        icon: ShieldCheck,
        keywords: 'pin lock password protection session',
      },
      {
        id: 'data',
        label: 'Data & Backup',
        icon: Database,
        keywords: 'export import json encrypted aes clear history',
      },
      {
        id: 'feedback',
        label: 'Send Feedback',
        icon: MessageSquarePlus,
        keywords: 'bug report feature request support',
      },
    ],
  },
];

const ALL_NAV_ITEMS = SETTINGS_NAV_GROUPS.flatMap((g) => g.items);

export function SettingsModal({
  open,
  initialTab = 'endpoints',
  openMobileMenu = true,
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
  license,
  onClose,
  onOpenLicenseModal,
  onOpenKaggleWizard,
  onUpdateLicense,
  onSaveEndpoint,
  onDeleteEndpoint,
  onRestoreDefaultModels,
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
  isConsolidatingMemories,
  onConsolidateMemories,
  onAddSlashCommand,
  onDeleteSlashCommand,
  onUpdateSecuritySettings,
  onLockNow,
  onImportBackup,
  onClearHistory,
  onToast,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(openMobileMenu);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [backupPassword, setBackupPassword] = useState('');
  const [pendingEncryptedImport, setPendingEncryptedImport] = useState<string | null>(null);
  const [decryptPassword, setDecryptPassword] = useState('');
  const [showIosInstallTip, setShowIosInstallTip] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const contentScrollRef = useRef<HTMLDivElement>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setMobileDrawerOpen(openMobileMenu);
      setSearchQuery('');
      setConfirmClear(false);
      setPendingEncryptedImport(null);
      setDecryptPassword('');
    }
  }, [open, initialTab, openMobileMenu]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mobileDrawerOpen && window.innerWidth < 768) {
          setMobileDrawerOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, mobileDrawerOpen, onClose]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SETTINGS_NAV_GROUPS;
    return SETTINGS_NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          group.title.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q)
      ),
    })).filter((group) => group.items.length > 0);
  }, [searchQuery]);

  const activeNavItem =
    ALL_NAV_ITEMS.find((item) => item.id === activeTab) ?? ALL_NAV_ITEMS[0];

  const handleSelectTab = (tabId: SettingsTab, isMobile: boolean) => {
    setActiveTab(tabId);
    if (isMobile) {
      setMobileDrawerOpen(false);
    }
    contentScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  };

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

  const renderSettingsSidebar = (isMobile: boolean) => (
    <div className="flex flex-col h-full bg-[#F0F4F9] dark:bg-[#1E1F20] text-[#1F1F1F] dark:text-[#E3E3E3] border-r border-[#DDE3EA] dark:border-[#2A2B2D] select-none">
      {/* Top Bar inside Sidebar: Toggle icon + Back to app */}
      <div className="px-3 pt-3 pb-2.5 flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            if (isMobile) {
              setMobileDrawerOpen(false);
            } else {
              setDesktopSidebarOpen((prev) => !prev);
            }
          }}
          aria-label={isMobile ? 'Close settings menu' : 'Collapse settings sidebar'}
          title={isMobile ? 'Close menu' : 'Toggle sidebar'}
          className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] transition-colors cursor-pointer shrink-0"
        >
          <PanelLeft className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onClose}
          className="flex-1 min-h-[42px] px-3 rounded-xl flex items-center gap-2 text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] transition-colors cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4 shrink-0 text-[#5F6368] dark:text-[#9AA0A6]" />
          <span>Back to app</span>
        </button>
      </div>

      {/* Compact Rounded Search Input */}
      <div className="px-3 pb-3 shrink-0">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="w-4 h-4 text-[#5F6368] dark:text-[#9AA0A6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search settings"
            className="w-full h-10 pl-10 pr-8 rounded-full bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368] dark:placeholder:text-[#9AA0A6] focus:outline-none focus:border-[#4285F4]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear settings search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Grouped Vertical Navigation Menu */}
      <nav
        aria-label="Settings sections"
        className="flex-1 overflow-y-auto px-2.5 pb-5 space-y-5"
      >
        {filteredGroups.length === 0 ? (
          <div className="px-3 py-6 text-center space-y-2">
            <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6]">
              No matching sections
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-[0.875rem] font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:underline cursor-pointer"
            >
              Clear search
            </button>
          </div>
        ) : (
          filteredGroups.map((group) => (
            <div key={group.title} className="space-y-1">
              <div className="px-3 pb-1 text-[0.8125rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                {group.title}
              </div>
              <ul className="space-y-0.5" role="list">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectTab(item.id, isMobile)}
                        aria-current={active ? 'page' : undefined}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-[0.9375rem] text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#D3E3FD] dark:bg-[#282A2C] text-[#041E49] dark:text-[#E3E3E3] font-medium'
                            : 'text-[#5F6368] dark:text-[#C4C7C5] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]/65'
                        }`}
                      >
                        <Icon className="w-[18px] h-[18px] shrink-0 opacity-85" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </nav>
    </div>
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-0 z-50 bg-white dark:bg-[#131314] text-[#1F1F1F] dark:text-[#E3E3E3] flex overflow-hidden"
        >
          {/* Desktop Persistent Left Vertical Settings Sidebar */}
          {desktopSidebarOpen && (
            <aside
              aria-label="Settings navigation"
              className="hidden md:block w-64 shrink-0 h-full"
            >
              {renderSettingsSidebar(false)}
            </aside>
          )}

          {/* Mobile Slide-Over Left Vertical Settings Drawer (~78% width) */}
          <AnimatePresence>
            {mobileDrawerOpen && (
              <div className="fixed inset-0 z-40 md:hidden flex">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  onClick={() => setMobileDrawerOpen(false)}
                  className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
                />
                <motion.aside
                  aria-label="Mobile settings menu"
                  initial={{ x: '-100%' }}
                  animate={{ x: 0 }}
                  exit={{ x: '-100%' }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="relative z-10 w-[78vw] max-w-[310px] h-full shadow-2xl"
                >
                  {renderSettingsSidebar(true)}
                </motion.aside>
              </div>
            )}
          </AnimatePresence>

          {/* Right-Hand Scrollable Settings Content Pane */}
          <div className="flex-1 flex flex-col min-w-0 h-full bg-white dark:bg-[#131314]">
            {/* Clean Top Bar for Mobile Toggle, Collapsed Desktop Toggle & Install App */}
            <header className="h-14 px-3 sm:px-6 border-b border-[#DDE3EA] dark:border-[#2A2B2D] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {/* Mobile sidebar drawer toggle */}
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(true)}
                  aria-label="Open settings menu"
                  title="Settings menu"
                  className="md:hidden min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors cursor-pointer shrink-0"
                >
                  <PanelLeft className="w-5 h-5" />
                </button>

                {/* Desktop reopen sidebar toggle when collapsed */}
                {!desktopSidebarOpen && (
                  <button
                    type="button"
                    onClick={() => setDesktopSidebarOpen(true)}
                    aria-label="Expand settings sidebar"
                    title="Show settings sidebar"
                    className="hidden md:flex min-h-[42px] min-w-[42px] rounded-xl items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors cursor-pointer shrink-0"
                  >
                    <PanelLeft className="w-5 h-5" />
                  </button>
                )}

                <h2
                  id="settings-modal-title"
                  className="text-base sm:text-lg font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] truncate"
                >
                  {activeNavItem.label}
                </h2>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!isInstalled && isInstallable && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await install();
                      if (ok) onToast('success', 'Lumina installed on your device!');
                    }}
                    className="h-9 px-3.5 rounded-full bg-[#1A73E8]/12 hover:bg-[#1A73E8]/20 border border-[#4285F4]/35 text-[0.875rem] font-medium text-[#1A73E8] dark:text-[#8AB4F8] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>Install App</span>
                  </button>
                )}
                {!isInstalled && !isInstallable && isIOS && (
                  <button
                    type="button"
                    onClick={() => setShowIosInstallTip((prev) => !prev)}
                    className="h-9 px-3.5 rounded-full bg-[#F0F4F9] dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-[0.875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4 text-[#4285F4]" />
                    <span>Install App</span>
                  </button>
                )}

                {/* Quick Back to app button on mobile or when desktop rail is collapsed */}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Back to app"
                  className={`${
                    desktopSidebarOpen ? 'md:hidden' : 'inline-flex'
                  } inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-[0.875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors cursor-pointer whitespace-nowrap`}
                >
                  <X className="w-4.5 h-4.5" />
                  <span className="hidden sm:inline">Back to app</span>
                </button>
              </div>
            </header>

            {showIosInstallTip && !isInstalled && (
              <div className="px-4 sm:px-6 py-3 bg-[#1A73E8]/10 border-b border-[#4285F4]/25 flex items-center justify-between gap-3 text-[0.875rem] sm:text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3]">
                <span>
                  On iOS Safari, tap <strong>Share</strong> then{' '}
                  <strong>Add to Home Screen</strong> to install Lumina.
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

            <div
              ref={contentScrollRef}
              className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8"
            >
              <div className="max-w-3xl mx-auto">
                {activeTab === 'endpoints' && (
                  <CustomEndpointsPanel
                    endpoints={endpoints}
                    activeEndpointId={activeEndpointId}
                    licenseUnlocked={license.unlocked}
                    kaggleTimerEnabled={agentSettings.kaggleTimerEnabled}
                    lastSuccessAt={lastSuccessAt}
                    onRequestUnlock={() => {
                      onClose();
                      onOpenLicenseModal();
                    }}
                    onToggleKaggleTimer={(kaggleTimerEnabled) =>
                      onUpdateAgentSettings({ ...agentSettings, kaggleTimerEnabled })
                    }
                    onResetKaggleTimer={onResetKaggleTimer}
                    onSaveEndpoint={onSaveEndpoint}
                    onDeleteEndpoint={onDeleteEndpoint}
                    onRestoreDefaultModels={onRestoreDefaultModels}
                    onSelectEndpoint={onSelectEndpoint}
                    onToast={onToast}
                  />
                )}

                {activeTab === 'memory' && (
                  <MemoryPanel
                    memories={memories}
                    autoSaveMemories={agentSettings.autoSaveMemories}
                    isConsolidating={isConsolidatingMemories}
                    onToggleAutoSave={(autoSaveMemories) =>
                      onUpdateAgentSettings({ ...agentSettings, autoSaveMemories })
                    }
                    onAddMemory={onAddMemory}
                    onUpdateMemory={onUpdateMemory}
                    onDeleteMemory={onDeleteMemory}
                    onConsolidateMemories={onConsolidateMemories}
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
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                        Agent Mode — Optimizer &amp; Autonomous Loop
                      </h3>
                      <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
                        Choose between fast 2-step Prompt Optimization or a multi-step Plan → Execute → Synthesize Autonomous Agent Loop.
                      </p>
                    </div>

                    {/* Agent Mode Strategy */}
                    <div className="space-y-2.5">
                      <span className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                        Agent Strategy
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAgentSettings({ ...agentSettings, mode: 'prompt-optimizer' })
                          }
                          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                            agentSettings.mode === 'prompt-optimizer'
                              ? 'border-[#9B72CB] bg-[#9B72CB]/10'
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70'
                          }`}
                        >
                          <div className="text-[0.9375rem] sm:text-[0.96875rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                            Prompt Optimizer
                          </div>
                          <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
                            Rewrites raw prompts concisely, then streams the final answer immediately.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAgentSettings({ ...agentSettings, mode: 'autonomous-loop' })
                          }
                          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                            agentSettings.mode === 'autonomous-loop'
                              ? 'border-[#9B72CB] bg-[#9B72CB]/10'
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70'
                          }`}
                        >
                          <div className="text-[0.9375rem] sm:text-[0.96875rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                            Autonomous Loop
                          </div>
                          <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
                            Plans 2–4 sequential steps, executes each against your Custom Endpoint, and synthesizes the final reply.
                          </p>
                        </button>
                      </div>
                    </div>

                    {/* Execution Mode Selector */}
                    <div className="space-y-2.5">
                      <span className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                        Prompt Optimizer Execution Mode
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAgentSettings({ ...agentSettings, executionMode: 'auto-send' })
                          }
                          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                            agentSettings.executionMode === 'auto-send'
                              ? 'border-[#4285F4] bg-[#4285F4]/10'
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70'
                          }`}
                        >
                          <div className="text-[0.9375rem] sm:text-[0.96875rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                            Auto-Send
                          </div>
                          <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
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
                          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                            agentSettings.executionMode === 'preview-edit'
                              ? 'border-[#4285F4] bg-[#4285F4]/10'
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70'
                          }`}
                        >
                          <div className="text-[0.9375rem] sm:text-[0.96875rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                            Preview &amp; Edit
                          </div>
                          <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
                            Shows the redesigned prompt above the composer so you can Send, Edit, or Use Original.
                          </p>
                        </button>
                      </div>
                    </div>

                    {/* System Instructions Editor */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="agent-system-prompt"
                          className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]"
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
                          className="inline-flex items-center gap-1.5 text-[0.875rem] sm:text-[0.9375rem] font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>Reset to Default</span>
                        </button>
                      </div>
                      <textarea
                        id="agent-system-prompt"
                        rows={5}
                        value={agentSettings.systemPrompt}
                        onChange={(e) =>
                          onUpdateAgentSettings({ ...agentSettings, systemPrompt: e.target.value })
                        }
                        className="w-full p-4 rounded-2xl bg-[#F0F4F9]/60 dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3] leading-relaxed focus:outline-none focus:border-[#4285F4]"
                      />
                    </div>

                    {/* Thinking Mode Toggle */}
                    <label className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 border border-[#DDE3EA] dark:border-[#333537] cursor-pointer">
                      <div className="flex items-center gap-3 min-w-0">
                        <Brain className="w-5 h-5 text-[#9B72CB] shrink-0" />
                        <div>
                          <div className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                            Thinking Mode
                          </div>
                          <p className="text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 leading-relaxed">
                            Let the assistant reason step-by-step before answering. Helpful for harder logic or coding questions.
                          </p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={(agentSettings.thinkingMode ?? 'low') !== 'off'}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          onUpdateAgentSettings({
                            ...agentSettings,
                            enableThinking: enabled,
                            thinkingMode: enabled ? 'low' : 'off',
                          });
                        }}
                        aria-label="Toggle Thinking Mode"
                        className="w-5 h-5 accent-[#9B72CB] cursor-pointer shrink-0"
                      />
                    </label>
                  </div>
                )}

                {activeTab === 'appearance' && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                        Appearance
                      </h3>
                      <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
                        Customize theme contrast and chat message density.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <span className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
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
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                          }`}
                        >
                          <Moon className="w-5 h-5 text-[#8AB4F8] shrink-0" />
                          <div className="text-left">
                            <div className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                              Dark
                            </div>
                            <div className="text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6]">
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
                              : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                          }`}
                        >
                          <Sun className="w-5 h-5 text-amber-500 shrink-0" />
                          <div className="text-left">
                            <div className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                              Light
                            </div>
                            <div className="text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6]">
                              Clean daylight
                            </div>
                          </div>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 p-4 sm:p-5">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                            Universal Font Size
                          </div>
                          <p className="text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 leading-relaxed">
                            Scales chat messages, sidebar, popovers, inputs, and settings together.
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[0.9375rem] font-mono font-semibold tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                            {Math.round(appearance.fontScale || 100)}%
                          </span>
                          {(appearance.fontScale || 100) !== 100 && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateAppearance({ ...appearance, fontScale: 100 })
                              }
                              className="text-[0.875rem] font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:underline cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {[
                          { label: 'Small', value: 90 },
                          { label: 'Default', value: 100 },
                          { label: 'Large', value: 112 },
                          { label: 'Extra Large', value: 125 },
                        ].map((preset) => {
                          const currentScale = Math.round(appearance.fontScale || 100);
                          const isSelected = currentScale === preset.value;
                          return (
                            <button
                              key={preset.value}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() =>
                                onUpdateAppearance({ ...appearance, fontScale: preset.value })
                              }
                              className={`px-3 py-3 rounded-xl border text-left transition-all cursor-pointer ${
                                isSelected
                                  ? 'border-[#4285F4] bg-[#4285F4]/12 text-[#1F1F1F] dark:text-[#E3E3E3]'
                                  : 'border-[#DDE3EA] dark:border-[#333537] bg-white/75 dark:bg-[#131314]/80 text-[#1F1F1F] dark:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                              }`}
                            >
                              <div className="text-[0.9375rem] font-medium leading-tight">
                                {preset.label}
                              </div>
                              <div className="text-[0.875rem] font-mono tabular-nums text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                                {preset.value}%
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="pt-1 space-y-1.5">
                        <div className="flex items-center justify-between text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6]">
                          <label htmlFor="appearance-font-scale">Fine-tune scale</label>
                          <span className="font-mono tabular-nums">85% – 130%</span>
                        </div>
                        <input
                          id="appearance-font-scale"
                          type="range"
                          min={85}
                          max={130}
                          step={1}
                          value={Math.min(130, Math.max(85, Math.round(appearance.fontScale || 100)))}
                          onChange={(e) =>
                            onUpdateAppearance({
                              ...appearance,
                              fontScale: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[#1A73E8] cursor-pointer"
                        />
                        <div className="flex items-center justify-between text-[0.8125rem] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                          <span>85%</span>
                          <span>100%</span>
                          <span>130%</span>
                        </div>
                      </div>
                    </div>

                    <label className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 cursor-pointer">
                      <div>
                        <div className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                          Compact Mode
                        </div>
                        <div className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 leading-relaxed">
                          Tighter vertical spacing between messages to fit more on screen.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={appearance.compactMode}
                        onChange={(e) =>
                          onUpdateAppearance({ ...appearance, compactMode: e.target.checked })
                        }
                        className="w-5 h-5 accent-[#1A73E8] cursor-pointer shrink-0"
                      />
                    </label>
                  </div>
                )}

                {activeTab === 'data' && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                        Data &amp; Encrypted Backup
                      </h3>
                      <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
                        Export or import endpoints, folders, memories, personas, and chats. Add an optional password to encrypt your backup with AES-GCM (Web Crypto API).
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 flex flex-wrap items-center justify-between gap-3 text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] font-mono tabular-nums">
                      <span>Endpoints: {endpoints.length}</span>
                      <span>Chats: {chats.length}</span>
                      <span>Memories: {memories.length}</span>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor="backup-enc-password"
                        className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]"
                      >
                        Optional Export Encryption Password (AES-GCM 256-bit)
                      </label>
                      <input
                        id="backup-enc-password"
                        type="password"
                        value={backupPassword}
                        onChange={(e) => setBackupPassword(e.target.value)}
                        placeholder="Leave blank for plain JSON, or enter a password to encrypt"
                        className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleExport()}
                        className="h-11 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        {backupPassword.trim() ? (
                          <Lock className="w-4 h-4" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                        <span>{backupPassword.trim() ? 'Export Encrypted' : 'Export JSON'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="h-11 px-5 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2 transition-colors cursor-pointer"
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
                        className="p-4 rounded-2xl border border-[#4285F4]/40 bg-[#4285F4]/10 space-y-3"
                      >
                        <div className="text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                          Enter password to decrypt imported backup
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2.5">
                          <input
                            type="password"
                            value={decryptPassword}
                            onChange={(e) => setDecryptPassword(e.target.value)}
                            placeholder="Backup decryption password"
                            autoFocus
                            className="flex-1 h-11 px-3.5 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3]"
                          />
                          <button
                            type="submit"
                            className="h-11 px-4 rounded-xl bg-[#1A73E8] text-white text-[0.9375rem] font-medium cursor-pointer whitespace-nowrap"
                          >
                            Decrypt &amp; Import
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Clear History with inline confirmation */}
                    <div className="pt-5 border-t border-[#DDE3EA] dark:border-[#333537] space-y-3">
                      <div>
                        <div className="text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                          Clear Chat History
                        </div>
                        <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 leading-relaxed">
                          Removes all saved conversations while keeping your custom endpoints and memories intact.
                        </p>
                      </div>

                      {confirmClear ? (
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              onClearHistory();
                              setConfirmClear(false);
                              onToast('success', 'Cleared all chat history.');
                            }}
                            className="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[0.9375rem] font-medium cursor-pointer"
                          >
                            Confirm Clear ({chats.length} chats)
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClear(false)}
                            className="h-10 px-4 rounded-xl bg-[#F0F4F9] dark:bg-[#282A2C] text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmClear(true)}
                          disabled={chats.length === 0}
                          className="h-11 px-5 rounded-xl border border-rose-500/35 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-[0.9375rem] font-medium inline-flex items-center gap-2 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>Clear History</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'license' && (
                  <LicenseReceiptPanel
                    license={license}
                    onOpenPricing={() => {
                      onClose();
                      onOpenLicenseModal();
                    }}
                    onOpenKaggleWizard={() => {
                      onClose();
                      onOpenKaggleWizard();
                    }}
                    onUpdateLicense={onUpdateLicense}
                    onToast={onToast}
                  />
                )}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
