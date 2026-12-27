import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  Brain,
  Check,
  FileText,
  Globe,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Minimize2,
  Pencil,
  Plus,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import type {
  AgentModeSettings,
  AgentModeType,
  FileAttachment,
  PendingAgentPreview,
  PersonaProfile,
  SlashCommand,
  ThinkingMode,
} from '../types';
import { computePromptSavings } from '../utils/streamParser';
import {
  ACCEPTED_FILE_EXTENSIONS,
  ACCEPTED_IMAGE_EXTENSIONS,
  isImageAttachment,
  parseAttachmentFile,
  parseImageFile,
} from '../utils/fileParser';
import { DEFAULT_THINKING_MODE, THINKING_MODE_CONFIGS, isValidThinkingMode } from '../utils/storage';
import { formatTokenCount } from '../utils/tokenUtils';

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string, attachments?: FileAttachment[]) => void;
  onStop: () => void;
  isBusy: boolean;
  isRedesigning: boolean;
  agentSettings: AgentModeSettings;
  onSetAgentMode: (enabled: boolean, mode?: AgentModeType) => void;
  onCycleThinkingMode: () => void;
  onToggleLiveSearch?: () => void;
  personas: PersonaProfile[];
  activePersonaId: string;
  onSelectPersona: (persona: PersonaProfile) => void;
  onCreatePersona: (persona: Omit<PersonaProfile, 'id'>) => void;
  onDeletePersona: (personaId: string) => void;
  slashCommands: SlashCommand[];
  estimatedTokens: number;
  contextWindow: number;
  canCompact: boolean;
  isCompacting: boolean;
  onCompactChat: () => void;
  pendingPreview: PendingAgentPreview | null;
  onApprovePreview: (promptToSend: string, useOriginal: boolean) => void;
  onCancelPreview: () => void;
  onOpenMarketplace?: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  isBusy,
  isRedesigning,
  agentSettings,
  onSetAgentMode,
  onCycleThinkingMode,
  onToggleLiveSearch,
  personas,
  activePersonaId,
  onSelectPersona,
  onCreatePersona,
  onDeletePersona,
  slashCommands,
  estimatedTokens,
  contextWindow,
  canCompact,
  isCompacting,
  onCompactChat,
  pendingPreview,
  onApprovePreview,
  onCancelPreview,
  onOpenMarketplace,
  onToast,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const toolsPopoverRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const [editingPreview, setEditingPreview] = useState(false);
  const [previewDraft, setPreviewDraft] = useState('');
  const [attachments, setAttachments] = useState<FileAttachment[]>([]);
  const [parsingFile, setParsingFile] = useState(false);
  const [creatingPersona, setCreatingPersona] = useState(false);
  const [personaName, setPersonaName] = useState('');
  const [personaDesc, setPersonaDesc] = useState('');
  const [personaPrompt, setPersonaPrompt] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [isListening, setIsListening] = useState(false);

  const activePersona =
    personas.find((p) => p.id === activePersonaId) ?? personas[0];

  useEffect(() => {
    if (pendingPreview) {
      setPreviewDraft(pendingPreview.optimizedPrompt);
      setEditingPreview(false);
    }
  }, [pendingPreview]);

  // Auto-expand textarea cleanly between 38px and 160px without ever collapsing to 0px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!value) {
      el.style.height = '38px';
      return;
    }
    el.style.height = 'auto';
    const nextHeight = Math.max(38, Math.min(el.scrollHeight, 160));
    el.style.height = `${nextHeight}px`;
  }, [value]);

  useEffect(() => {
    if (!toolsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (toolsPopoverRef.current && !toolsPopoverRef.current.contains(target)) {
        setToolsOpen(false);
        setCreatingPersona(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setToolsOpen(false);
        setCreatingPersona(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [toolsOpen]);

  // Slash command filtering when input starts with `/` and has no spaces yet
  const matchingCommands = useMemo(() => {
    if (!value.startsWith('/') || /\s/.test(value)) return [];
    const q = value.toLowerCase();
    return slashCommands.filter(
      (cmd) =>
        cmd.trigger.toLowerCase().startsWith(q) ||
        cmd.label.toLowerCase().includes(q.slice(1))
    );
  }, [value, slashCommands]);

  const showSlashMenu = matchingCommands.length > 0;

  useEffect(() => {
    setSlashIndex(0);
  }, [value]);

  const applySlashCommand = (cmd: SlashCommand) => {
    onChange(cmd.template);
    window.setTimeout(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(cmd.template.length, cmd.template.length);
      }
    }, 10);
  };

  const handleSubmit = () => {
    if (isBusy) return;
    const trimmed = value.trim();
    if (!trimmed && attachments.length === 0) return;
    const currentAttachments = attachments.length > 0 ? [...attachments] : undefined;
    setAttachments([]);
    onSend(trimmed || 'Analyze the attached file(s).', currentAttachments);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showSlashMenu) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((prev) => (prev + 1) % matchingCommands.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((prev) => (prev - 1 + matchingCommands.length) % matchingCommands.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen = matchingCommands[slashIndex] ?? matchingCommands[0];
        if (chosen) applySlashCommand(chosen);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onChange('');
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setParsingFile(true);
    try {
      const parsed = await Promise.all(files.slice(0, 4).map((f) => parseAttachmentFile(f)));
      setAttachments((prev) => [...prev, ...parsed].slice(0, 5));
      onToast(
        'success',
        `Attached ${parsed.length} file${parsed.length === 1 ? '' : 's'}.`
      );
    } catch {
      onToast('error', 'Failed to read one of the selected files.');
    } finally {
      setParsingFile(false);
      e.target.value = '';
    }
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    setParsingFile(true);
    try {
      const parsed = await Promise.all(files.slice(0, 4).map((f) => parseImageFile(f)));
      setAttachments((prev) => [...prev, ...parsed].slice(0, 5));
    } catch {
      onToast('error', 'Failed to process one of the selected images.');
    } finally {
      setParsingFile(false);
      e.target.value = '';
    }
  };

  const handleCreateCustomPersona = (e: React.FormEvent) => {
    e.preventDefault();
    if (!personaName.trim() || !personaPrompt.trim()) return;
    onCreatePersona({
      name: personaName.trim(),
      description: personaDesc.trim() || 'Custom system persona',
      systemPrompt: personaPrompt.trim(),
      temperature: 0.7,
      isBuiltin: false,
    });
    setPersonaName('');
    setPersonaDesc('');
    setPersonaPrompt('');
    setCreatingPersona(false);
    setToolsOpen(false);
  };

  const handleToggleVoice = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      onToast('info', 'Voice input (Web Speech API) is not supported in this browser.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = navigator.language || 'en-US';
      rec.onresult = (event) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          transcript += event.results[i][0]?.transcript || '';
        }
        if (transcript.trim()) {
          onChange(value ? `${value.trimEnd()} ${transcript.trim()}` : transcript.trim());
        }
      };
      rec.onerror = () => {
        setIsListening(false);
        onToast('error', 'Voice capture interrupted or microphone permission denied.');
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      onToast('error', 'Could not start microphone voice capture.');
    }
  };

  const hasToolsOrAgentActive =
    agentSettings.enabled || Boolean(activePersona && activePersona.id !== 'persona-default');

  const currentThinkingMode: ThinkingMode = isValidThinkingMode(agentSettings.thinkingMode)
    ? agentSettings.thinkingMode
    : DEFAULT_THINKING_MODE;
  const thinkingConfig = THINKING_MODE_CONFIGS[currentThinkingMode];

  const tokenRatio = contextWindow > 0 ? estimatedTokens / contextWindow : 0;
  const highContextUsage = tokenRatio >= 0.7;

  const previewSavings = pendingPreview
    ? computePromptSavings(pendingPreview.originalPrompt, previewDraft)
    : null;

  return (
    <div className="shrink-0 w-full px-3 sm:px-6 pb-3 sm:pb-4 pt-1.5 bg-gradient-to-t from-white via-white/95 to-transparent dark:from-[#131314] dark:via-[#131314]/95 dark:to-transparent">
      <div className="max-w-[780px] mx-auto space-y-2 relative">
        {/* Floating Slash Command Autocomplete Menu */}
        <AnimatePresence>
          {showSlashMenu && (
            <motion.div
              role="listbox"
              aria-label="Slash commands"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.12 }}
              className="rounded-2xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] shadow-2xl p-1.5 max-h-60 overflow-y-auto"
            >
              {matchingCommands.map((cmd, idx) => (
                <button
                  key={cmd.id}
                  type="button"
                  role="option"
                  aria-selected={idx === slashIndex}
                  onClick={() => applySlashCommand(cmd)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                    idx === slashIndex
                      ? 'bg-[#D3E3FD] dark:bg-[#004A77]/55 text-[#041E49] dark:text-[#C2E7FF]'
                      : 'hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-xs font-semibold text-[#1A73E8] dark:text-[#8AB4F8] shrink-0">
                      {cmd.trigger}
                    </span>
                    <span className="text-xs font-medium truncate">{cmd.label}</span>
                  </div>
                  <span className="text-[0.6875rem] opacity-70 truncate hidden sm:inline max-w-[260px]">
                    {cmd.description}
                  </span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Inline Agent Mode Preview & Edit Pill above Composer */}
        <AnimatePresence>
          {pendingPreview && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="agent-glow-border rounded-2xl p-3.5 sm:p-4 text-sm shadow-lg"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Wand2 className="w-4 h-4 text-[#9B72CB] shrink-0" />
                  <span className="text-xs font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                    Redesigned Prompt Ready
                  </span>
                  {previewSavings && previewSavings.savedChars > 0 && (
                    <span className="text-[0.6875rem] font-mono tabular-nums text-[#5F6368] dark:text-[#9AA0A6] truncate">
                      · {previewSavings.savedPercent}% shorter
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onCancelPreview}
                  aria-label="Discard redesigned prompt"
                  className="p-1 rounded-full text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {editingPreview ? (
                <textarea
                  value={previewDraft}
                  onChange={(e) => setPreviewDraft(e.target.value)}
                  rows={3}
                  aria-label="Edit redesigned prompt"
                  className="w-full p-2.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs sm:text-sm text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                />
              ) : (
                <p className="text-xs sm:text-sm text-[#1F1F1F] dark:text-[#E3E3E3] leading-relaxed whitespace-pre-wrap bg-white/70 dark:bg-[#131314]/60 rounded-xl px-3 py-2.5 border border-[#DDE3EA]/70 dark:border-[#333537]/70">
                  {previewDraft}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => onApprovePreview(pendingPreview.originalPrompt, true)}
                  className="h-9 px-3.5 rounded-full text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] transition-colors cursor-pointer"
                >
                  Use Original
                </button>
                <button
                  type="button"
                  onClick={() => setEditingPreview((prev) => !prev)}
                  className="h-9 px-3.5 rounded-full text-xs font-medium bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{editingPreview ? 'Done Editing' : 'Edit'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onApprovePreview(previewDraft.trim() || pendingPreview.originalPrompt, false)}
                  className="h-9 px-4 rounded-full text-xs font-medium bg-[#1A73E8] hover:bg-[#1765CC] text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Redesigning indicator (Preview & Edit mode only) */}
        {isRedesigning && agentSettings.executionMode === 'preview-edit' && (
          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F0F4F9] dark:bg-[#1E1F20] border border-[#9B72CB]/40 text-xs text-[#1F1F1F] dark:text-[#E3E3E3] w-fit">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9B72CB]" />
            <span>Agent Mode is redesigning your prompt…</span>
          </div>
        )}

        {/* Ultra-Compact Gemini-Style Pill Composer */}
        <div
          className={`rounded-3xl px-3 pt-2.5 pb-2 bg-[#F0F4F9] dark:bg-[#1E1F20] border transition-all duration-150 focus-within:ring-2 focus-within:ring-[#4285F4]/35 ${
            agentSettings.enabled
              ? 'border-[#9B72CB]/45 dark:border-[#9B72CB]/50'
              : 'border-[#DDE3EA] dark:border-[#333537]'
          }`}
        >
          {/* Attached Files & Image Thumbnails above textarea */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 px-1 pb-1.5">
              {attachments.map((att) =>
                isImageAttachment(att) ? (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 pl-1 pr-1.5 py-1 rounded-xl bg-white dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-xs text-[#1F1F1F] dark:text-[#E3E3E3]"
                  >
                    <img
                      src={att.content}
                      alt={att.name}
                      className="w-7 h-7 rounded-lg object-cover shrink-0"
                    />
                    <span className="truncate max-w-[90px] font-mono text-[0.6875rem] hidden sm:inline">
                      {att.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                      }
                      aria-label={`Remove ${att.name}`}
                      className="p-0.5 rounded-full text-[#5F6368] hover:text-rose-500 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ) : (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-white dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-xs text-[#1F1F1F] dark:text-[#E3E3E3]"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#4285F4] shrink-0" />
                    <span className="truncate max-w-[150px] font-mono text-[0.6875rem]">{att.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                      }
                      aria-label={`Remove ${att.name}`}
                      className="p-0.5 rounded-full text-[#5F6368] hover:text-rose-500 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )
              )}
            </div>
          )}

          {/* Hidden File & Image Inputs */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPTED_FILE_EXTENSIONS}
            onChange={handleFileChange}
            className="hidden"
          />
          <input
            ref={imageInputRef}
            type="file"
            multiple
            accept={ACCEPTED_IMAGE_EXTENSIONS}
            onChange={handleImageChange}
            className="hidden"
          />

          {/* Compact Always-Visible Click-to-Focus Textarea */}
          <div
            onClick={() => textareaRef.current?.focus()}
            className="w-full cursor-text"
          >
            <textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              placeholder="Ask anything..."
              aria-label="Message input"
              className="block w-full min-h-[38px] max-h-[160px] px-1 py-1 bg-transparent text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368] dark:placeholder:text-[#9AA0A6] text-[1rem] leading-6 resize-none outline-none border-0 relative z-10"
            />
          </div>

          {/* Strictly Single-Row Bottom Toolbar */}
          <div
            data-testid="composer-toolbar"
            className="flex flex-nowrap items-center justify-between gap-2 pt-1.5"
          >
            {/* Left Side: Attach File, Attach Image, Tools & Agent, Thinking Mode pill */}
            <div className="flex flex-nowrap items-center gap-1 shrink-0">
              {/* 1. `+` Button (Direct File Attach) */}
              <button
                type="button"
                disabled={parsingFile}
                onClick={() => {
                  setToolsOpen(false);
                  fileInputRef.current?.click();
                }}
                aria-label="Attach file"
                title="Attach file (Code, Markdown, CSV, JSON, or PDF)"
                className="w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] disabled:opacity-50"
              >
                {parsingFile ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
              </button>

              {/* 2. Subtle Image Upload Icon Button (Vision) */}
              <button
                type="button"
                disabled={parsingFile}
                onClick={() => {
                  setToolsOpen(false);
                  imageInputRef.current?.click();
                }}
                aria-label="Attach image"
                title="Attach image for Vision analysis"
                className="w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] disabled:opacity-50"
              >
                <ImagePlus className="w-4 h-4" />
              </button>

              {/* 3. `Tools & Agent` Icon Button (Agent Mode + Personas / Profiles) */}
              <div className="relative" ref={toolsPopoverRef}>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen((p) => {
                      if (p) {
                        setCreatingPersona(false);
                      }
                      return !p;
                    });
                  }}
                  aria-expanded={toolsOpen}
                  aria-haspopup="menu"
                  aria-label="Tools and Agent Mode"
                  title="Agent Mode & Personas"
                  className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                    toolsOpen || hasToolsOrAgentActive
                      ? 'bg-[#9B72CB]/15 text-[#9B72CB] dark:text-[#C59EF7]'
                      : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  {hasToolsOrAgentActive && (
                    <span
                      data-testid="tools-agent-active-dot"
                      aria-hidden="true"
                      className="absolute top-1 right-1 w-2 h-2 rounded-full bg-gradient-to-tr from-[#4285F4] via-[#9B72CB] to-[#D96570] shadow-[0_0_8px_rgba(155,114,203,0.9)]"
                    />
                  )}
                </button>

                <AnimatePresence>
                  {toolsOpen && (
                    <motion.div
                      role="menu"
                      aria-label="Agent Mode and Personas options"
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                      className="fixed left-3 right-3 bottom-24 sm:absolute sm:left-0 sm:right-auto sm:bottom-full sm:mb-2 sm:w-96 z-50 rounded-2xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] shadow-2xl p-3.5 space-y-3 max-h-[72vh] overflow-y-auto"
                    >
                      {creatingPersona ? (
                        <form onSubmit={handleCreateCustomPersona} className="p-1 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[1rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                              Create Custom Persona
                            </span>
                            <button
                              type="button"
                              onClick={() => setCreatingPersona(false)}
                              aria-label="Cancel custom persona"
                              className="p-1.5 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <input
                            type="text"
                            value={personaName}
                            onChange={(e) => setPersonaName(e.target.value)}
                            placeholder="Persona Name (e.g. Rust Architect)"
                            required
                            className="w-full h-11 px-3.5 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                          />

                          <input
                            type="text"
                            value={personaDesc}
                            onChange={(e) => setPersonaDesc(e.target.value)}
                            placeholder="Short description (optional)"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                          />

                          <textarea
                            rows={3}
                            value={personaPrompt}
                            onChange={(e) => setPersonaPrompt(e.target.value)}
                            placeholder="System prompt instructions..."
                            required
                            className="w-full p-3 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] leading-relaxed text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                          />

                          <div className="flex justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setCreatingPersona(false)}
                              className="h-10 px-4 rounded-xl text-[0.875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.875rem] font-medium cursor-pointer"
                            >
                              Save Persona
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          {/* Agent Mode Section */}
                          <div className="space-y-2">
                            <div className="px-1 flex items-center justify-between gap-2">
                              <span className="text-[1rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2">
                                <Wand2 className="w-4 h-4 text-[#9B72CB] shrink-0" />
                                <span>Agent Mode</span>
                              </span>
                              <span className="text-[0.875rem] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                                {!agentSettings.enabled
                                  ? 'Off'
                                  : agentSettings.mode === 'autonomous-loop'
                                    ? 'Autonomous'
                                    : 'Optimizer'}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537]">
                              <button
                                type="button"
                                onClick={() => onSetAgentMode(false)}
                                className={`py-2.5 px-2 rounded-lg text-[0.96875rem] font-medium transition-colors cursor-pointer ${
                                  !agentSettings.enabled
                                    ? 'bg-white dark:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3] shadow-sm'
                                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                                }`}
                              >
                                Off
                              </button>
                              <button
                                type="button"
                                onClick={() => onSetAgentMode(true, 'prompt-optimizer')}
                                className={`py-2.5 px-2 rounded-lg text-[0.96875rem] font-medium transition-colors cursor-pointer ${
                                  agentSettings.enabled && agentSettings.mode === 'prompt-optimizer'
                                    ? 'bg-[#9B72CB]/20 text-[#7B4DB8] dark:text-[#D5B5FF] font-semibold'
                                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                                }`}
                              >
                                Optimizer
                              </button>
                              <button
                                type="button"
                                onClick={() => onSetAgentMode(true, 'autonomous-loop')}
                                className={`py-2.5 px-2 rounded-lg text-[0.96875rem] font-medium transition-colors cursor-pointer ${
                                  agentSettings.enabled && agentSettings.mode === 'autonomous-loop'
                                    ? 'bg-[#9B72CB]/20 text-[#7B4DB8] dark:text-[#D5B5FF] font-semibold'
                                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                                }`}
                              >
                                Autonomous
                              </button>
                            </div>
                          </div>

                          <div className="border-t border-[#DDE3EA] dark:border-[#333537]" />

                          {/* Personas / Profiles Section */}
                          <div className="space-y-1.5">
                            <div className="px-1 pb-0.5 flex items-center justify-between gap-2">
                              <span className="text-[1rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2">
                                <Sparkles className="w-4 h-4 text-[#4285F4] shrink-0" />
                                <span>Personas / Profiles</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => setCreatingPersona(true)}
                                className="text-[0.875rem] font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:underline cursor-pointer"
                              >
                                + New
                              </button>
                            </div>

                            <div className="space-y-1">
                              {personas.map((persona) => {
                                const selected = persona.id === activePersona?.id;
                                return (
                                  <div
                                    key={persona.id}
                                    className={`group flex items-center gap-1.5 rounded-xl transition-colors ${
                                      selected
                                        ? 'bg-[#D3E3FD] dark:bg-[#004A77]/55 text-[#041E49] dark:text-[#C2E7FF]'
                                        : 'hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3]'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      role="menuitemradio"
                                      aria-checked={selected}
                                      onClick={() => {
                                        onSelectPersona(persona);
                                        setToolsOpen(false);
                                      }}
                                      className="flex-1 min-w-0 px-3 py-2.5 text-left cursor-pointer"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-[0.96875rem] font-medium truncate">
                                          {persona.name}
                                        </span>
                                      </div>
                                      <p className="text-[0.875rem] opacity-80 leading-snug line-clamp-2 mt-0.5">
                                        {persona.description}
                                      </p>
                                    </button>
                                    {selected && <Check className="w-4 h-4 mr-2.5 shrink-0" />}
                                    {!persona.isBuiltin && (
                                      <button
                                        type="button"
                                        onClick={() => onDeletePersona(persona.id)}
                                        aria-label={`Delete persona ${persona.name}`}
                                        className="p-2 mr-1 rounded-lg text-[#5F6368] hover:text-rose-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            {onOpenMarketplace && (
                              <div className="pt-1.5 border-t border-[#DDE3EA]/80 dark:border-[#333537]/80">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setToolsOpen(false);
                                    onOpenMarketplace();
                                  }}
                                  className="w-full px-3 py-2.5 rounded-xl text-left text-[0.875rem] font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] transition-colors cursor-pointer"
                                >
                                  Browse Library →
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Quiet Context Meter & Smart Compaction inside popover */}
                          {estimatedTokens > 0 && (
                            <>
                              <div className="border-t border-[#DDE3EA] dark:border-[#333537]" />
                              <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
                                <span
                                  className={`text-[0.875rem] font-mono tabular-nums ${
                                    highContextUsage
                                      ? 'text-amber-600 dark:text-amber-300 font-medium'
                                      : 'text-[#5F6368] dark:text-[#9AA0A6]'
                                  }`}
                                >
                                  Context: {formatTokenCount(estimatedTokens)} / {formatTokenCount(contextWindow)}
                                </span>
                                {canCompact && (
                                  <button
                                    type="button"
                                    disabled={isCompacting || isBusy}
                                    onClick={() => {
                                      setToolsOpen(false);
                                      onCompactChat();
                                    }}
                                    className="py-2 px-3 rounded-xl bg-[#F0F4F9] dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] text-[0.875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
                                  >
                                    {isCompacting ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Minimize2 className="w-3.5 h-3.5" />
                                    )}
                                    <span>Compact Chat</span>
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* 4. Compact Hybrid Thinking Mode Pill (cycles Fast -> Think -> Deep) */}
              <button
                type="button"
                data-testid="thinking-mode-toggle"
                onClick={onCycleThinkingMode}
                title={`${thinkingConfig.tooltip} (click to switch)`}
                aria-label={`Thinking mode: ${thinkingConfig.label}. Click to cycle`}
                className={`h-8 px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  currentThinkingMode === 'off'
                    ? 'border-[#DDE3EA] dark:border-[#333537] text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                    : currentThinkingMode === 'high'
                      ? 'border-[#9B72CB]/45 bg-[#9B72CB]/12 text-[#7B4DB8] dark:text-[#C59EF7] hover:bg-[#9B72CB]/18'
                      : 'border-[#4285F4]/35 bg-[#4285F4]/10 text-[#1A73E8] dark:text-[#8AB4F8] hover:bg-[#4285F4]/15'
                }`}
              >
                {currentThinkingMode === 'off' ? (
                  <Zap className="w-3.5 h-3.5 shrink-0" />
                ) : currentThinkingMode === 'high' ? (
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Brain className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{thinkingConfig.label}</span>
              </button>

              {/* 5. Compact Multi-Source Live Search Pill (GitHub, HF, Wiki, Reddit, Web) */}
              {onToggleLiveSearch && (
                <button
                  type="button"
                  data-testid="live-search-toggle"
                  onClick={onToggleLiveSearch}
                  aria-pressed={Boolean(agentSettings.liveSearchEnabled)}
                  title={
                    agentSettings.liveSearchEnabled
                      ? 'Live Search ON — searches GitHub, Hugging Face, Wikipedia, Reddit & Web with verified URLs'
                      : 'Enable Live Search (GitHub, Hugging Face, Wikipedia, Reddit & Web)'
                  }
                  aria-label={
                    agentSettings.liveSearchEnabled
                      ? 'Live Search enabled. Click to turn off'
                      : 'Live Search disabled. Click to turn on'
                  }
                  className={`h-8 px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                    agentSettings.liveSearchEnabled
                      ? 'border-[#4285F4]/40 bg-[#4285F4]/12 text-[#1A73E8] dark:text-[#8AB4F8] hover:bg-[#4285F4]/18'
                      : 'border-[#DDE3EA] dark:border-[#333537] text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Search</span>
                </button>
              )}
            </div>

            {/* Right Side: ONLY 2 compact icons (Mic 32px + Send/Stop 36px) */}
            <div className="flex flex-nowrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleToggleVoice}
                aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                title={isListening ? 'Listening… tap to stop' : 'Voice Input'}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                  isListening
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={isBusy ? onStop : handleSubmit}
                disabled={!isBusy && !value.trim() && attachments.length === 0}
                aria-label={isBusy ? 'Stop streaming response' : 'Send message'}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-all duration-150 shrink-0 cursor-pointer ${
                  isBusy
                    ? 'bg-[#1F1F1F] dark:bg-[#E3E3E3] text-white dark:text-[#131314] hover:opacity-90'
                    : value.trim() || attachments.length > 0
                      ? 'bg-[#1A73E8] hover:bg-[#1765CC] text-white shadow-sm'
                      : 'bg-[#DDE3EA] dark:bg-[#282A2C] text-[#5F6368] dark:text-[#9AA0A6] opacity-60 cursor-not-allowed'
                }`}
              >
                {isBusy ? (
                  <Square className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <ArrowUp className="w-4 h-4 stroke-[2.25]" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
