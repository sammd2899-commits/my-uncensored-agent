import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Timer,
  Trash2,
  Zap,
} from 'lucide-react';
import type { ApiMode, CustomEndpoint, EndpointStatus } from '../types';
import { normalizeEndpointUrl, slugifyProviderId } from '../utils/endpointUtils';
import { testEndpointConnection } from '../services/apiClient';
import { KaggleSetupGuideModal } from './KaggleSetupGuideModal';

const API_MODES: Array<{ value: ApiMode; label: string }> = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'chat-completions', label: 'Chat Completions' },
  { value: 'responses', label: 'Responses API' },
  { value: 'anthropic-messages', label: 'Anthropic Messages' },
];

interface EndpointFormState {
  id: string | null;
  name: string;
  providerId: string;
  providerIdTouched: boolean;
  url: string;
  apiMode: ApiMode;
  defaultModel: string;
  discoveredModels: string[];
  contextLength: string;
  apiKey: string;
  useForNewChats: boolean;
  isFallback: boolean;
  discoverModels: boolean;
  status: EndpointStatus;
  lastError?: string;
}

function createBlankForm(): EndpointFormState {
  return {
    id: null,
    name: '',
    providerId: '',
    providerIdTouched: false,
    url: '',
    apiMode: 'chat-completions',
    defaultModel: '',
    discoveredModels: [],
    contextLength: 'Auto',
    apiKey: '',
    useForNewChats: true,
    isFallback: false,
    discoverModels: true,
    status: 'untested',
  };
}

function formFromEndpoint(ep: CustomEndpoint): EndpointFormState {
  return {
    id: ep.id,
    name: ep.name,
    providerId: ep.providerId,
    providerIdTouched: true,
    url: ep.url,
    apiMode: ep.apiMode,
    defaultModel: ep.defaultModel,
    discoveredModels: ep.discoveredModels ?? [],
    contextLength: ep.contextLength || 'Auto',
    apiKey: ep.apiKey || '',
    useForNewChats: ep.useForNewChats,
    isFallback: Boolean(ep.isFallback),
    discoverModels: ep.discoverModels,
    status: ep.status,
    lastError: ep.lastError,
  };
}

