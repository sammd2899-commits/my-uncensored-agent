import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Eye,
  EyeOff,
  IndianRupee,
  Link2,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Settings,
  Timer,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { ApiMode, CustomEndpoint, EndpointStatus, ImageSizeOption } from '../types';
import { normalizeEndpointUrl, slugifyProviderId } from '../utils/endpointUtils';
import {
  DEFAULT_IMAGE_PROVIDER_ID,
  formatPresetSubtitle,
  isBuiltinPresetEndpoint,
  isDefaultImageEndpoint,
  isPrimaryQwenEndpoint,
  PRIMARY_QWEN_PROVIDER_ID,
} from '../utils/storage';
import { testEndpointConnection } from '../services/apiClient';
import { KaggleSetupGuideModal } from './KaggleSetupGuideModal';

const API_MODES: Array<{ value: ApiMode; label: string }> = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'chat-completions', label: 'Chat Completions' },
  { value: 'responses', label: 'Responses API' },
  { value: 'anthropic-messages', label: 'Anthropic Messages' },
  { value: 'image-generation', label: 'Image Generation' },
];

const IMAGE_SIZE_OPTIONS: Array<{ value: ImageSizeOption; label: string }> = [
  { value: '1024x1024', label: '1024×1024 (Square)' },
  { value: '768x1344', label: '768×1344 (Portrait)' },
  { value: '1344x768', label: '1344×768 (Landscape)' },
  { value: '512x512', label: '512×512 (Fast)' },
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
  defaultImageSize: ImageSizeOption;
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
    defaultImageSize: '1024x1024',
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
    defaultImageSize: ep.defaultImageSize || '1024x1024',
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
  licenseUnlocked: boolean;
  kaggleTimerEnabled: boolean;
  lastSuccessAt: number | null;
  onRequestUnlock: () => void;
  onToggleKaggleTimer: (enabled: boolean) => void;
  onResetKaggleTimer: () => void;
  onSaveEndpoint: (endpoint: CustomEndpoint) => void;
  onDeleteEndpoint: (endpointId: string) => void;
  onRestoreDefaultModels: () => void;
  onSelectEndpoint: (endpointId: string) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const KAGGLE_SESSION_MS = 40 * 60 * 1000;
const KAGGLE_WARN_MS = 30 * 60 * 1000;

export function CustomEndpointsPanel({
  endpoints,
  activeEndpointId,
  licenseUnlocked,
  kaggleTimerEnabled,
  lastSuccessAt,
  onRequestUnlock,
  onToggleKaggleTimer,
  onResetKaggleTimer,
  onSaveEndpoint,
  onDeleteEndpoint,
  onRestoreDefaultModels,
  onSelectEndpoint,
  onToast,
}: CustomEndpointsPanelProps) {
  const initialEp =
    endpoints.find((e) => e.id === activeEndpointId) ?? endpoints[0];

  const [form, setForm] = useState<EndpointFormState>(() =>
    initialEp ? formFromEndpoint(initialEp) : createBlankForm()
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);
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
  const [deleteConfirm, setDeleteConfirm] = useState<{
    endpoint: CustomEndpoint;
    step: 1 | 2;
  } | null>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const pendingSelectPrimaryRef = useRef(false);

  const hasPrimaryQwen = endpoints.some((ep) => isPrimaryQwenEndpoint(ep));
  const hasDefaultImage = endpoints.some((ep) => isDefaultImageEndpoint(ep));
  const hasAllDefaultModels = hasPrimaryQwen && hasDefaultImage;
  const isEditingPreset = Boolean(form.id) && isBuiltinPresetEndpoint(form);

  useEffect(() => {
    if (!deleteConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDeleteConfirm(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [deleteConfirm]);

  useEffect(() => {
    if (!kaggleTimerEnabled || !lastSuccessAt) return;
    setTimerNow(Date.now());
    const id = window.setInterval(() => setTimerNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [kaggleTimerEnabled, lastSuccessAt]);

  // Sync if selected endpoint was deleted externally, or when primary endpoint is restored
  useEffect(() => {
    if (pendingSelectPrimaryRef.current) {
      const target =
        endpoints.find((ep) => isPrimaryQwenEndpoint(ep)) ??
        endpoints.find((ep) => isDefaultImageEndpoint(ep));
      if (target) {
        pendingSelectPrimaryRef.current = false;
        setForm(formFromEndpoint(target));
        setAdvancedOpen(false);
        setTestBanner(null);
        setFormError(null);
        return;
      }
    }
    if (form.id && !endpoints.some((ep) => ep.id === form.id)) {
      const next = endpoints[0];
      setForm(next ? formFromEndpoint(next) : createBlankForm());
      setAdvancedOpen(false);
      setTestBanner(null);
    }
  }, [endpoints, form.id]);

  const handleSelectForEdit = (ep: CustomEndpoint, focusUrl = false) => {
    setForm(formFromEndpoint(ep));
    setAdvancedOpen(false);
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
    setAdvancedOpen(true);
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

    if (!licenseUnlocked) {
      onToast(
        'info',
        'Unlock Lumina Lifetime Access (₹159 one-time) to save and activate custom Kaggle Ngrok endpoints.'
      );
      onRequestUnlock();
      return;
    }

    const name = form.name.trim();
    const cleanedUrl = normalizeEndpointUrl(form.url);
    let providerId = slugifyProviderId(form.providerId || name);

    if (!name) {
      setFormError('Endpoint Name is required.');
      return;
    }
    if (!cleanedUrl) {
      setFormError('Endpoint URL is required.');
      return;
    }

    // Never let "+ Add Endpoint" accidentally overwrite built-in preset providerIds
    if (!form.id) {
      if (
        providerId === PRIMARY_QWEN_PROVIDER_ID &&
        endpoints.some((ep) => isPrimaryQwenEndpoint(ep))
      ) {
        providerId = `${PRIMARY_QWEN_PROVIDER_ID}-${Math.random().toString(36).slice(2, 6)}`;
      } else if (
        providerId === DEFAULT_IMAGE_PROVIDER_ID &&
        endpoints.some((ep) => isDefaultImageEndpoint(ep))
      ) {
        providerId = `${DEFAULT_IMAGE_PROVIDER_ID}-${Math.random().toString(36).slice(2, 6)}`;
      }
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
      contextLength: form.apiMode === 'image-generation' ? 'Auto' : form.contextLength.trim() || 'Auto',
      defaultImageSize: form.apiMode === 'image-generation' ? form.defaultImageSize : undefined,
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
    <div className="space-y-5">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
            Custom Endpoints
          </h3>
          <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
            Connect self-hosted Kaggle llama.cpp servers via Ngrok, LM Studio, vLLM, or any OpenAI-compatible API.
          </p>
        </div>
        <button
          type="button"
          onClick={handleAddNew}
          className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Endpoint</span>
        </button>
      </div>

      {/* Free Preview Lock Banner */}
      {!licenseUnlocked && (
        <div className="p-4 rounded-2xl bg-[#4285F4]/10 border border-[#4285F4]/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-[#1F1F1F] dark:text-[#E3E3E3]">
            <Lock className="w-4.5 h-4.5 text-[#4285F4] shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                Free Preview — Unlock Lifetime to Activate Custom Endpoints
              </div>
              <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                Pay ₹159 once to save unlimited Kaggle Ngrok endpoints and run unlimited Agent Mode
                forever.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRequestUnlock}
            className="h-9 px-3.5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <IndianRupee className="w-3.5 h-3.5" />
            <span>Unlock Lifetime</span>
          </button>
        </div>
      )}

      {/* Saved Endpoints List with 1-tap Edit URL */}
      {endpoints.length > 0 && (
        <div className="space-y-2">
          <div className="text-[0.9375rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            Saved Endpoints ({endpoints.length})
          </div>
          <div className="divide-y divide-[#DDE3EA] dark:divide-[#333537] rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/50 dark:bg-[#1E1F20]/70 overflow-hidden">
            {endpoints.map((ep) => {
              const isSelected = form.id === ep.id;
              const isActive = ep.id === activeEndpointId;
              const isPrimary = isPrimaryQwenEndpoint(ep);
              const isPreset = isBuiltinPresetEndpoint(ep);

              return (
                <div
                  key={ep.id}
                  className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-3.5 transition-colors ${
                    isSelected ? 'bg-[#E9EEF6]/85 dark:bg-[#282A2C]/85' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectForEdit(ep, false)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${statusColor(ep.status)}`}
                        aria-hidden="true"
                      />
                      <span className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
                        {ep.name}
                      </span>
                      {isPrimary && (
                        <span className="px-2 py-0.5 rounded-md text-[0.75rem] font-medium bg-[#4285F4]/12 text-[#1A73E8] dark:text-[#8AB4F8] border border-[#4285F4]/25 shrink-0">
                          Primary
                        </span>
                      )}
                      {!isPrimary && isPreset && (
                        <span className="px-2 py-0.5 rounded-md text-[0.75rem] font-medium bg-purple-500/12 text-purple-700 dark:text-purple-300 border border-purple-500/25 shrink-0">
                          Preset
                        </span>
                      )}
                      <span className="text-[0.8125rem] text-[#5F6368] dark:text-[#9AA0A6] shrink-0">
                        · {statusText(ep.status)}
                      </span>
                      {isActive && (
                        <span className="text-[0.8125rem] font-medium text-[#1A73E8] dark:text-[#8AB4F8] shrink-0">
                          · Active
                        </span>
                      )}
                      {ep.apiMode === 'image-generation' && (
                        <span className="text-[0.8125rem] font-medium text-purple-600 dark:text-purple-300 shrink-0">
                          · Image
                        </span>
                      )}
                      {ep.isFallback && (
                        <span className="text-[0.8125rem] font-medium text-amber-600 dark:text-amber-300 shrink-0">
                          · Fallback
                        </span>
                      )}
                    </div>
                    <div className="text-[0.875rem] font-mono text-[#5F6368] dark:text-[#9AA0A6] truncate mt-0.5 pl-4">
                      {ep.url.trim() ? ep.url : 'Paste your Kaggle Ngrok URL'}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSelectForEdit(ep, true)}
                      aria-label={`Edit URL for ${ep.name}`}
                      className="h-9 px-3 rounded-lg bg-white dark:bg-[#131314] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-[0.875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <Link2 className="w-4 h-4 text-[#4285F4]" />
                      <span>Edit URL</span>
                    </button>

                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectEndpoint(ep.id);
                          onToast('info', `Switched active endpoint to ${ep.name}`);
                        }}
                        className="h-9 px-3 rounded-lg text-[0.875rem] font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] transition-colors cursor-pointer"
                      >
                        Use
                      </button>
                    )}

                    {(isPreset || endpoints.length > 1) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isPreset) {
                            setDeleteConfirm({ endpoint: ep, step: 1 });
                          } else {
                            onDeleteEndpoint(ep.id);
                          }
                        }}
                        aria-label={`Delete endpoint ${ep.name}`}
                        className="h-9 w-9 rounded-lg flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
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
      )}

      {/* Minimal 1-Box Card for Built-In Presets, Full Form for "+ Add Endpoint" & Custom Endpoints */}
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#DDE3EA] dark:border-[#333537]/80">
          <div className="min-w-0">
            <h4 className="text-base sm:text-[1.0625rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
              {isEditingPreset
                ? form.name || 'Preset Endpoint'
                : form.id
                  ? `Edit Endpoint: ${form.name || 'Untitled'}`
                  : 'New Custom Endpoint'}
            </h4>
            {isEditingPreset && (
              <p className="text-[0.875rem] font-mono text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 truncate">
                {formatPresetSubtitle(form)}
              </p>
            )}
          </div>
          {form.id && !isEditingPreset && (
            <span className="text-[0.8125rem] font-mono text-[#5F6368] dark:text-[#9AA0A6] shrink-0">
              {form.providerId}
            </span>
          )}
        </div>

        {/* Endpoint URL + 1-Click Paste (Always Visible Primary Input) */}
        <div>
          <label
            htmlFor="ep-url"
            className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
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
              className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
            />
            <button
              type="button"
              onClick={handlePasteUrl}
              aria-label="Paste Endpoint URL"
              className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <ClipboardPaste className="w-4 h-4" />
              <span>Paste</span>
            </button>
          </div>
        </div>

        {/* Collapsible Advanced Settings Toggle for Built-In Presets */}
        {isEditingPreset && (
          <div>
            <button
              type="button"
              onClick={() => setAdvancedOpen((prev) => !prev)}
              aria-expanded={advancedOpen}
              className="inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span>Advanced Settings</span>
              {advancedOpen ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
          </div>
        )}

        {/* Full Fields (Always visible for custom/new endpoints, collapsible for presets) */}
        {(!isEditingPreset || advancedOpen) && (
          <div className={isEditingPreset ? 'space-y-4 pt-3 border-t border-[#DDE3EA] dark:border-[#333537]/70' : 'space-y-4'}>
            {/* Row 1: Name + Provider ID */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="ep-name"
                  className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                >
                  Name
                </label>
                <input
                  id="ep-name"
                  type="text"
                  value={form.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="Qwen4 35B Unbound"
                  className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
                />
              </div>

              <div>
                <label
                  htmlFor="ep-provider-id"
                  className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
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
                  placeholder="kaggle-qwen4-35b"
                  className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
                />
              </div>
            </div>

            {/* Row 3: API Mode Segmented Selector */}
            <div>
              <span className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5">
                API Mode
              </span>
              <div
                role="radiogroup"
                aria-label="API Mode"
                className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1 p-1 rounded-xl bg-[#E9EEF6] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537]"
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
                      className={`h-10 px-2.5 rounded-lg text-[0.875rem] sm:text-[0.9375rem] font-medium transition-all whitespace-nowrap truncate cursor-pointer ${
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

            {/* Row 4: Default Model + Context (Text) or Default Image Size (Image Generation) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="ep-default-model"
                  className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                >
                  Default Model
                </label>
                <div className="flex gap-2">
                  <input
                    id="ep-default-model"
                    type="text"
                    value={form.defaultModel}
                    onChange={(e) => setForm((prev) => ({ ...prev, defaultModel: e.target.value }))}
                    placeholder={form.apiMode === 'image-generation' ? 'qwen-image-2.1-turbo' : 'qwen4-35b-a3b-unbound'}
                    className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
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
                      className="h-11 max-w-[160px] px-3 rounded-xl bg-white dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-[0.875rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4] cursor-pointer"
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

              {form.apiMode === 'image-generation' ? (
                <div>
                  <label
                    htmlFor="ep-image-size"
                    className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                  >
                    Default Image Size
                  </label>
                  <select
                    id="ep-image-size"
                    value={form.defaultImageSize}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        defaultImageSize: e.target.value as ImageSizeOption,
                      }))
                    }
                    className="w-full h-11 px-3 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4] cursor-pointer"
                  >
                    {IMAGE_SIZE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="ep-context"
                    className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                  >
                    Context
                  </label>
                  <input
                    id="ep-context"
                    type="text"
                    value={form.contextLength}
                    onChange={(e) => setForm((prev) => ({ ...prev, contextLength: e.target.value }))}
                    placeholder="Auto or 131072"
                    className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
                  />
                </div>
              )}
            </div>

            {/* Row 5: API Key with show/hide eye icon */}
            <div>
              <label
                htmlFor="ep-api-key"
                className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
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
                  className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((prev) => !prev)}
                  aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] cursor-pointer"
                >
                  {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Row 6: Checkboxes */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 pt-1">
              <label className="inline-flex items-center gap-2.5 text-[0.9375rem] sm:text-[0.96875rem] text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.useForNewChats}
                  onChange={(e) => setForm((prev) => ({ ...prev, useForNewChats: e.target.checked }))}
                  className="w-4.5 h-4.5 rounded accent-[#1A73E8] cursor-pointer"
                />
                <span>Use for new chats</span>
              </label>

              <label className="inline-flex items-center gap-2.5 text-[0.9375rem] sm:text-[0.96875rem] text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.discoverModels}
                  onChange={(e) => setForm((prev) => ({ ...prev, discoverModels: e.target.checked }))}
                  className="w-4.5 h-4.5 rounded accent-[#1A73E8] cursor-pointer"
                />
                <span>Discover models</span>
              </label>

              <label className="inline-flex items-center gap-2.5 text-[0.9375rem] sm:text-[0.96875rem] text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isFallback}
                  onChange={(e) => setForm((prev) => ({ ...prev, isFallback: e.target.checked }))}
                  className="w-4.5 h-4.5 rounded accent-amber-500 cursor-pointer"
                />
                <span>Use as Backup / Fallback</span>
              </label>
            </div>
          </div>
        )}

        {/* Inline Validation or Test Result Feedback */}
        {formError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-rose-500/12 border border-rose-500/25 text-[0.9375rem] text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="w-4.5 h-4.5 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {testBanner && (
          <div
            role="status"
            className={`flex items-start gap-2.5 px-4 py-3 rounded-xl text-[0.9375rem] border ${
              testBanner.ok
                ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/12 border-rose-500/25 text-rose-700 dark:text-rose-300'
            }`}
          >
            {testBanner.ok ? (
              <CheckCircle2 className="w-4.5 h-4.5 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4.5 h-4.5 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <div className="font-medium">{testBanner.message}</div>
              {testBanner.hint && <div className="opacity-85 leading-relaxed">{testBanner.hint}</div>}
            </div>
          </div>
        )}

        {/* Action Buttons: Setup Guide, Test & Save URL */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-[#DDE3EA] dark:border-[#333537]/80">
          <button
            type="button"
            onClick={() => setIsGuideOpen(true)}
            className="h-11 px-4 rounded-xl bg-transparent hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#4285F4]" />
            <span>Setup Guide</span>
          </button>

          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="h-11 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors cursor-pointer"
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
            className="h-11 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {licenseUnlocked ? (
              <>
                <Save className="w-4 h-4" />
                <span>{isEditingPreset ? 'Save URL' : 'Save'}</span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                <span>Unlock to Save</span>
              </>
            )}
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
            className={`rounded-2xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 ${
              isWarning
                ? 'border-amber-500/45 bg-amber-500/10'
                : 'border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70'
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  isWarning
                    ? 'bg-amber-500/20 text-amber-500'
                    : 'bg-[#E9EEF6] dark:bg-[#282A2C] text-[#4285F4]'
                }`}
              >
                <Timer className={`w-5 h-5 ${isWarning ? 'animate-pulse' : ''}`} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                    Kaggle Session Timer
                  </span>
                  {kaggleTimerEnabled && (
                    <span
                      className={`text-[0.875rem] font-mono tabular-nums font-medium ${
                        isWarning
                          ? 'text-amber-600 dark:text-amber-300'
                          : 'text-[#5F6368] dark:text-[#9AA0A6]'
                      }`}
                    >
                      {lastSuccessAt ? `${formatted} remaining` : '40:00 ready'}
                    </span>
                  )}
                </div>
                <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 leading-relaxed">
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
                  className="h-9 px-3 rounded-lg bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-[0.875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
              <label className="inline-flex items-center gap-2 text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
                <input
                  type="checkbox"
                  checked={kaggleTimerEnabled}
                  onChange={(e) => onToggleKaggleTimer(e.target.checked)}
                  aria-label="Enable Kaggle Session Timer"
                  className="w-4.5 h-4.5 accent-[#1A73E8] cursor-pointer"
                />
                <span>Enabled</span>
              </label>
            </div>
          </div>
        );
      })()}
      {/* Restore Default Models Footer Action */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6]">
          {hasAllDefaultModels
            ? 'Built-in presets (Qwen4 35B Unbound & Qwen-Image 2.1 Turbo) are active.'
            : 'Deleted a built-in model preset? Restore default models anytime in one click.'}
        </span>
        <button
          type="button"
          onClick={() => {
            if (!hasAllDefaultModels) {
              pendingSelectPrimaryRef.current = true;
            } else {
              const existingPrimary = endpoints.find((ep) => isPrimaryQwenEndpoint(ep));
              if (existingPrimary) {
                handleSelectForEdit(existingPrimary, false);
              }
            }
            onRestoreDefaultModels();
          }}
          className="h-9 px-3.5 rounded-xl bg-transparent hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-[0.875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#4285F4]" />
          <span>Restore Default Models</span>
        </button>
      </div>

      {/* 2-Step Delete Confirmation Modal for Built-In Preset Endpoints */}
      {deleteConfirm &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setDeleteConfirm(null)}
            className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-primary-ep-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] shadow-2xl overflow-hidden"
            >
              <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      deleteConfirm.step === 2
                        ? 'bg-rose-500/15 text-rose-500'
                        : 'bg-amber-500/15 text-amber-500'
                    }`}
                  >
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id="delete-primary-ep-title"
                      className="text-base font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]"
                    >
                      {deleteConfirm.step === 1
                        ? `Delete ${isPrimaryQwenEndpoint(deleteConfirm.endpoint) ? 'Primary' : 'Preset'} Endpoint (${deleteConfirm.endpoint.name})?`
                        : 'Are you 100% sure?'}
                    </h3>
                    <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1.5 leading-relaxed">
                      {deleteConfirm.step === 1
                        ? 'You usually only need to update its Ngrok URL.'
                        : `This will remove your built-in ${deleteConfirm.endpoint.defaultModel || deleteConfirm.endpoint.name} configuration. You can restore it anytime.`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  aria-label="Cancel deletion"
                  className="h-8 w-8 rounded-lg flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-end gap-2.5 px-5 py-4 mt-1 border-t border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/50 dark:bg-[#131314]/60">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="h-10 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                {deleteConfirm.step === 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteConfirm((prev) => (prev ? { ...prev, step: 2 } : null))
                    }
                    className="h-10 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[0.9375rem] font-medium transition-colors cursor-pointer"
                  >
                    Continue
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = deleteConfirm.endpoint.id;
                      setDeleteConfirm(null);
                      onDeleteEndpoint(targetId);
                    }}
                    className="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[0.9375rem] font-medium transition-colors cursor-pointer"
                  >
                    Yes, Delete Permanently
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      <KaggleSetupGuideModal open={isGuideOpen} onClose={() => setIsGuideOpen(false)} />
    </div>
  );
}
