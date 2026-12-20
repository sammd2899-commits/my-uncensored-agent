import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Save,
  Settings,
  X,
  Zap,
} from 'lucide-react';
import type { ApiMode, CustomEndpoint, EndpointStatus, ImageSizeOption } from '../types';
import { normalizeEndpointUrl, slugifyProviderId } from '../utils/endpointUtils';
import { formatPresetSubtitle } from '../utils/storage';
import { testEndpointConnection } from '../services/apiClient';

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

interface QuickUrlPopoverProps {
  open: boolean;
  endpoint: CustomEndpoint | undefined;
  licenseUnlocked: boolean;
  onClose: () => void;
  onUpdateEndpoint: (updated: CustomEndpoint) => void;
  onRequestUnlock: () => void;
  onOpenFullSettings: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function QuickUrlPopover({
  open,
  endpoint,
  licenseUnlocked,
  onClose,
  onUpdateEndpoint,
  onRequestUnlock,
  onOpenFullSettings,
  onToast,
}: QuickUrlPopoverProps) {
  const [url, setUrl] = useState(endpoint?.url ?? '');
  const [name, setName] = useState(endpoint?.name ?? '');
  const [providerId, setProviderId] = useState(endpoint?.providerId ?? '');
  const [apiMode, setApiMode] = useState<ApiMode>(endpoint?.apiMode ?? 'chat-completions');
  const [defaultModel, setDefaultModel] = useState(endpoint?.defaultModel ?? '');
  const [contextLength, setContextLength] = useState(endpoint?.contextLength ?? 'Auto');
  const [defaultImageSize, setDefaultImageSize] = useState<ImageSizeOption>(
    endpoint?.defaultImageSize ?? '1024x1024'
  );
  const [apiKey, setApiKey] = useState(endpoint?.apiKey ?? '');
  const [useForNewChats, setUseForNewChats] = useState(endpoint?.useForNewChats ?? true);
  const [discoverModels, setDiscoverModels] = useState(endpoint?.discoverModels ?? true);
  const [isFallback, setIsFallback] = useState(Boolean(endpoint?.isFallback));
  const [showApiKey, setShowApiKey] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    status: EndpointStatus;
    message: string;
    models?: string[];
  } | null>(null);

