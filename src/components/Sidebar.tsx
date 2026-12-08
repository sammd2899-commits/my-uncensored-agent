import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Copy,
  Cpu,
  Folder,
  FolderPlus,
  Link2Off,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { AuthUserProfile, ChatFolder, ChatSession, CustomEndpoint } from '../types';
import { getUserInitials } from '../utils/multiUserUtils';

interface SidebarProps {
  chats: ChatSession[];
  folders: ChatFolder[];
  activeChatId: string | null;
  streamingChatIds?: string[];
  activeEndpoint: CustomEndpoint | undefined;
  authUser: AuthUserProfile | null;
  licenseUnlocked: boolean;
  desktopCollapsed: boolean;
  mobileOpen: boolean;
  onToggleDesktopCollapse: () => void;
  onCloseMobile: () => void;
  onNewChat: (folderId?: string | null) => void;
  onSelectChat: (chatId: string) => void;
  onRenameChat: (chatId: string, newTitle: string) => void;
  onDeleteChat: (chatId: string) => void;
  onTogglePinChat: (chatId: string) => void;
  onToggleShareChat: (chatId: string) => void;
  onCopyShareLink: (chat: ChatSession) => void;
  onMoveChatToFolder: (chatId: string, folderId: string | null) => void;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onOpenKaggleWizard: () => void;
  onOpenLicenseModal?: () => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
}

