import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  ClipboardPaste,
  Loader2,
  Lock,
  Save,
  Settings,
  X,
  Zap,
} from 'lucide-react';
import type { CustomEndpoint, EndpointStatus } from '../types';
import { normalizeEndpointUrl } from '../utils/endpointUtils';
import { testEndpointConnection } from '../services/apiClient';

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
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    status: EndpointStatus;
    message: string;
    models?: string[];
  } | null>(null);

  useEffect(() => {
    if (open && endpoint) {
      setUrl(endpoint.url);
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
      apiKey: endpoint.apiKey,
      apiMode: endpoint.apiMode,
      discoverModels: endpoint.discoverModels,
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

    const discovered =
      testResult?.models && testResult.models.length > 0
        ? testResult.models
        : endpoint.discoveredModels;

    const nextDefaultModel =
      testResult?.models && testResult.models.length > 0 && !discovered.includes(endpoint.defaultModel)
        ? testResult.models[0]
        : endpoint.defaultModel;

    onUpdateEndpoint({
      ...endpoint,
      url: cleaned,
      discoveredModels: discovered,
      defaultModel: nextDefaultModel,
      status: testResult?.status ?? (cleaned !== endpoint.url ? 'untested' : endpoint.status),
      lastError: testResult?.status === 'error' ? testResult.message : undefined,
      lastTestedAt: testResult ? Date.now() : endpoint.lastTestedAt,
    });
    onToast('success', `Updated URL for ${endpoint.name}`);
    onClose();
  };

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
            className="relative z-10 w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-5 sm:p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2
                  id="quick-url-title"
                  className="text-base font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]"
                >
                  Quick Update Ngrok URL
                </h2>
                <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                  {endpoint.name} · {endpoint.defaultModel || 'Default model'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close quick URL updater"
                className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] transition-colors cursor-pointer"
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