  useEffect(() => {
    if (open && endpoint) {
      setUrl(endpoint.url);
      setName(endpoint.name);
      setProviderId(endpoint.providerId);
      setApiMode(endpoint.apiMode);
      setDefaultModel(endpoint.defaultModel);
      setContextLength(endpoint.contextLength || 'Auto');
      setDefaultImageSize(endpoint.defaultImageSize || '1024x1024');
      setApiKey(endpoint.apiKey || '');
      setUseForNewChats(endpoint.useForNewChats);
      setDiscoverModels(endpoint.discoverModels);
      setIsFallback(Boolean(endpoint.isFallback));
      setShowApiKey(false);
      setAdvancedOpen(false);
      setTestResult(null);
    }
  }, [open, endpoint]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handlePaste = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        setUrl(normalizeEndpointUrl(clip));
        setTestResult(null);
      }
    } catch {
      onToast('info', 'Clipboard paste blocked by browser—paste directly into the field.');
    }
  };

  const handleTest = async () => {
    if (!endpoint) return;
    const cleaned = normalizeEndpointUrl(url);
    setUrl(cleaned);
    setTesting(true);
    setTestResult(null);

    const res = await testEndpointConnection({
      url: cleaned,
      apiKey: apiKey.trim(),
      apiMode,
      discoverModels,
    });

    setTesting(false);
    if (res.ok) {
      setTestResult({
        status: 'connected',
        message: `Connected (${res.latencyMs}ms)${res.models.length ? ` · ${res.models.length} model${res.models.length > 1 ? 's' : ''} found` : ''}`,
        models: res.models,
      });
    } else {
      setTestResult({
        status: 'error',
        message: res.error?.message || 'Connection test failed.',
      });
    }
  };

  const handleSave = () => {
    if (!endpoint) return;
    if (!licenseUnlocked) {
      onToast(
        'info',
        'Unlock Lumina Lifetime Access (₹159 one-time) to save and activate custom Kaggle Ngrok URLs.'
      );
      onClose();
      onRequestUnlock();
      return;
    }
    const cleaned = normalizeEndpointUrl(url);
    if (!cleaned) {
      onToast('error', 'Endpoint URL cannot be empty.');
      return;
    }

    const nextName = name.trim() || endpoint.name;
    const nextProviderId = slugifyProviderId(providerId || nextName) || endpoint.providerId;
    const trimmedModel = defaultModel.trim();

    const discovered =
      testResult?.models && testResult.models.length > 0
        ? Array.from(new Set([...testResult.models, ...(trimmedModel ? [trimmedModel] : [])]))
        : Array.from(new Set([...(endpoint.discoveredModels || []), ...(trimmedModel ? [trimmedModel] : [])]));

    const nextDefaultModel =
      trimmedModel || (testResult?.models && testResult.models.length > 0 ? testResult.models[0] : endpoint.defaultModel);

    onUpdateEndpoint({
      ...endpoint,
      name: nextName,
      providerId: nextProviderId,
      url: cleaned,
      apiMode,
      defaultModel: nextDefaultModel,
      discoveredModels: discovered,
      contextLength: apiMode === 'image-generation' ? 'Auto' : contextLength.trim() || 'Auto',
      defaultImageSize: apiMode === 'image-generation' ? defaultImageSize : undefined,
      apiKey: apiKey.trim(),
      useForNewChats,
      discoverModels,
      isFallback,
      status: testResult?.status ?? (cleaned !== endpoint.url ? 'untested' : endpoint.status),
      lastError: testResult?.status === 'error' ? testResult.message : undefined,
      lastTestedAt: testResult ? Date.now() : endpoint.lastTestedAt,
    });
    onToast('success', `Updated URL for ${nextName}`);
    onClose();
  };

  const subtitle = formatPresetSubtitle({ defaultModel, contextLength, apiMode });

  return (
    <AnimatePresence>
      {open && endpoint && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-url-title"
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-5 sm:p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 mb-4">
              <div className="min-w-0">
                <h2
                  id="quick-url-title"
                  className="text-base font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] truncate"
                >
                  {name || endpoint.name}
                </h2>
                <p className="text-xs font-mono text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 truncate">
                  {subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close quick URL updater"
                className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label
              htmlFor="quick-ngrok-url-input"
              className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
            >
              Endpoint URL
            </label>
            <div className="flex gap-2">
              <input
                id="quick-ngrok-url-input"
                type="url"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setTestResult(null);
                }}
                onBlur={() => setUrl((prev) => normalizeEndpointUrl(prev))}
                placeholder="https://xxxx.ngrok-free.app/v1"
                className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-sm font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/70 dark:placeholder:text-[#9AA0A6]/60 focus:outline-none focus:border-[#4285F4]"
              />
              <button
                type="button"
                onClick={handlePaste}
                aria-label="Paste URL from clipboard"
                className="h-11 px-3.5 rounded-xl bg-[#F0F4F9] dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <ClipboardPaste className="w-4 h-4" />
                <span>Paste</span>
              </button>
            </div>

            {/* Collapsible Advanced Settings */}
            <div className="mt-3.5">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                aria-expanded={advancedOpen}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Advanced Settings</span>
                {advancedOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {advancedOpen && (
                <div className="mt-3 pt-3 border-t border-[#DDE3EA] dark:border-[#333537]/80 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="quick-ep-name"
                        className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1"
                      >
                        Name
                      </label>
                      <input
                        id="quick-ep-name"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="quick-ep-provider"
                        className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1"
                      >
                        Provider ID
                      </label>
                      <input
                        id="quick-ep-provider"
                        type="text"
                        value={providerId}
                        onChange={(e) => setProviderId(e.target.value)}
                        onBlur={() => setProviderId((prev) => slugifyProviderId(prev || name))}
                        className="w-full h-10 px-3 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs font-mono text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="quick-ep-mode"
                        className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1"
                      >
                        API Mode
                      </label>
                      <select
                        id="quick-ep-mode"
                        value={apiMode}
                        onChange={(e) => setApiMode(e.target.value as ApiMode)}
                        className="w-full h-10 px-3 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4] cursor-pointer"
                      >
                        {API_MODES.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {apiMode === 'image-generation' ? (
                      <div>
                        <label
                          htmlFor="quick-ep-size"
                          className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1"
                        >
                          Default Image Size
                        </label>
                        <select
                          id="quick-ep-size"
                          value={defaultImageSize}
                          onChange={(e) => setDefaultImageSize(e.target.value as ImageSizeOption)}
                          className="w-full h-10 px-3 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4] cursor-pointer"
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
                          htmlFor="quick-ep-context"
                          className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1"
                        >
                          Context
                        </label>
                        <input
                          id="quick-ep-context"
                          type="text"
                          value={contextLength}
                          onChange={(e) => setContextLength(e.target.value)}
                          placeholder="131072"
                          className="w-full h-10 px-3 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="quick-ep-model"
                      className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1"
                    >
                      Default Model
                    </label>
                    <input
                      id="quick-ep-model"
                      type="text"
                      value={defaultModel}
                      onChange={(e) => setDefaultModel(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs font-mono text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="quick-ep-apikey"
                      className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1"
                    >
                      API Key
                    </label>
                    <div className="relative">
                      <input
                        id="quick-ep-apikey"
                        type={showApiKey ? 'text' : 'password'}
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        autoComplete="off"
                        className="w-full h-10 pl-3 pr-10 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs font-mono text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((prev) => !prev)}
                        aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                        className="absolute right-1 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] cursor-pointer"
                      >
                        {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5">
                    <label className="inline-flex items-center gap-2 text-xs text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useForNewChats}
                        onChange={(e) => setUseForNewChats(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#1A73E8] cursor-pointer"
                      />
                      <span>Use for new chats</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={discoverModels}
                        onChange={(e) => setDiscoverModels(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#1A73E8] cursor-pointer"
                      />
                      <span>Discover models</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isFallback}
                        onChange={(e) => setIsFallback(e.target.checked)}
                        className="w-4 h-4 rounded accent-amber-500 cursor-pointer"
                      />
                      <span>Use as Backup / Fallback</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {testResult && (
              <div
                className={`mt-3 px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2 ${
                  testResult.status === 'connected'
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                    : 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25'
                }`}
              >
                {testResult.status === 'connected' && (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullSettings();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] py-2 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>All Endpoint Settings</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing}
                  className="h-10 px-4 rounded-xl bg-[#F0F4F9] dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {testing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Zap className="w-4 h-4 text-amber-400" />
                  )}
                  <span>Test</span>
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {licenseUnlocked ? (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Save URL</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>Unlock to Save</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
