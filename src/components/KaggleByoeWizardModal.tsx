import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Cpu,
  ExternalLink,
  IndianRupee,
  Loader2,
  Lock,
  Phone,
  Save,
  ShieldCheck,
  Terminal,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import type { CustomEndpoint, EndpointStatus } from '../types';
import { normalizeEndpointUrl } from '../utils/endpointUtils';
import { createPrimaryQwenEndpoint, isPrimaryQwenEndpoint } from '../utils/storage';
import { testEndpointConnection } from '../services/apiClient';
import { formatInr, LUMINA_LIFETIME_PLAN } from '../services/paymentService';
import { KaggleSetupGuideModal } from './KaggleSetupGuideModal';

interface KaggleByoeWizardModalProps {
  open: boolean;
  unlocked: boolean;
  licenseId: string | null;
  endpoints: CustomEndpoint[];
  onClose: () => void;
  onSaveEndpoint: (endpoint: CustomEndpoint) => void;
  onRequestUnlock: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const KAGGLE_CELL_SNIPPET = `import os, glob, time, shutil, subprocess, urllib.request
from datetime import datetime

# ==========================================
# CONFIGURATION
# ==========================================
REPO_ID = "nokeepai/Qwen4-35B-A3B-Unbound-GGUF"
REVISION = "v1.4"
MODEL_ALIAS = "qwen4-35b-a3b-unbound"
MODEL_DIR = "/kaggle/model"
CTX_SIZE = "131072"          # 128K context (lower to "98304" if GPU 0 gets tight on huge images)
KEEP_ALIVE_MINUTES = 120     # Up to ~720 min max per Kaggle session

FILES_TO_DOWNLOAD = [
    "Q4_K_M/Qwen4-35B-A3B-Unbound-Q4_K_M-00001-of-00002.gguf",  # 23.23 GB (Main weights + MTP)
    "Q4_K_M/Qwen4-35B-A3B-Unbound-Q4_K_M-00002-of-00002.gguf",  # 14.08 GB (Engram / PLE CPU table)
    "mmproj-Q8_0.gguf",                                         # 0.61 GB  (Vision projector)
]

# 1. Check scratch disk space (~38 GB needed)
free_gb = shutil.disk_usage("/kaggle").free / (1024 ** 3)
print(f"[1/6] Free scratch space in /kaggle: {free_gb:.1f} GB", flush=True)
if free_gb < 40:
    print("Warning: Less than 40 GB free. Restart/Factory Reset session if download runs out of space.", flush=True)

# 2. Ensure zstd (required for llama.app CUDA extraction) + Python packages
print("[2/6] Checking system tools & Python packages...", flush=True)
if shutil.which("zstd") is None:
    subprocess.run("apt-get update -qq && apt-get install -y -qq zstd", shell=True, check=True)

try:
    from pyngrok import ngrok, conf
    from huggingface_hub import hf_hub_download
    import hf_transfer  # noqa: F401
except ImportError:
    subprocess.run(
        ["pip", "install", "-q", "--upgrade", "pyngrok", "huggingface_hub", "hf_transfer"],
        check=True,
    )
    from pyngrok import ngrok, conf
    from huggingface_hub import hf_hub_download

from kaggle_secrets import UserSecretsClient

# 3. Install latest official llama.cpp (CUDA) if missing
llama_bin = os.path.expanduser("~/.local/bin/llama")
if not os.path.exists(llama_bin):
    print("[3/6] Installing latest official llama.cpp (CUDA)...", flush=True)
    subprocess.run("curl -LsSf https://llama.app/install.sh | sh", shell=True, check=True)
else:
    print("[3/6] llama.cpp already installed.", flush=True)

# 4. Download Qwen4-35B-A3B-Unbound v1.4 (Q4_K_M split + Vision mmproj)
print(f"[4/6] Checking/downloading {REPO_ID} ({REVISION})...", flush=True)
os.environ["HF_HUB_ENABLE_HF_TRANSFER"] = "1"
os.environ["HF_HOME"] = "/kaggle/hf_cache"
os.makedirs(MODEL_DIR, exist_ok=True)

for rel_path in FILES_TO_DOWNLOAD:
    local_file = os.path.join(MODEL_DIR, rel_path)
    if not os.path.exists(local_file):
        print(f"  -> Downloading {rel_path}...", flush=True)
        hf_hub_download(
            repo_id=REPO_ID,
            revision=REVISION,
            filename=rel_path,
            local_dir=MODEL_DIR,
        )
    else:
        print(f"  -> Found existing {rel_path}", flush=True)

main_model_path = os.path.join(MODEL_DIR, FILES_TO_DOWNLOAD[0])
mmproj_path = os.path.join(MODEL_DIR, FILES_TO_DOWNLOAD[2])

# 5. Stop any old server/tunnel & set CUDA library paths
subprocess.run(["pkill", "-f", "llama_cpp.server"], check=False)
subprocess.run(["pkill", "-f", "llama serve"], check=False)
ngrok.kill()
time.sleep(2)

lib_dirs = (
    glob.glob("/usr/local/lib/python*/dist-packages/nvidia/*/lib")
    + glob.glob("/usr/local/cuda*/lib64")
)
env = os.environ.copy()
env["LD_LIBRARY_PATH"] = (
    ":".join([d for d in lib_dirs if os.path.isdir(d)])
    + ":"
    + env.get("LD_LIBRARY_PATH", "")
)

# 6. Start llama.cpp server (Dual T4 + CPU PLE offload + MTP speedup + Vision + 128K ctx)
print(f"[5/6] Loading {MODEL_ALIAS} into Dual T4 GPUs (context={CTX_SIZE}, Vision=ON)...", flush=True)
log_file = open("/kaggle/server.log", "w")
server_cmd = [
    llama_bin, "serve",
    "-m", main_model_path,
    "--mmproj", mmproj_path,
    "-a", MODEL_ALIAS,
    "--host", "0.0.0.0",
    "--port", "8000",
    "-ngl", "99",
    "-ts", "14,16",
    "-np", "1",
    "-c", CTX_SIZE,
    "-fa", "on",
    "-ctk", "q8_0",
    "-ctv", "q8_0",
    "--load-mode", "mmap",
    "--lazy-mode", "on",
    "-ot", "per_layer_token_embd=CPU",
    "--spec-type", "draft-mtp",
    "--spec-draft-n-max", "2",
    "--jinja",
    "--reasoning-format", "deepseek",
    "--reasoning-budget", "5000",
    "--temp", "0.7",
    "--top-p", "0.95",
    "--top-k", "20",
    "--repeat-penalty", "1.0",
]
proc = subprocess.Popen(server_cmd, env=env, stdout=log_file, stderr=subprocess.STDOUT)

for _ in range(150):
    try:
        with urllib.request.urlopen("http://127.0.0.1:8000/v1/models", timeout=2) as r:
            if r.status == 200:
                break
    except Exception:
        time.sleep(2)

# Expose public Ngrok HTTPS URL for Lumina
conf.get_default().auth_token = UserSecretsClient().get_secret("NGROK_AUTHTOKEN")
public_url = ngrok.connect(8000, "http").public_url.replace("http://", "https://")
print(f"[6/6] PASTE THIS INTO LUMINA -> {public_url}/v1", flush=True)

for _ in range(KEEP_ALIVE_MINUTES):
    time.sleep(60)`;

const STEPS = [
  { id: 1, label: 'Kaggle Account', icon: UserPlus },
  { id: 2, label: 'Phone Verify', icon: Phone },
  { id: 3, label: 'Run GPU Cell', icon: Terminal },
  { id: 4, label: 'Connect Ngrok', icon: Zap },
] as const;

export function KaggleByoeWizardModal({
  open,
  unlocked,
  licenseId,
  endpoints,
  onClose,
  onSaveEndpoint,
  onRequestUnlock,
  onToast,
}: KaggleByoeWizardModalProps) {
  const primaryEndpoint =
    endpoints.find((ep) => isPrimaryQwenEndpoint(ep)) ?? endpoints[0];

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [fullGuideOpen, setFullGuideOpen] = useState(false);

  // Step 4 embedded endpoint form
  const [ngrokUrl, setNgrokUrl] = useState(primaryEndpoint?.url || '');
  const [modelId, setModelId] = useState(
    primaryEndpoint?.defaultModel || 'qwen4-35b-a3b-unbound'
  );
  const [apiKey, setApiKey] = useState(primaryEndpoint?.apiKey || 'lm-studio');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    status: EndpointStatus;
    message: string;
    models?: string[];
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setCopiedScript(false);
    setCopiedSecret(false);
    setNgrokUrl(primaryEndpoint?.url || '');
    setModelId(primaryEndpoint?.defaultModel || 'qwen4-35b-a3b-unbound');
    setApiKey(primaryEndpoint?.apiKey || 'lm-studio');
    setTestResult(null);
  }, [open, primaryEndpoint]);

  useEffect(() => {
    if (!open || fullGuideOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, fullGuideOpen, onClose]);

  const handleCopyText = async (text: string, which: 'script' | 'secret') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'script') {
        setCopiedScript(true);
        window.setTimeout(() => setCopiedScript(false), 2000);
      } else {
        setCopiedSecret(true);
        window.setTimeout(() => setCopiedSecret(false), 2000);
      }
    } catch {
      onToast('info', 'Copy blocked by browser—select and copy the code manually.');
    }
  };

  const handlePasteUrl = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        setNgrokUrl(normalizeEndpointUrl(clip));
        setTestResult(null);
      }
    } catch {
      onToast('info', 'Clipboard paste blocked—paste your Ngrok URL directly.');
    }
  };

  const handleTestConnection = async () => {
    const cleaned = normalizeEndpointUrl(ngrokUrl);
    setNgrokUrl(cleaned);
    if (!cleaned) {
      setTestResult({
        status: 'error',
        message: 'Paste your generated Ngrok URL (e.g., https://xxxx.ngrok-free.app/v1) first.',
      });
      return;
    }

    setTesting(true);
    setTestResult(null);
    const res = await testEndpointConnection({
      url: cleaned,
      apiKey: apiKey.trim() || 'lm-studio',
      apiMode: 'chat-completions',
      discoverModels: true,
    });
    setTesting(false);

    if (res.ok) {
      if (res.models.length > 0 && !modelId.trim()) {
        setModelId(res.models[0]);
      }
      setTestResult({
        status: 'connected',
        message: `Connected in ${res.latencyMs}ms${
          res.models.length ? ` · Found ${res.models.length} model${res.models.length > 1 ? 's' : ''}` : ' · HTTP 200 OK'
        }`,
        models: res.models,
      });
    } else {
      setTestResult({
        status: 'error',
        message: res.error?.message || 'Connection test failed. Verify your Kaggle cell is running.',
      });
    }
  };

  const handleSaveAndStart = () => {
    if (!unlocked) {
      onRequestUnlock();
      return;
    }
    const cleaned = normalizeEndpointUrl(ngrokUrl);
    if (!cleaned) {
      setTestResult({
        status: 'error',
        message: 'Paste your generated Ngrok URL before saving.',
      });
      return;
    }

    const base = primaryEndpoint ?? createPrimaryQwenEndpoint(true);
    const discovered =
      testResult?.models && testResult.models.length > 0
        ? Array.from(new Set([modelId.trim() || base.defaultModel, ...testResult.models]))
        : Array.from(new Set([modelId.trim() || base.defaultModel, ...base.discoveredModels].filter(Boolean)));

    const updated: CustomEndpoint = {
      ...base,
      url: cleaned,
      defaultModel: modelId.trim() || 'qwen4-35b-a3b-unbound',
      discoveredModels: discovered,
      apiKey: apiKey.trim() || 'lm-studio',
      useForNewChats: true,
      status: testResult?.status ?? 'untested',
      lastError: testResult?.status === 'error' ? testResult.message : undefined,
      lastTestedAt: testResult ? Date.now() : base.lastTestedAt,
    };

    onSaveEndpoint(updated);
    onToast('success', 'Kaggle Ngrok endpoint saved — ready for unlimited Lumina AI!');
    onClose();
  };

  const modalNode = (
    <>
      <AnimatePresence>
        {open && (
          <div
            className="fixed inset-0 z-[108] flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="kaggle-byoe-wizard-title"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={onClose}
              className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 14, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full sm:max-w-3xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-[#131314]/95 backdrop-blur-xl border border-[#DDE3EA] dark:border-[#333537] shadow-2xl overflow-hidden"
            >
              {/* Header */}
              <div className="px-5 sm:px-6 py-4 border-b border-[#DDE3EA] dark:border-[#333537] flex items-start justify-between gap-4 shrink-0">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                    <span className="font-medium text-[#1A73E8] dark:text-[#8AB4F8] inline-flex items-center gap-1">
                      <Cpu className="w-3.5 h-3.5" />
                      <span>Bring Your Own Free GPU</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {unlocked
                        ? `Lifetime Pro Active${licenseId ? ` (${licenseId})` : ''}`
                        : 'Free Preview Guide'}
                    </span>
                  </div>
                  <h2
                    id="kaggle-byoe-wizard-title"
                    className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] mt-0.5"
                  >
                    Setup Your Own Kaggle (Unlimited Free GPU)
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Kaggle setup wizard"
                  className="min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Locked Blur Wrapper + Centered Unlock Overlay */}
              <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
                <div
                  aria-hidden={!unlocked}
                  className={`flex-1 min-h-0 flex flex-col transition-all duration-200 ${
                    !unlocked ? 'blur-md opacity-55 pointer-events-none select-none' : ''
                  }`}
                >
                  {/* 4-Step Interactive Stepper Bar */}
                  <div className="px-5 sm:px-6 py-3 border-b border-[#DDE3EA] dark:border-[#333537] bg-[#F8FAFD] dark:bg-[#1E1F20]/80 shrink-0">
                    <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="Kaggle setup steps">
                      {STEPS.map((item) => {
                        const Icon = item.icon;
                        const isCurrent = step === item.id;
                        const isCompleted = step > item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="tab"
                            aria-selected={isCurrent}
                            disabled={!unlocked}
                            tabIndex={!unlocked ? -1 : 0}
                            onClick={() => {
                              if (unlocked) setStep(item.id);
                            }}
                            className={`h-10 px-2 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap overflow-hidden ${
                              isCurrent
                                ? 'bg-[#1A73E8] text-white'
                                : isCompleted
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                                  : 'bg-white dark:bg-[#131314] text-[#5F6368] dark:text-[#9AA0A6] border border-[#DDE3EA] dark:border-[#333537] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                            }`}
                          >
                            {isCompleted ? (
                              <Check className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Icon className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span className="hidden sm:inline truncate">
                              {item.id}. {item.label}
                            </span>
                            <span className="sm:hidden">Step {item.id}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step Content */}
                  <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-6">
                {/* STEP 1: Create Free Kaggle Account */}
                {step === 1 && (
                  <div className="space-y-5">
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
                        Step 1 of 4
                      </div>
                      <h3 className="text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                        Create Your Own Free Kaggle Account
                      </h3>
                      <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                        Kaggle (owned by Google) gives every free account{' '}
                        <strong className="text-[#1F1F1F] dark:text-[#E3E3E3]">
                          30 hours/week of dual NVIDIA T4 x2 GPUs (30 GB VRAM total)
                        </strong>{' '}
                        at ₹0 cost—plenty to run frontier open-source models like Qwen4-35B-A3B-Unbound
                        privately with Lumina.
                      </p>
                    </div>

                    <div className="rounded-2xl bg-[#F8FAFD] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-5 space-y-3">
                      <ol className="space-y-2.5 text-sm text-[#1F1F1F] dark:text-[#E3E3E3] list-decimal list-inside">
                        <li>
                          Open Kaggle and register using your own email address or Google account.
                        </li>
                        <li>
                          Choose a username and complete email confirmation if prompted.
                        </li>
                        <li>
                          Also create a free{' '}
                          <a
                            href="https://dashboard.ngrok.com/signup"
                            target="_blank"
                            rel="noreferrer"
                            className="text-[#1A73E8] dark:text-[#8AB4F8] underline underline-offset-2"
                          >
                            Ngrok account
                          </a>{' '}
                          and copy your personal <code className="font-mono text-xs">NGROK_AUTHTOKEN</code>.
                        </li>
                      </ol>

                      <div className="pt-2 flex flex-wrap gap-2.5">
                        <a
                          href="https://www.kaggle.com/account/login?phase=startRegisterTab"
                          target="_blank"
                          rel="noreferrer"
                          className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors"
                        >
                          <span>Create Free Kaggle Account</span>
                          <ExternalLink className="w-4 h-4" />
                        </a>
                        <a
                          href="https://dashboard.ngrok.com/get-started/your-authtoken"
                          target="_blank"
                          rel="noreferrer"
                          className="h-10 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2 transition-colors"
                        >
                          <span>Get Free Ngrok Token</span>
                          <ExternalLink className="w-4 h-4 text-[#4285F4]" />
                        </a>
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 2: Phone Number Verification */}
                {step === 2 && (
                  <div className="space-y-5">
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
                        Step 2 of 4
                      </div>
                      <h3 className="text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                        Complete Kaggle Phone Number Verification
                      </h3>
                      <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                        Kaggle requires a quick one-time SMS phone verification before unlocking
                        free <strong className="text-[#1F1F1F] dark:text-[#E3E3E3]">GPU T4 x2</strong>{' '}
                        accelerators and <strong className="text-[#1F1F1F] dark:text-[#E3E3E3]">Internet access</strong>{' '}
                        inside notebooks.
                      </p>
                    </div>

                    <div className="rounded-2xl bg-[#F8FAFD] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-5 space-y-4">
                      <ol className="space-y-2.5 text-sm text-[#1F1F1F] dark:text-[#E3E3E3] list-decimal list-inside">
                        <li>
                          Sign in to Kaggle and open{' '}
                          <strong>Account Settings → Phone Verification</strong>.
                        </li>
                        <li>
                          Enter your Indian mobile number (+91) and verify the 6-digit SMS code.
                        </li>
                        <li>
                          Once verified, Kaggle immediately unlocks <strong>GPU T4 x2</strong> and{' '}
                          <strong>Internet: ON</strong> in your Notebook sidebar.
                        </li>
                      </ol>

                      <div className="grid grid-cols-3 gap-2.5 pt-1 text-xs">
                        <div className="p-3 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537]">
                          <div className="text-[#5F6368] dark:text-[#9AA0A6]">Accelerator</div>
                          <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                            GPU T4 x2
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537]">
                          <div className="text-[#5F6368] dark:text-[#9AA0A6]">Internet</div>
                          <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                            ON
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537]">
                          <div className="text-[#5F6368] dark:text-[#9AA0A6]">Persistence</div>
                          <div className="font-mono font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] mt-0.5">
                            Off
                          </div>
                        </div>
                      </div>

                      <div className="pt-1">
                        <a
                          href="https://www.kaggle.com/settings"
                          target="_blank"
                          rel="noreferrer"
                          className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors"
                        >
                          <span>Open Kaggle Account Settings</span>
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 3: Open Notebook, Enable GPU + Internet, Paste Cell Script */}
                {step === 3 && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
                          Step 3 of 4
                        </div>
                        <h3 className="text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                          Run the Open-Source LLM + Ngrok Server Script
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFullGuideOpen(true)}
                        className="h-9 px-3 rounded-xl bg-[#F0F4F9] dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-[#4285F4]" />
                        <span>Full Chat &amp; Image Scripts</span>
                      </button>
                    </div>

                    <div className="rounded-2xl bg-[#F8FAFD] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-4 space-y-2.5 text-xs sm:text-sm text-[#1F1F1F] dark:text-[#E3E3E3]">
                      <div>
                        1. Create a{' '}
                        <a
                          href="https://www.kaggle.com/code"
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#1A73E8] dark:text-[#8AB4F8] underline underline-offset-2 font-medium"
                        >
                          New Kaggle Notebook
                        </a>{' '}
                        and set <strong>Accelerator: GPU T4 x2</strong> and{' '}
                        <strong>Internet: ON</strong>.
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span>
                          2. Go to <strong>Add-ons → Secrets → Add Secret</strong> with label:
                        </span>
                        <code className="px-2 py-0.5 rounded-md bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] font-mono text-xs text-[#1A73E8] dark:text-[#8AB4F8]">
                          NGROK_AUTHTOKEN
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyText('NGROK_AUTHTOKEN', 'secret')}
                          className="h-7 px-2.5 rounded-lg bg-white dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#3A3C3F] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedSecret ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy Label</span>
                            </>
                          )}
                        </button>
                      </div>
                      <div>
                        3. Paste the single cell below and press <strong>Run (▶)</strong>. Copy the{' '}
                        <code className="font-mono text-xs">https://xxxx.ngrok-free.app/v1</code>{' '}
                        URL printed in the output.
                      </div>
                    </div>

                    {/* Copyable Kaggle Cell Snippet */}
                    <div className="rounded-2xl overflow-hidden border border-[#DDE3EA] dark:border-[#333537] bg-[#0D1117]">
                      <div className="px-4 py-2.5 bg-[#161B22] border-b border-[#30363D] flex items-center justify-between gap-2">
                        <span className="text-xs font-mono text-[#8B949E]">
                          kaggle_lumina_server.py · Qwen4-35B-A3B + Ngrok
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(KAGGLE_CELL_SNIPPET, 'script')}
                          className="h-8 px-3 rounded-lg bg-[#21262D] hover:bg-[#30363D] text-[#E6EDF3] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {copiedScript ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Copied Script</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Kaggle Cell</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="p-4 text-[11.5px] leading-relaxed font-mono text-[#E6EDF3] overflow-x-auto max-h-56 overflow-y-auto">
                        <code>{KAGGLE_CELL_SNIPPET}</code>
                      </pre>
                    </div>
                  </div>
                )}

                {/* STEP 4: Paste Ngrok URL into Lumina Endpoint Manager, Test & Save */}
                {step === 4 && (
                  <div className="space-y-5">
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
                        Step 4 of 4
                      </div>
                      <h3 className="text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                        Connect Your Ngrok URL to Lumina
                      </h3>
                      <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                        Paste the Ngrok URL printed by your Kaggle cell below, click{' '}
                        <strong className="text-[#1F1F1F] dark:text-[#E3E3E3]">Test Connection</strong>,
                        and save to start chatting unlimited.
                      </p>
                    </div>

                    {!unlocked && (
                      <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-800 dark:text-amber-200">
                          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            Custom Kaggle Ngrok endpoint activation requires{' '}
                            <strong>Lumina Lifetime Access (₹159 one-time)</strong>.
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={onRequestUnlock}
                          className="h-9 px-3.5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <IndianRupee className="w-3.5 h-3.5" />
                          <span>Unlock Lifetime — ₹159</span>
                        </button>
                      </div>
                    )}

                    <div className="rounded-2xl bg-[#F8FAFD] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-5 space-y-4">
                      <div>
                        <label
                          htmlFor="wizard-ngrok-url"
                          className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                        >
                          Kaggle Ngrok Base URL
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="wizard-ngrok-url"
                            type="url"
                            value={ngrokUrl}
                            onChange={(e) => {
                              setNgrokUrl(e.target.value);
                              setTestResult(null);
                            }}
                            onBlur={() => setNgrokUrl((prev) => normalizeEndpointUrl(prev))}
                            placeholder="https://xxxx.ngrok-free.app/v1"
                            className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-sm font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/60 dark:placeholder:text-[#9AA0A6]/50 focus:outline-none focus:border-[#4285F4]"
                          />
                          <button
                            type="button"
                            onClick={() => void handlePasteUrl()}
                            className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <ClipboardPaste className="w-4 h-4" />
                            <span>Paste</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="wizard-model-id"
                            className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                          >
                            Model ID
                          </label>
                          <input
                            id="wizard-model-id"
                            type="text"
                            value={modelId}
                            onChange={(e) => setModelId(e.target.value)}
                            placeholder="qwen4-35b-a3b-unbound"
                            className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs font-mono text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="wizard-api-key"
                            className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                          >
                            API Key
                          </label>
                          <input
                            id="wizard-api-key"
                            type="text"
                            value={apiKey}
                            onChange={(e) => setApiKey(e.target.value)}
                            placeholder="lm-studio"
                            className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs font-mono text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                          />
                        </div>
                      </div>

                      {testResult && (
                        <div
                          className={`px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2 ${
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

                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleTestConnection()}
                          disabled={testing}
                          className="h-11 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2 disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          {testing ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Zap className="w-4 h-4 text-amber-400" />
                          )}
                          <span>Test Connection</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleSaveAndStart}
                          className="flex-1 sm:flex-none h-11 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          {unlocked ? (
                            <>
                              <Save className="w-4 h-4" />
                              <span>Save &amp; Start Unlimited Chat</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-4 h-4" />
                              <span>Unlock Lifetime to Save Endpoint</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

                  {/* Footer Stepper Controls */}
                  <div className="px-5 sm:px-6 py-4 border-t border-[#DDE3EA] dark:border-[#333537] bg-[#F8FAFD] dark:bg-[#1E1F20]/80 flex items-center justify-between gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (unlocked) {
                          setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3 | 4) : 1));
                        }
                      }}
                      disabled={!unlocked || step === 1}
                      tabIndex={!unlocked ? -1 : 0}
                      className="h-10 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Previous</span>
                    </button>

                    <div className="text-xs text-[#5F6368] dark:text-[#9AA0A6] font-mono">
                      Step {step} / 4
                    </div>

                    {step < 4 ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (unlocked) {
                            setStep((prev) => (prev < 4 ? ((prev + 1) as 1 | 2 | 3 | 4) : 4));
                          }
                        }}
                        disabled={!unlocked}
                        tabIndex={!unlocked ? -1 : 0}
                        className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        <span>Next Step</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onClose}
                        disabled={!unlocked}
                        tabIndex={!unlocked ? -1 : 0}
                        className="h-10 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3] disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        Done
                      </button>
                    )}
                  </div>
                </div>

                {/* Centered Paywall Overlay When Locked */}
                {!unlocked && (
                  <div
                    data-testid="kaggle-guide-lock-overlay"
                    className="absolute inset-0 z-20 flex items-center justify-center p-5 sm:p-8 bg-white/35 dark:bg-[#131314]/45 backdrop-blur-[2px]"
                  >
                    <div className="w-full max-w-md rounded-2xl bg-white/95 dark:bg-[#1B1C1E]/95 backdrop-blur-xl border border-[#DDE3EA] dark:border-[#333537] shadow-2xl p-6 sm:p-7 text-center space-y-5">
                      <div className="w-12 h-12 rounded-2xl bg-[#4285F4]/12 border border-[#4285F4]/25 flex items-center justify-center mx-auto text-[#1A73E8] dark:text-[#8AB4F8]">
                        <Lock className="w-5 h-5" />
                      </div>

                      <div className="space-y-2">
                        <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                          Lifetime Pro Required
                        </h3>
                        <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                          Unlock the complete 4-step Kaggle Free GPU setup guide, copyable notebook
                          scripts, and unlimited Ngrok endpoint hosting with a single one-time payment.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={onRequestUnlock}
                        className="w-full h-12 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shadow-lg shadow-[#1A73E8]/20"
                      >
                        <IndianRupee className="w-4 h-4 shrink-0" />
                        <span>
                          Unlock Lifetime Access — {formatInr(LUMINA_LIFETIME_PLAN.priceInr, false)}
                        </span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>

                      <div className="flex items-center justify-center gap-1.5 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                        <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                        <span>One-time INR fee · No subscriptions · Instant unlock</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Full 2-Tab Chat & Image Kaggle Setup Guide (Preserved) */}
      <KaggleSetupGuideModal open={fullGuideOpen} onClose={() => setFullGuideOpen(false)} />
    </>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalNode, document.body);
}
