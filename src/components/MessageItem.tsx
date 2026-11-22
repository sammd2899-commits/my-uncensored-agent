import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileText,
  GitBranch,
  Link2,
  ListChecks,
  Loader2,
  Pencil,
  RefreshCw,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import type { ArtifactPreview, ChatMessage } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SparkleIcon } from './SparkleIcon';

interface MessageItemProps {
  message: ChatMessage;
  isStreaming: boolean;
  compactMode: boolean;
  onCopy: (text: string) => void;
  onEditUserMessage: (messageId: string, newText: string) => void;
  onRetryError: (assistantMessageId: string) => void;
  onForkFromMessage: (messageId: string) => void;
  onPreviewArtifact: (artifact: ArtifactPreview) => void;
  onOpenQuickUrl: () => void;
}

export function MessageItem({
  message,
  isStreaming,
  compactMode,
  onCopy,
  onEditUserMessage,
  onRetryError,
  onForkFromMessage,
  onPreviewArtifact,
  onOpenQuickUrl,
}: MessageItemProps) {
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(message.content);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(true);
  const [openToolIds, setOpenToolIds] = useState<Record<string, boolean>>({});
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      if (isSpeaking && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [isSpeaking]);

  const handleCopy = () => {
    onCopy(message.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleToggleReadAloud = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const plain = message.content.replace(/```[\s\S]*?```/g, ' Code block omitted. ').replace(/[#*_`>]/g, '');
    const utterance = new SpeechSynthesisUtterance(plain);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleSaveEdit = () => {
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    setIsEditing(false);
    onEditUserMessage(message.id, trimmed);
  };

  if (message.role === 'user') {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className={`flex flex-col items-end ${compactMode ? 'py-2' : 'py-3.5'}`}
      >
        {isEditing ? (
          <div className="w-full max-w-[680px] rounded-2xl bg-[#F0F4F9] dark:bg-[#1E1F20] border border-[#4285F4]/60 p-3.5">
            <textarea
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              rows={3}
              aria-label="Edit message"
              className="w-full bg-transparent text-[0.96875rem] sm:text-[1rem] leading-7 text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none resize-y"
            />
            <div className="flex items-center justify-end gap-2 mt-2">
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  setEditDraft(message.content);
                }}
                className="h-9 px-3.5 rounded-full text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="h-9 px-4 rounded-full text-xs font-medium bg-[#1A73E8] hover:bg-[#1765CC] text-white cursor-pointer"
              >
                Update & Send
              </button>
            </div>
          </div>
        ) : (
          <div className="group flex flex-col items-end max-w-[88%] sm:max-w-[78%]">
            {message.attachments && message.attachments.length > 0 && (
              <div className="flex flex-wrap justify-end gap-1.5 mb-1.5">
                {message.attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F0F4F9] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-[0.6875rem] font-mono text-[#5F6368] dark:text-[#9AA0A6]"
                  >
                    <FileText className="w-3 h-3 text-[#4285F4]" />
                    <span className="truncate max-w-[160px]">{att.name}</span>
                  </span>
                ))}
              </div>
            )}
            <div className="px-4 sm:px-5 py-3 rounded-3xl rounded-tr-lg bg-[#E9EEF6] dark:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3] text-[0.96875rem] sm:text-[1rem] leading-7 whitespace-pre-wrap break-words">
              {message.content}
            </div>
            <div className="flex items-center gap-1 mt-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={() => {
                  setEditDraft(message.content);
                  setIsEditing(true);
                }}
                aria-label="Edit user message"
                title="Edit"
                className="p-1.5 rounded-full text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Copy user message"
                title="Copy"
                className="p-1.5 rounded-full text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onForkFromMessage(message.id)}
                aria-label="Fork conversation from here"
                title="Fork from here"
                className="p-1.5 rounded-full text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors cursor-pointer"
              >
                <GitBranch className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </motion.div>
    );
  }

  // Assistant Message
  const phaseLabel =
    message.phase === 'optimizing'
      ? 'Optimizing prompt...'
      : message.phase === 'planning'
        ? 'Planning autonomous steps...'
        : message.phase === 'executing'
          ? 'Executing autonomous plan...'
          : message.phase === 'tools'
            ? 'Running client tools...'
            : 'Thinking...';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className={`flex items-start gap-3 sm:gap-4 ${compactMode ? 'py-2.5' : 'py-4'}`}
    >
      {/* 4-point Sparkle Avatar */}
      <div className="shrink-0 mt-0.5 w-7 h-7 flex items-center justify-center">
        <SparkleIcon size={24} animated={isStreaming} gradient />
      </div>

      <div className="flex-1 min-w-0 space-y-2.5">
        {/* Autonomous Loop Multi-Step Progress Card */}
        {message.autonomousSteps && message.autonomousSteps.length > 0 && (
          <div className="rounded-2xl border border-[#9B72CB]/35 bg-[#F0F4F9]/75 dark:bg-[#1E1F20] overflow-hidden">
            <button
              type="button"
              onClick={() => setStepsOpen((prev) => !prev)}
              aria-expanded={stepsOpen}
              className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left text-xs hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]/80 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <ListChecks className="w-3.5 h-3.5 text-[#9B72CB] shrink-0" />
                <span className="font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                  Autonomous Plan ({message.autonomousSteps.filter((s) => s.status === 'done').length}/{message.autonomousSteps.length} steps)
                </span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#5F6368] dark:text-[#9AA0A6] shrink-0 transition-transform ${
                  stepsOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {stepsOpen && (
              <div className="px-3.5 pb-3 pt-1.5 border-t border-[#DDE3EA] dark:border-[#333537]/80 space-y-2">
                {message.autonomousSteps.map((step) => (
                  <div key={step.id} className="text-xs space-y-1">
                    <div className="flex items-start gap-2">
                      {step.status === 'running' ? (
                        <Loader2 className="w-3.5 h-3.5 text-[#9B72CB] animate-spin shrink-0 mt-0.5" />
                      ) : step.status === 'done' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      ) : step.status === 'error' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                      ) : (
                        <span className="w-3.5 h-3.5 rounded-full border border-[#9AA0A6]/50 shrink-0 mt-0.5" />
                      )}
                      <span className="font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                        {step.index}. {step.title}
                      </span>
                    </div>
                    {step.output && (
                      <p className="pl-5.5 text-[0.6875rem] text-[#5F6368] dark:text-[#9AA0A6] whitespace-pre-wrap leading-relaxed line-clamp-4">
                        {step.output}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Client Tool Calls ("Used tool: ...") */}
        {message.toolCalls && message.toolCalls.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {message.toolCalls.map((tc) => {
              const isOpen = Boolean(openToolIds[tc.id]);
              return (
                <div
                  key={tc.id}
                  className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/75 dark:bg-[#1E1F20] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setOpenToolIds((prev) => ({ ...prev, [tc.id]: !prev[tc.id] }))
                    }
                    aria-expanded={isOpen}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left text-xs hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]/80 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      {tc.status === 'running' ? (
                        <Loader2 className="w-3.5 h-3.5 text-[#4285F4] animate-spin shrink-0" />
                      ) : (
                        <Wrench className="w-3.5 h-3.5 text-[#4285F4] shrink-0" />
                      )}
                      <span className="font-medium text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
                        Used tool: <span className="font-mono">{tc.name}</span>
                      </span>
                      <span
                        className={`text-[0.625rem] font-mono shrink-0 ${
                          tc.status === 'error'
                            ? 'text-rose-500'
                            : tc.status === 'done'
                              ? 'text-emerald-500'
                              : 'text-[#4285F4]'
                        }`}
                      >
                        · {tc.status}
                      </span>
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[#5F6368] dark:text-[#9AA0A6] shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-3.5 pb-3 pt-2 border-t border-[#DDE3EA] dark:border-[#333537]/80 space-y-2 text-[0.6875rem] font-mono">
                      <div>
                        <div className="text-[#5F6368] dark:text-[#9AA0A6] mb-0.5">Arguments</div>
                        <pre className="p-2 rounded-lg bg-white dark:bg-[#131314] text-[#1F1F1F] dark:text-[#E3E3E3] overflow-x-auto whitespace-pre-wrap">
                          {tc.args}
                        </pre>
                      </div>
                      {tc.result && (
                        <div>
                          <div className="text-[#5F6368] dark:text-[#9AA0A6] mb-0.5">Output</div>
                          <pre className="p-2 rounded-lg bg-white dark:bg-[#131314] text-[#1F1F1F] dark:text-[#E3E3E3] overflow-x-auto max-h-48 whitespace-pre-wrap">
                            {tc.result}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Collapsible Thinking Process Accordion (<think> or reasoning_content) */}
        {Boolean(message.reasoning) && (
          <div className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/60 dark:bg-[#1E1F20]/80 overflow-hidden">
            <button
              type="button"
              onClick={() => setThinkingOpen((prev) => !prev)}
              aria-expanded={thinkingOpen}
              className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left text-xs hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]/80 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-[#5F6368] dark:text-[#9AA0A6]">
                <Brain className="w-3.5 h-3.5 text-[#4285F4]" />
                <span className="font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                  {message.isThinking && isStreaming ? 'Thinking process…' : 'Thinking process'}
                </span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#5F6368] dark:text-[#9AA0A6] transition-transform ${
                  thinkingOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {thinkingOpen && (
              <div className="px-3.5 pb-3 pt-2 border-t border-[#DDE3EA] dark:border-[#333537]/80 text-xs leading-relaxed text-[#5F6368] dark:text-[#9AA0A6] whitespace-pre-wrap font-mono">
                {message.reasoning}
              </div>
            )}
          </div>
        )}

        {/* Waiting across Step 1 / Autonomous Loop / Tools / Step 2 */}
        {isStreaming && !message.content && !message.error && (
          <div className="py-1 text-sm text-[#5F6368] dark:text-[#9AA0A6] flex items-center gap-2">
            <span>{phaseLabel}</span>
          </div>
        )}

        {/* Main Markdown Content */}
        {Boolean(message.content) && (
          <MarkdownRenderer
            content={message.content}
            onPreviewArtifact={onPreviewArtifact}
          />
        )}

        {/* Actionable Error Banner */}
        {message.error && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 space-y-2.5"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-rose-700 dark:text-rose-200">
                  {message.error.message}
                </p>
                {message.error.hint && (
                  <p className="text-xs text-rose-700/85 dark:text-rose-200/80 mt-1 leading-relaxed">
                    {message.error.hint}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onRetryError(message.id)}
                className="h-9 px-3.5 rounded-full bg-white dark:bg-[#282A2C] hover:bg-[#F0F4F9] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={onOpenQuickUrl}
                className="h-9 px-3.5 rounded-full bg-[#1A73E8] hover:bg-[#1765CC] text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Update Endpoint URL</span>
              </button>
            </div>
          </div>
        )}

        {/* Bottom Action Bar */}
        {!isStreaming && (Boolean(message.content) || Boolean(message.error)) && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[#5F6368] dark:text-[#9AA0A6]">
            {Boolean(message.content) && (
              <>
                <button
                  type="button"
                  onClick={handleCopy}
                  aria-label="Copy response"
                  title="Copy response"
                  className="h-8 px-2.5 rounded-full hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="text-emerald-500">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleToggleReadAloud}
                  aria-label={isSpeaking ? 'Stop reading aloud' : 'Read response aloud'}
                  title={isSpeaking ? 'Stop reading' : 'Read Aloud'}
                  className={`h-8 px-2.5 rounded-full hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer ${
                    isSpeaking
                      ? 'text-[#4285F4]'
                      : 'hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                  }`}
                >
                  {isSpeaking ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5" />
                      <span>Stop</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Read</span>
                    </>
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => onForkFromMessage(message.id)}
              aria-label="Fork conversation from here"
              title="Fork from here"
              className="h-8 px-2.5 rounded-full hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Fork</span>
            </button>

            {message.modelId && (
              <span className="ml-auto text-[0.6875rem] font-mono text-[#5F6368]/80 dark:text-[#9AA0A6]/75 truncate max-w-[160px] sm:max-w-[200px]">
                {message.modelId}
              </span>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}