export function Sidebar({
  chats,
  folders,
  activeChatId,
  streamingChatIds = [],
  activeEndpoint,
  authUser,
  licenseUnlocked,
  desktopCollapsed,
  mobileOpen,
  onToggleDesktopCollapse,
  onCloseMobile,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onTogglePinChat,
  onToggleShareChat,
  onCopyShareLink,
  onMoveChatToFolder,
  onCreateFolder,
  onDeleteFolder,
  onOpenKaggleWizard,
  onOpenSettings,
  onSignOut,
}: SidebarProps) {
  const [search, setSearch] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [movingChatId, setMovingChatId] = useState<string | null>(null);
  const [sharingChatId, setSharingChatId] = useState<string | null>(null);
  const [confirmDeleteChatId, setConfirmDeleteChatId] = useState<string | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  useEffect(() => {
    if (!confirmDeleteChatId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmDeleteChatId(null);
    };
    const timer = window.setTimeout(() => {
      setConfirmDeleteChatId(null);
    }, 8000);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.clearTimeout(timer);
    };
  }, [confirmDeleteChatId]);

  useEffect(() => {
    if (!mobileOpen) {
      setConfirmDeleteChatId(null);
    }
  }, [mobileOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-account-menu-root]')) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  const normalizedQuery = search.trim().toLowerCase();

  const filteredChats = chats.filter((chat) => {
    if (!normalizedQuery) return true;
    return (
      chat.title.toLowerCase().includes(normalizedQuery) ||
      chat.messages.some(
        (m) =>
          m.content.toLowerCase().includes(normalizedQuery) ||
          (m.optimizedPrompt && m.optimizedPrompt.toLowerCase().includes(normalizedQuery))
      )
    );
  });

  const pinnedChats = filteredChats.filter((c) => c.pinned);
  const unpinnedChats = filteredChats.filter((c) => !c.pinned);

  const startRename = (chat: ChatSession) => {
    setConfirmDeleteChatId(null);
    setRenamingId(chat.id);
    setRenameDraft(chat.title);
  };

  const commitRename = (chatId: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onRenameChat(chatId, trimmed);
    }
    setRenamingId(null);
  };

  const handleCreateFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    onCreateFolder(newFolderName.trim());
    setNewFolderName('');
    setAddingFolder(false);
  };

  const statusColor =
    activeEndpoint?.status === 'connected'
      ? 'bg-emerald-500'
      : activeEndpoint?.status === 'error'
        ? 'bg-rose-500'
        : 'bg-[#9AA0A6]';

  const statusLabel =
    activeEndpoint?.status === 'connected'
      ? 'Connected'
      : activeEndpoint?.status === 'error'
        ? 'Error'
        : 'Untested';

  const renderChatRow = (chat: ChatSession, isMobile: boolean) => {
    const isActive = chat.id === activeChatId;
    const isRenaming = renamingId === chat.id;
    const isMoving = movingChatId === chat.id;
    const isShareOpen = sharingChatId === chat.id;
    const isConfirmingDelete = confirmDeleteChatId === chat.id;
    const isChatStreaming = streamingChatIds.includes(chat.id);

    return (
      <li key={chat.id} className="group relative">
        {isRenaming ? (
          <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-[#E9EEF6] dark:bg-[#282A2C]">
            <input
              type="text"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename(chat.id);
                if (e.key === 'Escape') setRenamingId(null);
              }}
              autoFocus
              aria-label="Rename chat title"
              className="flex-1 min-w-0 bg-transparent px-2 py-1 text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => commitRename(chat.id)}
              aria-label={`Save title for ${chat.title}`}
              className="p-1.5 rounded-full hover:bg-[#DDE3EA] dark:hover:bg-[#333537] text-emerald-500 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setRenamingId(null)}
              aria-label="Cancel rename"
              className="p-1.5 rounded-full hover:bg-[#DDE3EA] dark:hover:bg-[#333537] text-[#5F6368] dark:text-[#9AA0A6] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div>
            <div
              className={`flex items-center rounded-full transition-colors ${
                isActive
                  ? 'bg-[#D3E3FD] dark:bg-[#004A77]/55 text-[#041E49] dark:text-[#C2E7FF] font-medium'
                  : 'hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectChat(chat.id);
                  if (isMobile) onCloseMobile();
                }}
                className="flex-1 min-w-0 flex items-center gap-2.5 pl-3.5 pr-1 py-2.5 text-left text-[0.9375rem] sm:text-[0.96875rem] leading-snug cursor-pointer"
              >
                {isChatStreaming ? (
                  <Loader2
                    aria-label="Generating response"
                    className="w-3.5 h-3.5 shrink-0 text-[#4285F4] animate-spin"
                  />
                ) : chat.pinned ? (
                  <Pin className="w-3.5 h-3.5 shrink-0 text-[#4285F4] fill-current" />
                ) : (
                  <MessageSquare className="w-4 h-4 shrink-0 opacity-70" />
                )}
                <span className="truncate">{chat.title}</span>
              </button>

              <div
                className={`flex items-center pr-1 transition-opacity shrink-0 ${
                  isConfirmingDelete || isMoving || isShareOpen
                    ? 'opacity-100'
                    : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onTogglePinChat(chat.id)}
                  aria-label={chat.pinned ? `Unpin ${chat.title}` : `Pin ${chat.title}`}
                  title={chat.pinned ? 'Unpin' : 'Pin to top'}
                  className={`p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer ${
                    chat.pinned ? 'text-[#4285F4]' : 'text-[#5F6368] dark:text-[#9AA0A6]'
                  }`}
                >
                  <Pin className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteChatId(null);
                    if (chat.isPublic && chat.shareId) {
                      setSharingChatId(isShareOpen ? null : chat.id);
                    } else {
                      onToggleShareChat(chat.id);
                      setSharingChatId(chat.id);
                    }
                  }}
                  aria-label={
                    chat.isPublic ? `Manage sharing for ${chat.title}` : `Share chat ${chat.title}`
                  }
                  title={chat.isPublic ? 'Shared link active' : 'Share read-only link'}
                  className={`p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer ${
                    chat.isPublic
                      ? 'text-[#4285F4]'
                      : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                  }`}
                >
                  <Share2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteChatId(null);
                    setMovingChatId(isMoving ? null : chat.id);
                  }}
                  aria-label={`Move ${chat.title} to folder`}
                  title="Move to folder"
                  className="p-1 rounded-full text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Folder className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => startRename(chat)}
                  aria-label={`Rename chat ${chat.title}`}
                  title="Rename"
                  className="p-1 rounded-full text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMovingChatId(null);
                    setSharingChatId(null);
                    setConfirmDeleteChatId(isConfirmingDelete ? null : chat.id);
                  }}
                  aria-label={
                    isConfirmingDelete
                      ? `Cancel deleting chat ${chat.title}`
                      : `Delete chat ${chat.title}`
                  }
                  aria-expanded={isConfirmingDelete}
                  title={isConfirmingDelete ? 'Cancel delete' : 'Delete (requires confirmation)'}
                  className={`p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer ${
                    isConfirmingDelete
                      ? 'text-rose-500 bg-rose-500/15'
                      : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-rose-500'
                  }`}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>

            {isConfirmingDelete && (
              <div
                role="alertdialog"
                aria-label={`Confirm deleting ${chat.title}`}
                className="mt-1 mx-2 p-2 rounded-xl bg-white dark:bg-[#131314] border border-rose-500/35 flex items-center justify-between gap-2 shadow-sm"
              >
                <span className="text-[0.75rem] font-medium text-rose-600 dark:text-rose-400 truncate pl-0.5">
                  Delete this chat?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteChatId(null)}
                    className="h-7 px-2.5 rounded-lg bg-[#F0F4F9] dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] text-[0.72rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteChatId(null);
                      onDeleteChat(chat.id);
                    }}
                    className="h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[0.72rem] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Confirm</span>
                  </button>
                </div>
              </div>
            )}

            {isMoving && (
              <div className="mt-1 mx-2 p-1.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onMoveChatToFolder(chat.id, null);
                    setMovingChatId(null);
                  }}
                  className={`px-2 py-0.5 rounded-md text-[0.6875rem] cursor-pointer ${
                    !chat.folderId
                      ? 'bg-[#1A73E8] text-white'
                      : 'bg-[#F0F4F9] dark:bg-[#282A2C] text-[#5F6368] dark:text-[#9AA0A6]'
                  }`}
                >
                  Unfiled
                </button>
                {folders.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      onMoveChatToFolder(chat.id, f.id);
                      setMovingChatId(null);
                    }}
                    className={`px-2 py-0.5 rounded-md text-[0.6875rem] cursor-pointer ${
                      chat.folderId === f.id
                        ? 'bg-[#1A73E8] text-white'
                        : 'bg-[#F0F4F9] dark:bg-[#282A2C] text-[#5F6368] dark:text-[#9AA0A6]'
                    }`}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
            )}

            {isShareOpen && chat.isPublic && chat.shareId && (
              <div className="mt-1 mx-2 p-2 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => onCopyShareLink(chat)}
                  className="flex-1 h-7 px-2 rounded-lg bg-[#F0F4F9] dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] text-[0.6875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3 h-3 text-[#4285F4]" />
                  <span>Copy Link</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleShareChat(chat.id);
                    setSharingChatId(null);
                  }}
                  className="h-7 px-2 rounded-lg border border-rose-500/30 text-[0.6875rem] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Link2Off className="w-3 h-3" />
                  <span>Stop Sharing</span>
                </button>
              </div>
            )}
          </div>
        )}
      </li>
    );
  };

  const renderSidebarBody = (isCollapsed: boolean, isMobile: boolean) => (
    <div className="flex flex-col h-full bg-[#F0F4F9] dark:bg-[#1E1F20] text-[#1F1F1F] dark:text-[#E3E3E3] border-r border-[#DDE3EA] dark:border-[#333537]/60 select-none">
      {/* Top Row: Hamburger + New Chat + Full-Text Search */}
      <div className={`p-3 flex flex-col gap-2.5 ${isCollapsed ? 'items-center' : ''}`}>
        <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'} w-full`}>
          <button
            type="button"
            onClick={isMobile ? onCloseMobile : onToggleDesktopCollapse}
            aria-label={isMobile ? 'Close sidebar' : isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="min-h-[42px] min-w-[42px] rounded-full flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] transition-colors cursor-pointer"
          >
            {isMobile ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          {!isCollapsed && isMobile && (
            <span className="text-base font-semibold tracking-tight pr-2">Lumina</span>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            onNewChat(null);
            if (isMobile) onCloseMobile();
          }}
          aria-label="New Chat"
          title="New Chat"
          className={`inline-flex items-center justify-center gap-2.5 min-h-[44px] rounded-full bg-[#E9EEF6] dark:bg-[#282A2C] hover:bg-[#DDE3EA] dark:hover:bg-[#333537] text-[#1F1F1F] dark:text-[#E3E3E3] text-[0.9375rem] sm:text-[0.96875rem] font-medium transition-colors cursor-pointer whitespace-nowrap ${
            isCollapsed ? 'w-11 px-0' : 'px-4 py-2.5 self-start'
          }`}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {!isCollapsed && <span>New Chat</span>}
        </button>

        {!isCollapsed && (
          <div className="relative">
            <Search
              aria-hidden="true"
              className="w-4 h-4 text-[#5F6368] dark:text-[#9AA0A6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search chats..."
              aria-label="Search chats"
              className="w-full h-11 pl-10 pr-3 rounded-xl bg-white/80 dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368] dark:placeholder:text-[#9AA0A6] focus:outline-none focus:border-[#4285F4]"
            />
          </div>
        )}
      </div>

      {/* Middle: Pinned, Collapsible Project Folders, and Recent Chats */}
      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-3.5">
        {!isCollapsed ? (
          <>
            {/* Pinned Section */}
            {pinnedChats.length > 0 && (
              <div>
                <div className="px-3 py-1.5 text-[0.8125rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] flex items-center gap-1.5">
                  <Pin className="w-3.5 h-3.5 text-[#4285F4]" />
                  <span>Pinned</span>
                </div>
                <ul className="space-y-0.5" role="list">
                  {pinnedChats.map((chat) => renderChatRow(chat, isMobile))}
                </ul>
              </div>
            )}

            {/* Project Folders Section */}
            <div>
              <div className="px-3 py-1.5 flex items-center justify-between text-[0.8125rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                <span>Folders</span>
                <button
                  type="button"
                  onClick={() => setAddingFolder((p) => !p)}
                  aria-label="New Folder"
                  title="New Folder"
                  className="p-1.5 rounded-md hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4" />
                </button>
              </div>

              {addingFolder && (
                <form onSubmit={handleCreateFolderSubmit} className="px-2 pb-1.5 flex gap-1">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Folder name..."
                    autoFocus
                    className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-white dark:bg-[#131314] border border-[#4285F4] text-xs text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="h-8 px-2.5 rounded-lg bg-[#1A73E8] text-white text-xs font-medium cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              )}

              <div className="space-y-0.5">
                {folders.map((folder) => {
                  const folderChats = unpinnedChats.filter((c) => c.folderId === folder.id);
                  const isFolderCollapsed = Boolean(collapsedFolders[folder.id]);
                  const isBuiltin = folder.id === 'folder-projects';

                  return (
                    <div key={folder.id}>
                      <div className="group flex items-center justify-between px-2.5 py-2.5 rounded-xl hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] text-[0.9375rem] sm:text-[0.96875rem]">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedFolders((prev) => ({
                              ...prev,
                              [folder.id]: !prev[folder.id],
                            }))
                          }
                          className="flex-1 min-w-0 flex items-center gap-2 text-left text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer"
                        >
                          {isFolderCollapsed ? (
                            <ChevronRight className="w-4 h-4 shrink-0 text-[#5F6368] dark:text-[#9AA0A6]" />
                          ) : (
                            <ChevronDown className="w-4 h-4 shrink-0 text-[#5F6368] dark:text-[#9AA0A6]" />
                          )}
                          <Folder className="w-4 h-4 shrink-0 text-[#4285F4]/85" />
                          <span className="truncate font-medium">{folder.name}</span>
                          <span className="text-xs font-mono opacity-60 tabular-nums">
                            ({folderChats.length})
                          </span>
                        </button>
                        <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={() => {
                              onNewChat(folder.id);
                              if (isMobile) onCloseMobile();
                            }}
                            title={`New chat in ${folder.name}`}
                            aria-label={`New chat in ${folder.name}`}
                            className="p-1.5 rounded-md text-[#5F6368] hover:text-[#1A73E8] cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          {!isBuiltin && (
                            <button
                              type="button"
                              onClick={() => onDeleteFolder(folder.id)}
                              title={`Delete folder ${folder.name}`}
                              aria-label={`Delete folder ${folder.name}`}
                              className="p-1.5 rounded-md text-[#5F6368] hover:text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {!isFolderCollapsed && folderChats.length > 0 && (
                        <ul className="pl-3 mt-0.5 space-y-0.5" role="list">
                          {folderChats.map((chat) => renderChatRow(chat, isMobile))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Recent / Unfiled Chats */}
            <div>
              <div className="px-3 py-1.5 text-[0.8125rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                Recent
              </div>
              {unpinnedChats.filter((c) => !c.folderId).length === 0 ? (
                <p className="px-3 py-2 text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6]">
                  {normalizedQuery
                    ? filteredChats.length === 0
                      ? 'No matching chats.'
                      : 'Matches shown in folders above.'
                    : 'Your conversations appear here.'}
                </p>
              ) : (
                <ul className="space-y-0.5" role="list">
                  {unpinnedChats
                    .filter((c) => !c.folderId)
                    .map((chat) => renderChatRow(chat, isMobile))}
                </ul>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-1 pt-2">
            {chats.slice(0, 6).map((chat) => {
              const isChatStreaming = streamingChatIds.includes(chat.id);
              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onSelectChat(chat.id)}
                  title={isChatStreaming ? `${chat.title} (generating...)` : chat.title}
                  aria-label={`Open chat ${chat.title}`}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    chat.id === activeChatId
                      ? 'bg-[#D3E3FD] dark:bg-[#004A77]/55 text-[#041E49] dark:text-[#C2E7FF]'
                      : 'text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                  }`}
                >
                  {isChatStreaming ? (
                    <Loader2 className="w-4 h-4 text-[#4285F4] animate-spin" />
                  ) : (
                    <MessageSquare className="w-4 h-4" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom: Single Kaggle Setup Guide + ChatGPT Desktop-style Account Menu (with Settings & Sign Out) */}
      <div
        className={`px-2.5 py-2 border-t border-[#DDE3EA] dark:border-[#333537]/60 ${
          isCollapsed ? 'flex flex-col items-center gap-1.5' : 'space-y-1'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setAccountMenuOpen(false);
            onOpenKaggleWizard();
            if (isMobile) onCloseMobile();
          }}
          aria-label="Kaggle Setup Guide"
          title="Kaggle Setup Guide (Unlimited Free GPU)"
          className={`w-full flex items-center gap-2.5 py-2 min-h-[38px] rounded-xl hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] text-[0.9rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] transition-colors cursor-pointer ${
            isCollapsed ? 'justify-center px-0 w-10' : 'px-2.5'
          }`}
        >
          <Cpu className="w-4 h-4 shrink-0 text-[#4285F4]" />
          {!isCollapsed && (
            <span className="flex-1 min-w-0 text-left truncate">Kaggle Setup Guide</span>
          )}
        </button>

        {/* ChatGPT Desktop-style Account Section with Upward Popover Menu */}
        <div className={`relative ${isCollapsed ? '' : 'w-full'}`} data-account-menu-root>
          <AnimatePresence>
            {accountMenuOpen && (
              <motion.div
                role="menu"
                aria-label="Account menu"
                initial={{ opacity: 0, y: 6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.98 }}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="absolute bottom-full left-0 mb-1.5 z-50 w-52 rounded-xl bg-white dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#3C4043] shadow-xl shadow-black/25 p-1"
              >
                {authUser && (
                  <div className="px-2.5 py-1.5 mb-0.5 border-b border-[#DDE3EA] dark:border-[#3C4043]">
                    <div className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate" title={authUser.email}>
                      {authUser.email}
                    </div>
                    {licenseUnlocked && (
                      <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>Lifetime Pro · Unlimited</span>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onOpenSettings();
                    if (isMobile) onCloseMobile();
                  }}
                  aria-label="Open Settings"
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 min-h-[34px] rounded-lg hover:bg-[#E9EEF6] dark:hover:bg-[#333537] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] transition-colors cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5 shrink-0 text-[#5F6368] dark:text-[#9AA0A6]" />
                  <span className="flex-1 text-left">Settings</span>
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-normal text-[#5F6368] dark:text-[#9AA0A6]"
                    title={`Endpoint status: ${statusLabel}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${statusColor}`} aria-hidden="true" />
                    <span>{statusLabel}</span>
                  </span>
                </button>

                {authUser && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onSignOut();
                      if (isMobile) onCloseMobile();
                    }}
                    aria-label="Sign out"
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 min-h-[34px] rounded-lg hover:bg-rose-500/10 text-xs font-medium text-[#5F6368] dark:text-[#C4C7C5] hover:text-rose-500 dark:hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span className="flex-1 text-left">Sign out</span>
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <button
            type="button"
            onClick={() => setAccountMenuOpen((prev) => !prev)}
            aria-expanded={accountMenuOpen}
            aria-haspopup="menu"
            aria-label="Account and Settings"
            title={authUser ? `${authUser.email} · Account & Settings` : 'Account & Settings'}
            className={`w-full flex items-center gap-2.5 rounded-xl transition-colors cursor-pointer ${
              accountMenuOpen
                ? 'bg-[#E9EEF6] dark:bg-[#282A2C]'
                : 'hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
            } ${isCollapsed ? 'justify-center p-1.5 w-10 h-10' : 'px-2.5 py-1.5 min-h-[42px]'}`}
          >
            <div className="relative shrink-0">
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#4285F4] via-[#9B72CB] to-[#D96570] text-white text-[11px] font-semibold flex items-center justify-center">
                {authUser ? getUserInitials(authUser.email) : 'L'}
              </div>
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-[#F0F4F9] dark:ring-[#1E1F20] ${statusColor}`}
                aria-hidden="true"
              />
            </div>

            {!isCollapsed && (
              <>
                <div className="flex-1 min-w-0 text-left">
                  <div className="text-[0.9rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] truncate leading-tight">
                    {authUser ? authUser.email : 'Account'}
                  </div>
                  {licenseUnlocked && (
                    <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 truncate leading-tight mt-0.5">
                      Lifetime Pro
                    </div>
                  )}
                </div>
                <ChevronsUpDown className="w-4 h-4 shrink-0 text-[#5F6368] dark:text-[#9AA0A6]" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside
        aria-label="Chat history sidebar"
        className={`hidden md:block shrink-0 h-full transition-[width] duration-200 ease-out ${
          desktopCollapsed ? 'w-[72px]' : 'w-[288px]'
        }`}
      >
        {renderSidebarBody(desktopCollapsed, false)}
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-40 md:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onCloseMobile}
              className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
            />
            <motion.aside
              aria-label="Mobile chat history drawer"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-[290px] max-w-[85vw] h-full shadow-2xl"
            >
              {renderSidebarBody(false, true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
