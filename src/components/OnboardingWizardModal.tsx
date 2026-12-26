import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Cpu,
  Globe,
  Loader2,
  Zap,
} from 'lucide-react';
import type { CustomEndpoint } from '../types';
import { normalizeEndpointUrl, slugifyProviderId } from '../utils/endpointUtils';
import { testEndpointConnection } from '../services/apiClient';
import { SparkleIcon } from './SparkleIcon';
import { KaggleSetupGuideModal } from './KaggleSetupGuideModal';

type SetupPath = 'kaggle' | 'custom';

interface OnboardingWizardModalProps {
  open: boolean;
  onCompleteWithEndpoint: (endpoint: CustomEndpoint) => void;
  onSkip: () => void;
}

export function OnboardingWizardModal({
  open,
  onCompleteWithEndpoint,
  onSkip,
}: OnboardingWizardModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [path, setPath] = useState<SetupPath>('kaggle');
  const [name, setName] = useState('Qwen4 35B Heretic v3');
  const [url, setUrl] = useState('');
  const [modelId, setModelId] = useState('qwen4-35b-heretic-v3');
  const [apiKey, setApiKey] = useState('lm-studio');
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const choosePath = (nextPath: SetupPath) => {
    setPath(nextPath);
    setError(null);
    if (nextPath === 'kaggle') {
      setName('Qwen4 35B Heretic v3');
      setModelId('qwen4-35b-heretic-v3');
      setApiKey('lm-studio');
    } else {
      setName('OpenRouter / Custom API');
      setModelId('');
      setApiKey('');
    }
    setStep(3);
  };

  const handleTestAndStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedUrl = normalizeEndpointUrl(url);
    if (!cleanedUrl) {
      setError('Enter your Endpoint Base URL first (e.g. https://xxxx.ngrok-free.app/v1).');
      return;
    }

    setTesting(true);
    const result = await testEndpointConnection({
      url: cleanedUrl,
      apiKey: apiKey.trim(),
      apiMode: 'chat-completions',
      discoverModels: true,
    });
    setTesting(false);

    if (!result.ok) {
      setError(result.error?.message || 'Connection failed. Check your URL and API key.');
      return;
    }

    const discovered = result.models || [];
    const resolvedModel = modelId.trim() || discovered[0] || '';
    const displayName = name.trim() || (path === 'kaggle' ? 'Qwen4 35B Heretic v3' : 'Custom Endpoint');
    const providerId = slugifyProviderId(displayName) || 'custom-endpoint';

    const saved: CustomEndpoint = {
      id: `ep-${providerId}-${Date.now().toString(36)}`,
      name: displayName,
      providerId,
      url: cleanedUrl,
      apiMode: 'chat-completions',
      defaultModel: resolvedModel,
      discoveredModels: Array.from(new Set([...discovered, ...(resolvedModel ? [resolvedModel] : [])])),
      contextLength: path === 'kaggle' ? '32768' : 'Auto',
      apiKey: apiKey.trim(),
      useForNewChats: true,
      isFallback: false,
      discoverModels: true,
      status: 'connected',
      lastTestedAt: Date.now(),
    };

    onCompleteWithEndpoint(saved);
  };

  const handleSaveWithoutTest = () => {
    const cleanedUrl = normalizeEndpointUrl(url);
    if (!cleanedUrl) {
      onSkip();
      return;
    }
    const displayName = name.trim() || 'Custom Endpoint';
    const providerId = slugifyProviderId(displayName) || 'custom-endpoint';
    const trimmedModel = modelId.trim();
    onCompleteWithEndpoint({
      id: `ep-${providerId}-${Date.now().toString(36)}`,
      name: displayName,
      providerId,
      url: cleanedUrl,
      apiMode: 'chat-completions',
      defaultModel: trimmedModel,
      discoveredModels: trimmedModel ? [trimmedModel] : [],
      contextLength: path === 'kaggle' ? '32768' : 'Auto',
      apiKey: apiKey.trim(),
      useForNewChats: true,
      isFallback: false,
      discoverModels: true,
      status: 'untested',
    });
  };

  return (
    <>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4">
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="onboarding-title"
              initial={{ opacity: 0, scale: 0.97, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-lg rounded-3xl bg-[#1E1F20] text-[#E3E3E3] border border-[#333537] shadow-2xl overflow-hidden"
            >
              {/* Step Indicator Bar */}
              <div className="px-6 pt-5 pb-3 flex items-center justify-between border-b border-[#333537]/80">
                <div className="flex items-center gap-2 text-xs text-[#9AA0A6] font-mono tabular-nums">
                  <span>Step {step} of 3</span>
                  <div className="flex items-center gap-1 ml-1">
                    {[1, 2, 3].map((s) => (
                      <span
                        key={s}
                        className={`h-1.5 rounded-full transition-all ${
                          s <= step ? 'w-5 bg-[#4285F4]' : 'w-2 bg-[#333537]'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSkip}
                  className="text-xs font-medium text-[#9AA0A6] hover:text-[#E3E3E3] transition-colors cursor-pointer"
                >
                  Skip for now
                </button>
              </div>

              {/* Step Content */}
              <div className="p-6">
                {step === 1 && (
                  <div className="space-y-5 text-center py-2">
                    <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#131314] border border-[#333537] mx-auto">
                      <SparkleIcon className="w-8 h-8" />
                    </div>
                    <div className="space-y-2">
                      <h2 id="onboarding-title" className="text-xl font-semibold text-[#E3E3E3]">
                        Welcome to Lumina
                      </h2>
                      <p className="text-sm text-[#9AA0A6] leading-relaxed max-w-md mx-auto">
                        Connect any free Kaggle GPU notebook, OpenRouter, Groq, or self-hosted OpenAI-compatible API — with synced chats, personas, and Agent Mode.
                      </p>
                    </div>
                    <div className="pt-2 flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => setStep(2)}
                        className="h-11 px-6 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <span>Get Started</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-4">
                    <div>
                      <h2 id="onboarding-title" className="text-lg font-semibold text-[#E3E3E3]">
                        Choose your setup path
                      </h2>
                      <p className="text-xs text-[#9AA0A6] mt-0.5">
                        You can add or switch custom endpoints anytime inside Settings.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="rounded-2xl border border-[#333537] bg-[#131314] p-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div className="w-9 h-9 rounded-xl bg-[#4285F4]/15 text-[#8AB4F8] flex items-center justify-center shrink-0">
                              <Cpu className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="text-sm font-semibold text-[#E3E3E3]">
                                Kaggle Free GPU (Qwen4 35B Heretic v3)
                              </div>
                              <p className="text-xs text-[#9AA0A6] mt-0.5">
                                Run Qwen4 35B Heretic v3 (32768 context, Vision + Tool Calling ready) free on dual T4 GPUs via Ngrok.
                              </p>
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setGuideOpen(true)}
                            className="h-9 px-3.5 rounded-xl bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-xs font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5 text-[#8AB4F8]" />
                            <span>Open Kaggle Setup Guide</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => choosePath('kaggle')}
                            className="h-9 px-3.5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <span>I have my Ngrok URL</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => choosePath('custom')}
                        className="w-full text-left rounded-2xl border border-[#333537] hover:border-[#4285F4]/60 bg-[#131314] p-4 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 rounded-xl bg-[#9B72CB]/15 text-[#C8A6F5] flex items-center justify-center shrink-0">
                            <Globe className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-[#E3E3E3]">
                              OpenRouter / Groq / Custom OpenAI API
                            </div>
                            <p className="text-xs text-[#9AA0A6] mt-0.5">
                              Connect OpenRouter, Groq, Ollama, LM Studio, or vLLM in seconds.
                            </p>
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[#9AA0A6] shrink-0" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <button
                        type="button"
                        onClick={() => setStep(1)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9AA0A6] hover:text-[#E3E3E3] cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back</span>
                      </button>
                      <button
                        type="button"
                        onClick={onSkip}
                        className="text-xs font-medium text-[#8AB4F8] hover:underline cursor-pointer"
                      >
                        Skip for now →
                      </button>
                    </div>
                  </div>
                )}

                {step === 3 && (
                  <form onSubmit={handleTestAndStart} className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 id="onboarding-title" className="text-lg font-semibold text-[#E3E3E3]">
                          Quick Endpoint Setup
                        </h2>
                        <p className="text-xs text-[#9AA0A6] mt-0.5">
                          Paste your Base URL, Model ID, and API Key to test and start chatting.
                        </p>
                      </div>
                      {path === 'kaggle' && (
                        <button
                          type="button"
                          onClick={() => setGuideOpen(true)}
                          className="h-8 px-2.5 rounded-lg bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5 text-[#8AB4F8]" />
                          <span>Guide</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label htmlFor="onb-url" className="block text-xs font-medium text-[#9AA0A6] mb-1">
                          Endpoint URL
                        </label>
                        <input
                          id="onb-url"
                          type="url"
                          value={url}
                          onChange={(e) => setUrl(e.target.value)}
                          placeholder={
                            path === 'kaggle'
                              ? 'https://xxxx.ngrok-free.app/v1'
                              : 'https://openrouter.ai/api/v1'
                          }
                          className="w-full h-10 px-3 rounded-xl bg-[#131314] border border-[#333537] text-sm font-mono text-[#E3E3E3] placeholder:text-[#9AA0A6]/50 focus:outline-none focus:border-[#4285F4]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="onb-model" className="block text-xs font-medium text-[#9AA0A6] mb-1">
                            Model ID
                          </label>
                          <input
                            id="onb-model"
                            type="text"
                            value={modelId}
                            onChange={(e) => setModelId(e.target.value)}
                            placeholder="qwen4-35b-heretic-v3"
                            className="w-full h-10 px-3 rounded-xl bg-[#131314] border border-[#333537] text-sm font-mono text-[#E3E3E3] placeholder:text-[#9AA0A6]/50 focus:outline-none focus:border-[#4285F4]"
                          />
                        </div>
                        <div>
                          <label htmlFor="onb-key" className="block text-xs font-medium text-[#9AA0A6] mb-1">
                            API Key
                          </label>
                          <input
                            id="onb-key"
                            type="password"
                            value={apiKey}
                            onChange={(e) => setApiKey(e.target.value)}
                            placeholder="lm-studio or sk-..."
                            autoComplete="off"
                            className="w-full h-10 px-3 rounded-xl bg-[#131314] border border-[#333537] text-sm font-mono text-[#E3E3E3] placeholder:text-[#9AA0A6]/50 focus:outline-none focus:border-[#4285F4]"
                          />
                        </div>
                      </div>
                    </div>

                    {error && (
                      <div
                        role="alert"
                        className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-300"
                      >
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#333537]/80">
                      <button
                        type="button"
                        onClick={() => setStep(2)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9AA0A6] hover:text-[#E3E3E3] cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back</span>
                      </button>

                      <div className="flex items-center gap-2">
                        {url.trim() && (
                          <button
                            type="button"
                            onClick={handleSaveWithoutTest}
                            className="h-10 px-3.5 rounded-xl bg-[#282A2C] hover:bg-[#333537] text-xs font-medium text-[#E3E3E3] cursor-pointer"
                          >
                            Save Later
                          </button>
                        )}
                        <button
                          type="submit"
                          disabled={testing}
                          className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] disabled:opacity-60 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          {testing ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Zap className="w-4 h-4 text-amber-300" />
                          )}
                          <span>Test &amp; Start Chatting</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 text-[0.6875rem] text-[#9AA0A6]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Your endpoint keys are stored privately under your account only.</span>
                    </div>
                  </form>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <KaggleSetupGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </>
  );
}