interface CustomEndpointsPanelProps {
  endpoints: CustomEndpoint[];
  activeEndpointId: string;
  kaggleTimerEnabled: boolean;
  lastSuccessAt: number | null;
  onToggleKaggleTimer: (enabled: boolean) => void;
  onResetKaggleTimer: () => void;
  onSaveEndpoint: (endpoint: CustomEndpoint) => void;
  onDeleteEndpoint: (endpointId: string) => void;
  onSelectEndpoint: (endpointId: string) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const KAGGLE_SESSION_MS = 40 * 60 * 1000;
const KAGGLE_WARN_MS = 30 * 60 * 1000;

export function CustomEndpointsPanel({
  endpoints,
  activeEndpointId,
  kaggleTimerEnabled,
  lastSuccessAt,
  onToggleKaggleTimer,
  onResetKaggleTimer,
  onSaveEndpoint,
  onDeleteEndpoint,
  onSelectEndpoint,
  onToast,
}: CustomEndpointsPanelProps) {
  const initialEp =
    endpoints.find((e) => e.id === activeEndpointId) ?? endpoints[0];

  const [form, setForm] = useState<EndpointFormState>(() =>
    initialEp ? formFromEndpoint(initialEp) : createBlankForm()
  );
  const [showApiKey, setShowApiKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testBanner, setTestBanner] = useState<{
    ok: boolean;
    message: string;
    hint?: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [timerNow, setTimerNow] = useState(() => Date.now());
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const urlInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!kaggleTimerEnabled || !lastSuccessAt) return;
    setTimerNow(Date.now());
    const id = window.setInterval(() => setTimerNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [kaggleTimerEnabled, lastSuccessAt]);

  // Sync if selected endpoint was deleted externally
  useEffect(() => {
    if (form.id && !endpoints.some((ep) => ep.id === form.id)) {
      const next = endpoints[0];
      setForm(next ? formFromEndpoint(next) : createBlankForm());
      setTestBanner(null);
    }
  }, [endpoints, form.id]);

  const handleSelectForEdit = (ep: CustomEndpoint, focusUrl = false) => {
    setForm(formFromEndpoint(ep));
    setTestBanner(null);
    setFormError(null);
    if (focusUrl) {
      window.setTimeout(() => {
        urlInputRef.current?.focus();
        urlInputRef.current?.select();
      }, 40);
    }
  };

  const handleAddNew = () => {
    setForm(createBlankForm());
    setTestBanner(null);
    setFormError(null);
  };

  const handleNameChange = (value: string) => {
    setForm((prev) => ({
      ...prev,
      name: value,
      providerId: prev.providerIdTouched ? prev.providerId : slugifyProviderId(value),
    }));
  };

  const handlePasteUrl = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        setForm((prev) => ({
          ...prev,
          url: normalizeEndpointUrl(clip),
          status: 'untested',
        }));
        setTestBanner(null);
      }
    } catch {
      onToast('info', 'Clipboard access blocked—paste directly into the Endpoint URL field.');
    }
  };

  const handleTest = async () => {
    const cleanedUrl = normalizeEndpointUrl(form.url);
    setForm((prev) => ({ ...prev, url: cleanedUrl }));
    setFormError(null);
    setTestBanner(null);

    if (!cleanedUrl) {
      setFormError('Enter an Endpoint URL before running a connection test.');
      return;
    }

    setTesting(true);
    const result = await testEndpointConnection({
      url: cleanedUrl,
      apiKey: form.apiKey,
      apiMode: form.apiMode,
      discoverModels: form.discoverModels,
    });
    setTesting(false);

    if (result.ok) {
      const discovered = result.models;
      const nextDefault =
        form.defaultModel.trim() || (discovered.length > 0 ? discovered[0] : '');

      setForm((prev) => ({
        ...prev,
        discoveredModels: discovered.length > 0 ? discovered : prev.discoveredModels,
        defaultModel: nextDefault,
        status: 'connected',
        lastError: undefined,
      }));
      setTestBanner({
        ok: true,
        message: `Connected in ${result.latencyMs}ms${
          discovered.length > 0
            ? ` · Discovered ${discovered.length} model${discovered.length === 1 ? '' : 's'}`
            : ' · HTTP 200 OK'
        }`,
      });
    } else {
      const errMsg = result.error?.message || 'Connection failed.';
      setForm((prev) => ({
        ...prev,
        status: 'error',
        lastError: errMsg,
      }));
      setTestBanner({
        ok: false,
        message: errMsg,
        hint: result.error?.hint,
      });
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const name = form.name.trim();
    const cleanedUrl = normalizeEndpointUrl(form.url);
    const providerId = slugifyProviderId(form.providerId || name);

    if (!name) {
      setFormError('Endpoint Name is required.');
      return;
    }
    if (!cleanedUrl) {
      setFormError('Endpoint URL is required.');
      return;
    }

    const endpointId = form.id || `ep-${providerId || Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const defaultModel = form.defaultModel.trim();
    const mergedDiscovered = Array.from(
      new Set([...(form.discoveredModels || []), ...(defaultModel ? [defaultModel] : [])])
    );

    const saved: CustomEndpoint = {
      id: endpointId,
      name,
      providerId: providerId || 'custom-endpoint',
      url: cleanedUrl,
      apiMode: form.apiMode,
      defaultModel,
      discoveredModels: mergedDiscovered,
      contextLength: form.contextLength.trim() || 'Auto',
      apiKey: form.apiKey.trim(),
      useForNewChats: form.useForNewChats,
      isFallback: form.isFallback,
      discoverModels: form.discoverModels,
      status: form.status,
      lastError: form.lastError,
      lastTestedAt: form.status !== 'untested' ? Date.now() : undefined,
    };

    onSaveEndpoint(saved);
    setForm(formFromEndpoint(saved));
    onToast('success', `Saved endpoint "${saved.name}"`);
  };

  const statusColor = (status: EndpointStatus) =>
    status === 'connected'
      ? 'bg-emerald-500'
      : status === 'error'
        ? 'bg-rose-500'
        : 'bg-[#9AA0A6]';

  const statusText = (status: EndpointStatus) =>
    status === 'connected' ? 'Connected' : status === 'error' ? 'Error' : 'Untested';

  const availableModels = Array.from(
    new Set([...(form.discoveredModels || []), ...(form.defaultModel ? [form.defaultModel] : [])])
  );

  return (
    <div className="space-y-4">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
            Custom Endpoints
          </h3>
          <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
            Connect self-hosted Kaggle llama.cpp servers via Ngrok, LM Studio, vLLM, or any OpenAI-compatible API.
          </p>
        </div>
        <button
          type="button"
          onClick={handleAddNew}
          className="h-9 px-3.5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Endpoint</span>
        </button>
      </div>

      {/* Saved Endpoints List with 1-tap Edit URL */}
      {endpoints.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            Saved Endpoints ({endpoints.length})
          </div>
          <div className="divide-y divide-[#DDE3EA] dark:divide-[#333537] rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/50 dark:bg-[#131314]/65 overflow-hidden">
            {endpoints.map((ep) => {
              const isSelected = form.id === ep.id;
              const isActive = ep.id === activeEndpointId;

              return (
                <div
                  key={ep.id}
                  className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-3.5 py-3 transition-colors ${
                    isSelected ? 'bg-[#E9EEF6]/85 dark:bg-[#282A2C]/80' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectForEdit(ep, false)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${statusColor(ep.status)}`}
                        aria-hidden="true"
                      />
                      <span className="text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
                        {ep.name}
                      </span>
                      <span className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] shrink-0">
                        · {statusText(ep.status)}
                      </span>
                      {isActive && (
                        <span className="text-[11px] font-medium text-[#1A73E8] dark:text-[#8AB4F8] shrink-0">
                          · Active
                        </span>
                      )}
                      {ep.isFallback && (
                        <span className="text-[11px] font-medium text-amber-600 dark:text-amber-300 shrink-0">
                          · Fallback
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-[#5F6368] dark:text-[#9AA0A6] truncate mt-0.5 pl-4">
                      {ep.url}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSelectForEdit(ep, true)}
                      aria-label={`Edit URL for ${ep.name}`}
                      className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#1E1F20] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#4285F4]" />
                      <span>Edit URL</span>
                    </button>

                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectEndpoint(ep.id);
                          onToast('info', `Switched active endpoint to ${ep.name}`);
                        }}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] transition-colors cursor-pointer"
                      >
                        Use
                      </button>
                    )}

                    {endpoints.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteEndpoint(ep.id)}
                        aria-label={`Delete endpoint ${ep.name}`}
                        className="h-8 w-8 rounded-lg flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Hermes-Style Endpoint Editor Form */}
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#131314]/55 p-4 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#DDE3EA] dark:border-[#333537]/80">
          <h4 className="text-sm font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
            {form.id ? `Edit Endpoint: ${form.name || 'Untitled'}` : 'New Custom Endpoint'}
          </h4>
          {form.id && (
            <span className="text-[11px] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
              {form.providerId}
            </span>
          )}
        </div>

        {/* Row 1: Name + Provider ID */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="ep-name"
              className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
            >
              Name
            </label>
            <input
              id="ep-name"
              type="text"
              value={form.name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Kaggle Qwen 27B"
              className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-sm text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
            />
          </div>

          <div>
            <label
              htmlFor="ep-provider-id"
              className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
            >
              Provider ID
            </label>
            <input
              id="ep-provider-id"
              type="text"
              value={form.providerId}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  providerId: e.target.value,
                  providerIdTouched: true,
                }))
              }
              onBlur={() =>
                setForm((prev) => ({
                  ...prev,
                  providerId: slugifyProviderId(prev.providerId || prev.name),
                }))
              }
              placeholder="kaggle-qwen-27b"
              className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-sm font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
            />
          </div>
        </div>

        {/* Row 2: Endpoint URL + 1-Click Paste */}
        <div>
          <label
            htmlFor="ep-url"
            className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
          >
            Endpoint URL
          </label>
          <div className="flex gap-2">
            <input
              ref={urlInputRef}
              id="ep-url"
              type="url"
              value={form.url}
              onChange={(e) => {
                setForm((prev) => ({
                  ...prev,
                  url: e.target.value,
                  status: 'untested',
                }));
                setTestBanner(null);
              }}
              onBlur={() =>
                setForm((prev) => ({
                  ...prev,
                  url: normalizeEndpointUrl(prev.url),
                }))
              }
              placeholder="https://xxxx.ngrok-free.app/v1"
              className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-sm font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
            />
            <button
              type="button"
              onClick={handlePasteUrl}
              aria-label="Paste Endpoint URL"
              className="h-10 px-3 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Paste</span>
            </button>
          </div>
        </div>

        {/* Row 3: API Mode Segmented Pill Selector */}
        <div>
          <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5">
            API Mode
          </span>
          <div
            role="radiogroup"
            aria-label="API Mode"
            className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[#E9EEF6] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537]"
          >
            {API_MODES.map((mode) => {
              const active = form.apiMode === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setForm((prev) => ({ ...prev, apiMode: mode.value }))}
                  className={`h-9 px-2.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap truncate cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3] shadow-sm border border-[#DDE3EA] dark:border-[#444746]'
                      : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 4: Default Model (combo input + discovered dropdown) & Context */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="sm:col-span-2">
            <label
              htmlFor="ep-default-model"
              className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
            >
              Default Model
            </label>
            <div className="flex gap-2">
              <input
                id="ep-default-model"
                type="text"
                value={form.defaultModel}
                onChange={(e) => setForm((prev) => ({ ...prev, defaultModel: e.target.value }))}
                placeholder="huihui-qwen3.8-27b"
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-sm font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
              />
              {availableModels.length > 0 && (
                <select
                  aria-label="Select discovered model"
                  value={availableModels.includes(form.defaultModel) ? form.defaultModel : ''}
                  onChange={(e) => {
                    if (e.target.value) {
                      setForm((prev) => ({ ...prev, defaultModel: e.target.value }));
                    }
                  }}
                  className="h-10 max-w-[140px] px-2.5 rounded-xl bg-white dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-xs font-mono text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4] cursor-pointer"
                >
                  <option value="">Models ({availableModels.length})</option>
                  {availableModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="ep-context"
              className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
            >
              Context
            </label>
            <input
              id="ep-context"
              type="text"
              value={form.contextLength}
              onChange={(e) => setForm((prev) => ({ ...prev, contextLength: e.target.value }))}
              placeholder="Auto or 32768"
              className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-sm font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
            />
          </div>
        </div>

        {/* Row 5: API Key with show/hide eye icon */}
        <div>
          <label
            htmlFor="ep-api-key"
            className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
          >
            API Key
          </label>
          <div className="relative">
            <input
              id="ep-api-key"
              type={showApiKey ? 'text' : 'password'}
              value={form.apiKey}
              onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
              placeholder="Optional (e.g., lm-studio)"
              autoComplete="off"
              className="w-full h-10 pl-3 pr-11 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-sm font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
            />
            <button
              type="button"
              onClick={() => setShowApiKey((prev) => !prev)}
              aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] cursor-pointer"
            >
              {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Row 6: Checkboxes */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1">
          <label className="inline-flex items-center gap-2.5 text-sm text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
            <input
              type="checkbox"
              checked={form.useForNewChats}
              onChange={(e) => setForm((prev) => ({ ...prev, useForNewChats: e.target.checked }))}
              className="w-4 h-4 rounded accent-[#1A73E8] cursor-pointer"
            />
            <span>Use for new chats</span>
          </label>

          <label className="inline-flex items-center gap-2.5 text-sm text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
            <input
              type="checkbox"
              checked={form.discoverModels}
              onChange={(e) => setForm((prev) => ({ ...prev, discoverModels: e.target.checked }))}
              className="w-4 h-4 rounded accent-[#1A73E8] cursor-pointer"
            />
            <span>Discover models</span>
          </label>

          <label className="inline-flex items-center gap-2.5 text-sm text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
            <input
              type="checkbox"
              checked={form.isFallback}
              onChange={(e) => setForm((prev) => ({ ...prev, isFallback: e.target.checked }))}
              className="w-4 h-4 rounded accent-amber-500 cursor-pointer"
            />
            <span>Use as Backup / Fallback</span>
          </label>
        </div>

        {/* Inline Validation or Test Result Feedback */}
        {formError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/25 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {testBanner && (
          <div
            role="status"
            className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl text-xs border ${
              testBanner.ok
                ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/12 border-rose-500/25 text-rose-700 dark:text-rose-300'
            }`}
          >
            {testBanner.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <div className="font-medium">{testBanner.message}</div>
              {testBanner.hint && <div className="opacity-85 leading-relaxed">{testBanner.hint}</div>}
            </div>
          </div>
        )}

        {/* Row 7: Setup Guide, Test & Save Action Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#DDE3EA] dark:border-[#333537]/80">
          <button
            type="button"
            onClick={() => setIsGuideOpen(true)}
            className="h-10 px-3.5 rounded-xl bg-transparent hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-sm font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#4285F4]" />
            <span>Setup Guide</span>
          </button>

          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="h-10 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {testing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Zap className="w-4 h-4 text-amber-400" />
            )}
            <span>Test</span>
          </button>

          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Save</span>
          </button>
        </div>
      </form>

      {/* Kaggle 40-Minute Session Timer (Moved from Top Header) */}
      {(() => {
        const elapsed = lastSuccessAt ? Math.max(0, timerNow - lastSuccessAt) : 0;
        const remaining = lastSuccessAt ? Math.max(0, KAGGLE_SESSION_MS - elapsed) : KAGGLE_SESSION_MS;
        const isWarning = Boolean(kaggleTimerEnabled && lastSuccessAt && elapsed >= KAGGLE_WARN_MS);
        const mins = Math.floor(remaining / 60000);
        const secs = Math.floor((remaining % 60000) / 1000);
        const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

        return (
          <div
            className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
              isWarning
                ? 'border-amber-500/45 bg-amber-500/10'
                : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#131314]/55'
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  isWarning
                    ? 'bg-amber-500/20 text-amber-500'
                    : 'bg-[#E9EEF6] dark:bg-[#282A2C] text-[#4285F4]'
                }`}
              >
                <Timer className={`w-4 h-4 ${isWarning ? 'animate-pulse' : ''}`} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                    Kaggle Session Timer
                  </span>
                  {kaggleTimerEnabled && (
                    <span
                      className={`text-xs font-mono tabular-nums font-medium ${
                        isWarning
                          ? 'text-amber-600 dark:text-amber-300'
                          : 'text-[#5F6368] dark:text-[#9AA0A6]'
                      }`}
                    >
                      {lastSuccessAt ? `${formatted} remaining` : '40:00 ready'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                  {isWarning
                    ? 'Over 30 minutes elapsed — run your Kaggle keep-alive cell or update your Ngrok URL above.'
                    : 'Tracks your 40-minute Kaggle GPU notebook idle window from the last successful response.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {kaggleTimerEnabled && lastSuccessAt && (
                <button
                  type="button"
                  onClick={onResetKaggleTimer}
                  className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
                <input
                  type="checkbox"
                  checked={kaggleTimerEnabled}
                  onChange={(e) => onToggleKaggleTimer(e.target.checked)}
                  aria-label="Enable Kaggle Session Timer"
                  className="w-4 h-4 accent-[#1A73E8] cursor-pointer"
                />
                <span>Enabled</span>
              </label>
            </div>
          </div>
        );
      })()}
      <KaggleSetupGuideModal open={isGuideOpen} onClose={() => setIsGuideOpen(false)} />
    </div>
  );
}
