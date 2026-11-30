import { useState } from 'react';
import {
  Brain,
  Check,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  AgentModeSettings,
  MemoryItem,
  PersonaProfile,
  SecuritySettings,
  SlashCommand,
} from '../types';
import { DEFAULT_AGENT_SETTINGS } from '../utils/storage';
import { generateSalt, hashPin, verifyPin } from '../utils/cryptoUtils';
import {
  MEMORY_PROMPT_LIMITS,
  estimateActiveMemoryTokens,
  normalizeMemoryCategory,
  selectMemoriesForPrompt,
} from '../utils/memoryUtils';

/* ======================== 1. MODEL PARAMETERS TAB ======================== */

interface ModelParametersPanelProps {
  agentSettings: AgentModeSettings;
  onUpdateAgentSettings: (next: AgentModeSettings) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ModelParametersPanel({
  agentSettings,
  onUpdateAgentSettings,
  onToast,
}: ModelParametersPanelProps) {
  const handleReset = () => {
    onUpdateAgentSettings({
      ...agentSettings,
      temperature: DEFAULT_AGENT_SETTINGS.temperature,
      topP: DEFAULT_AGENT_SETTINGS.topP,
      maxTokens: DEFAULT_AGENT_SETTINGS.maxTokens,
      repeatPenalty: DEFAULT_AGENT_SETTINGS.repeatPenalty,
      enableThinking: DEFAULT_AGENT_SETTINGS.enableThinking,
    });
    onToast('info', 'Restored default model parameters.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-[#4285F4]" />
            <span>Model Parameters</span>
          </h3>
          <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
            Fine-tune sampling behavior, output token budget, and reasoning mode for your custom endpoints.
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="h-10 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Reset Defaults</span>
        </button>
      </div>

      <div className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 p-4 sm:p-6 space-y-6">
        {/* Temperature */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[0.9375rem] sm:text-[0.96875rem]">
            <label htmlFor="param-temp" className="font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
              Temperature
            </label>
            <span className="font-mono tabular-nums text-[#5F6368] dark:text-[#9AA0A6]">
              {agentSettings.temperature.toFixed(2)}
            </span>
          </div>
          <input
            id="param-temp"
            type="range"
            min={0}
            max={1.5}
            step={0.05}
            value={Math.min(1.5, agentSettings.temperature)}
            onChange={(e) =>
              onUpdateAgentSettings({ ...agentSettings, temperature: Number(e.target.value) })
            }
            className="w-full accent-[#1A73E8] cursor-pointer"
          />
          <p className="text-[0.875rem] sm:text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
            Lower values produce more deterministic answers; higher values increase creativity.
          </p>
        </div>

        {/* Top-P */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[0.9375rem] sm:text-[0.96875rem]">
            <label htmlFor="param-top-p" className="font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
              Top-P (Nucleus Sampling)
            </label>
            <span className="font-mono tabular-nums text-[#5F6368] dark:text-[#9AA0A6]">
              {agentSettings.topP.toFixed(2)}
            </span>
          </div>
          <input
            id="param-top-p"
            type="range"
            min={0.1}
            max={1.0}
            step={0.05}
            value={agentSettings.topP}
            onChange={(e) =>
              onUpdateAgentSettings({ ...agentSettings, topP: Number(e.target.value) })
            }
            className="w-full accent-[#1A73E8] cursor-pointer"
          />
        </div>

        {/* Repeat Penalty */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[0.9375rem] sm:text-[0.96875rem]">
            <label htmlFor="param-repeat" className="font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
              Repeat Penalty
            </label>
            <span className="font-mono tabular-nums text-[#5F6368] dark:text-[#9AA0A6]">
              {agentSettings.repeatPenalty.toFixed(2)}
            </span>
          </div>
          <input
            id="param-repeat"
            type="range"
            min={1.0}
            max={1.5}
            step={0.05}
            value={agentSettings.repeatPenalty}
            onChange={(e) =>
              onUpdateAgentSettings({ ...agentSettings, repeatPenalty: Number(e.target.value) })
            }
            className="w-full accent-[#1A73E8] cursor-pointer"
          />
        </div>

        {/* Max Tokens */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[0.9375rem] sm:text-[0.96875rem]">
            <label htmlFor="param-max-tokens" className="font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
              Max Tokens
            </label>
            <span className="font-mono tabular-nums text-[#5F6368] dark:text-[#9AA0A6]">
              {agentSettings.maxTokens.toLocaleString()}
            </span>
          </div>
          <input
            type="range"
            aria-label="Max Tokens slider"
            min={256}
            max={8192}
            step={256}
            value={Math.min(8192, Math.max(256, agentSettings.maxTokens))}
            onChange={(e) =>
              onUpdateAgentSettings({ ...agentSettings, maxTokens: Number(e.target.value) })
            }
            className="w-full accent-[#1A73E8] cursor-pointer"
          />
          <input
            id="param-max-tokens"
            type="number"
            min={128}
            max={131072}
            step={128}
            value={agentSettings.maxTokens}
            onChange={(e) =>
              onUpdateAgentSettings({
                ...agentSettings,
                maxTokens: Math.max(128, Number(e.target.value) || DEFAULT_AGENT_SETTINGS.maxTokens),
              })
            }
            className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
          />
          <p className="text-[0.875rem] sm:text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
            Generous default ({DEFAULT_AGENT_SETTINGS.maxTokens}) prevents replies from cutting off prematurely while still obeying explicit length instructions.
          </p>
        </div>

        {/* Thinking Mode Toggle */}
        <label className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-white/80 dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] cursor-pointer">
          <div className="flex items-center gap-3 min-w-0">
            <Brain className="w-5 h-5 text-[#9B72CB] shrink-0" />
            <div>
              <div className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                Thinking Mode
              </div>
              <div className="text-[0.8125rem] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                chat_template_kwargs.enable_thinking: {agentSettings.enableThinking ? 'true' : 'false'}
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={agentSettings.enableThinking}
            onChange={(e) =>
              onUpdateAgentSettings({ ...agentSettings, enableThinking: e.target.checked })
            }
            aria-label="Toggle Thinking Mode"
            className="w-5 h-5 accent-[#9B72CB] cursor-pointer shrink-0"
          />
        </label>
      </div>
    </div>
  );
}

/* ======================== 2. MEMORY & CONTEXT TAB ======================== */

interface MemoryPanelProps {
  memories: MemoryItem[];
  autoSaveMemories: boolean;
  isConsolidating?: boolean;
  onToggleAutoSave: (enabled: boolean) => void;
  onAddMemory: (content: string, category: string) => void;
  onUpdateMemory: (memory: MemoryItem) => void;
  onDeleteMemory: (id: string) => void;
  onConsolidateMemories?: () => void;
}

export function MemoryPanel({
  memories,
  autoSaveMemories,
  isConsolidating = false,
  onToggleAutoSave,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onConsolidateMemories,
}: MemoryPanelProps) {
  const [draft, setDraft] = useState('');
  const [category, setCategory] = useState('preference');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const enabledCount = memories.filter((m) => m.enabled && m.content.trim()).length;
  const totalTokens = estimateActiveMemoryTokens(memories);
  const promptPreviewCount = selectMemoriesForPrompt(memories).length;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onAddMemory(draft.trim(), category);
    setDraft('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] flex items-center gap-2">
          <Brain className="w-5 h-5 text-[#9B72CB]" />
          <span>Self-Learn & Distilled Memory (27B Ready)</span>
        </h3>
        <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
          Automatically learns all memory types, merges duplicates, and injects only the sharpest{' '}
          {MEMORY_PROMPT_LIMITS.MAX_ITEMS_PER_PROMPT} items (~{MEMORY_PROMPT_LIMITS.MAX_TOKENS_PER_PROMPT} tokens max) so your 27B model stays fast and focused.
        </p>
      </div>

      <label className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 cursor-pointer">
        <div>
          <div className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
            Auto-Learn &amp; Distill Memories
          </div>
          <div className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 leading-relaxed">
            Quietly extracts Profile, Preferences, Tech Stack, Projects &amp; Rules/Corrections after each reply, updates conflicts, and auto-compresses excess items.
          </div>
        </div>
        <input
          type="checkbox"
          checked={autoSaveMemories}
          onChange={(e) => onToggleAutoSave(e.target.checked)}
          className="w-5 h-5 accent-[#9B72CB] cursor-pointer shrink-0"
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/30 dark:bg-[#1E1F20]/50">
        <div className="text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6]">
          <span className="font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">{enabledCount}</span>{' '}
          active ({promptPreviewCount} per-prompt · ~{totalTokens} tokens total)
        </div>
        {onConsolidateMemories && (
          <button
            type="button"
            disabled={isConsolidating || enabledCount < 2}
            onClick={onConsolidateMemories}
            className="h-9 px-3.5 rounded-xl border border-[#DDE3EA] dark:border-[#333537] bg-white dark:bg-[#131314] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] disabled:opacity-45 text-[0.875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {isConsolidating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9B72CB]" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-[#9B72CB]" />
            )}
            <span>{isConsolidating ? 'Refining...' : 'Refine & Compress Now'}</span>
          </button>
        )}
      </div>

      <form onSubmit={handleAdd} className="space-y-3">
        <textarea
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && draft.trim()) {
              e.preventDefault();
              onAddMemory(draft.trim(), category);
              setDraft('');
            }
          }}
          placeholder="Add a fact, rule, or preference (e.g. Runs Qwen 27B on Kaggle T4 GPUs, keep answers concise...)"
          aria-label="New memory fact or preference"
          className="w-full min-h-[88px] px-4 py-3 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-[1rem] leading-6 text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/70 dark:placeholder:text-[#9AA0A6]/60 resize-y focus:outline-none focus:border-[#4285F4]"
        />
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Memory category"
            className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer"
          >
            <option value="preference">Preference</option>
            <option value="profile">Profile</option>
            <option value="stack">Tech Stack</option>
            <option value="project">Project</option>
            <option value="rule">Rule / Correction</option>
          </select>
          <button
            type="submit"
            disabled={!draft.trim()}
            className="h-11 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] disabled:opacity-45 text-white text-[0.9375rem] font-medium inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Memory</span>
          </button>
        </div>
      </form>

      <div className="space-y-2.5">
        {memories.length === 0 ? (
          <div className="p-6 rounded-2xl border border-dashed border-[#DDE3EA] dark:border-[#333537] text-center text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6]">
            No memories stored yet. Add your stack, hardware, or preferred style above.
          </div>
        ) : (
          memories.map((mem) => (
            <div
              key={mem.id}
              className="flex items-start gap-3 p-4 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70"
            >
              <input
                type="checkbox"
                checked={mem.enabled}
                onChange={(e) => onUpdateMemory({ ...mem, enabled: e.target.checked, updatedAt: Date.now() })}
                aria-label={`Enable memory: ${mem.content}`}
                className="mt-1 w-4.5 h-4.5 accent-[#9B72CB] cursor-pointer"
              />
              <div className="flex-1 min-w-0">
                {editingId === mem.id ? (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && editDraft.trim()) {
                          e.preventDefault();
                          onUpdateMemory({ ...mem, content: editDraft.trim(), updatedAt: Date.now() });
                          setEditingId(null);
                        }
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      autoFocus
                      className="w-full min-h-[68px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#131314] border border-[#4285F4] text-[1rem] leading-6 text-[#1F1F1F] dark:text-[#E3E3E3] resize-y focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="h-9 px-3.5 rounded-lg text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (editDraft.trim()) {
                            onUpdateMemory({ ...mem, content: editDraft.trim(), updatedAt: Date.now() });
                          }
                          setEditingId(null);
                        }}
                        className="h-9 px-4 rounded-lg bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.875rem] font-medium cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p
                      className={`text-[0.9375rem] sm:text-[0.96875rem] leading-relaxed ${
                        mem.enabled
                          ? 'text-[#1F1F1F] dark:text-[#E3E3E3]'
                          : 'text-[#5F6368] dark:text-[#9AA0A6] line-through'
                      }`}
                    >
                      {mem.content}
                    </p>
                    <span className="inline-block mt-1 text-[0.8125rem] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                      {normalizeMemoryCategory(mem.category)}
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(mem.id);
                    setEditDraft(mem.content);
                  }}
                  aria-label="Edit memory"
                  className="p-2 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteMemory(mem.id)}
                  aria-label="Delete memory"
                  className="p-2 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ======================== 3. PERSONAS TAB ======================== */

interface PersonasPanelProps {
  personas: PersonaProfile[];
  activePersonaId: string;
  onSelectPersona: (persona: PersonaProfile) => void;
  onCreatePersona: (persona: Omit<PersonaProfile, 'id'>) => void;
  onDeletePersona: (personaId: string) => void;
}

export function PersonasPanel({
  personas,
  activePersonaId,
  onSelectPersona,
  onCreatePersona,
  onDeletePersona,
}: PersonasPanelProps) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [temperature, setTemperature] = useState(0.7);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !systemPrompt.trim()) return;
    onCreatePersona({
      name: name.trim(),
      description: description.trim() || 'Custom system persona',
      systemPrompt: systemPrompt.trim(),
      temperature,
      isBuiltin: false,
    });
    setName('');
    setDescription('');
    setSystemPrompt('');
    setTemperature(0.7);
    setCreating(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#4285F4]" />
            <span>Personas &amp; Profiles</span>
          </h3>
          <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
            Switch built-in personas for your chats or add your own custom profiles.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((prev) => !prev)}
          className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New Persona</span>
        </button>
      </div>

      {creating && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 p-4 sm:p-5 space-y-3.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Persona Name (e.g. Rust Architect)"
              required
              className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3]"
            />
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description (optional)"
              className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3]"
            />
          </div>
          <textarea
            rows={4}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder="System prompt instructions..."
            required
            className="w-full p-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3]"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6]">
              <span>Default Temp</span>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-28 accent-[#1A73E8]"
              />
              <span className="font-mono tabular-nums">{temperature.toFixed(2)}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="h-10 px-4 rounded-xl text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium cursor-pointer"
              >
                Save Persona
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {personas.map((persona) => {
          const isActive = persona.id === activePersonaId;

          return (
            <div
              key={persona.id}
              className={`rounded-2xl border p-4 transition-colors ${
                isActive
                  ? 'border-[#4285F4] bg-[#4285F4]/10'
                  : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onSelectPersona(persona)}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                      {persona.name}
                    </span>
                    <span className="text-[0.8125rem] font-mono tabular-nums text-[#5F6368] dark:text-[#9AA0A6]">
                      T={persona.temperature.toFixed(2)}
                    </span>
                    {isActive && (
                      <span className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-[#1A73E8] dark:text-[#8AB4F8]">
                        <Check className="w-3.5 h-3.5" />
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
                    {persona.description}
                  </p>
                </button>

                {!persona.isBuiltin && (
                  <button
                    type="button"
                    onClick={() => onDeletePersona(persona.id)}
                    aria-label={`Delete persona ${persona.name}`}
                    className="p-2 rounded-xl text-[#5F6368] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ======================== 4. SLASH COMMANDS TAB ======================== */

interface SlashCommandsPanelProps {
  commands: SlashCommand[];
  onAddCommand: (cmd: Omit<SlashCommand, 'id'>) => void;
  onDeleteCommand: (id: string) => void;
}

export function SlashCommandsPanel({
  commands,
  onAddCommand,
  onDeleteCommand,
}: SlashCommandsPanelProps) {
  const [trigger, setTrigger] = useState('');
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTrigger = trigger.trim().replace(/^\/*/, '/').toLowerCase();
    if (!cleanTrigger || cleanTrigger === '/' || !template.trim()) return;
    onAddCommand({
      trigger: cleanTrigger,
      label: label.trim() || cleanTrigger,
      description: description.trim() || 'Custom prompt template',
      template: template.trim() + '\n\n',
      isBuiltin: false,
    });
    setTrigger('');
    setLabel('');
    setDescription('');
    setTemplate('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] flex items-center gap-2">
          <Terminal className="w-5 h-5 text-[#4285F4]" />
          <span>Slash Commands &amp; Prompt Templates</span>
        </h3>
        <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
          Type <code className="font-mono">/</code> at the start of the composer to insert reusable templates instantly.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 p-4 sm:p-5 space-y-3.5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={trigger}
            onChange={(e) => setTrigger(e.target.value)}
            placeholder="/review"
            required
            className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3]"
          />
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Code Review"
            className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3]"
          />
        </div>
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Short description shown in command menu"
          className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3]"
        />
        <textarea
          rows={3}
          value={template}
          onChange={(e) => setTemplate(e.target.value)}
          placeholder="Prompt prefix injected when selected..."
          required
          className="w-full p-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3]"
        />
        <button
          type="submit"
          className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Slash Command</span>
        </button>
      </form>

      <div className="space-y-2.5">
        {commands.map((cmd) => (
          <div
            key={cmd.id}
            className="flex items-start justify-between gap-3 p-4 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-mono text-[0.875rem] font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
                  {cmd.trigger}
                </span>
                <span className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                  {cmd.label}
                </span>
              </div>
              <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
                {cmd.description}
              </p>
            </div>
            {!cmd.isBuiltin && (
              <button
                type="button"
                onClick={() => onDeleteCommand(cmd.id)}
                aria-label={`Delete command ${cmd.trigger}`}
                className="p-2 rounded-lg text-[#5F6368] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ======================== 5. SECURITY (PIN LOCK) TAB ======================== */

interface SecurityPanelProps {
  security: SecuritySettings;
  onUpdateSecurity: (next: SecuritySettings) => void;
  onLockNow: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function SecurityPanel({
  security,
  onUpdateSecurity,
  onLockNow,
  onToast,
}: SecurityPanelProps) {
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [error, setError] = useState('');

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{4,6}$/.test(newPin)) {
      setError('PIN must be 4 to 6 digits.');
      return;
    }
    if (newPin !== confirmPin) {
      setError('PIN confirmation does not match.');
      return;
    }
    if (security.pinEnabled) {
      const ok = await verifyPin(currentPin, security.pinSalt, security.pinHash);
      if (!ok) {
        setError('Current PIN is incorrect.');
        return;
      }
    }

    const salt = generateSalt();
    const hash = await hashPin(newPin, salt);
    onUpdateSecurity({ pinEnabled: true, pinHash: hash, pinSalt: salt });
    setNewPin('');
    setConfirmPin('');
    setCurrentPin('');
    onToast('success', 'App PIN Lock enabled (stored as SHA-256 hash).');
  };

  const handleDisablePin = async () => {
    setError('');
    const ok = await verifyPin(currentPin, security.pinSalt, security.pinHash);
    if (!ok) {
      setError('Enter your current PIN to disable App PIN Lock.');
      return;
    }
    onUpdateSecurity({ pinEnabled: false, pinHash: '', pinSalt: '' });
    setCurrentPin('');
    onToast('info', 'App PIN Lock disabled.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-500" />
          <span>Security &amp; Session Controls</span>
        </h3>
        <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
          Protect your personal AI workspace with an optional 4–6 digit PIN (stored only as a salted SHA-256 hash).
        </p>
      </div>

      <form
        onSubmit={handleSetPin}
        className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <span className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
            App PIN Lock
          </span>
          <span
            className={`text-[0.875rem] font-medium ${
              security.pinEnabled
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-[#5F6368] dark:text-[#9AA0A6]'
            }`}
          >
            {security.pinEnabled ? 'Active' : 'Off'}
          </span>
        </div>

        {security.pinEnabled && (
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={currentPin}
            onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
            placeholder="Current PIN"
            className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3]"
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={newPin}
            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
            placeholder="New 4–6 digit PIN"
            className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3]"
          />
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={confirmPin}
            onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
            placeholder="Confirm PIN"
            className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3]"
          />
        </div>

        {error && (
          <p role="alert" className="text-[0.9375rem] text-rose-500">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium cursor-pointer"
          >
            {security.pinEnabled ? 'Update PIN' : 'Enable PIN Lock'}
          </button>
          {security.pinEnabled && (
            <>
              <button
                type="button"
                onClick={onLockNow}
                className="h-10 px-4 rounded-xl bg-white dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>Lock Now</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDisablePin()}
                className="h-10 px-4 rounded-xl border border-rose-500/35 text-rose-500 hover:bg-rose-500/10 text-[0.9375rem] font-medium cursor-pointer"
              >
                Disable PIN
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
