import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  ExternalLink,
  Play,
  SlidersHorizontal,
  Terminal,
  X,
} from 'lucide-react';

interface KaggleSetupGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const KAGGLE_MASTER_SCRIPT = `import os, glob, time, subprocess, urllib.request
from datetime import datetime

# 1. Auto-install pyngrok & fast Hugging Face download tools if missing
try:
    from pyngrok import ngrok, conf
    from huggingface_hub import hf_hub_download
except ImportError:
    print("Installing pyngrok, huggingface_hub, and hf_transfer...", flush=True)
    subprocess.run(
        ["pip", "install", "-q", "--upgrade", "pyngrok", "huggingface_hub", "hf_transfer"],
        check=True,
    )
    from pyngrok import ngrok, conf
    from huggingface_hub import hf_hub_download

from kaggle_secrets import UserSecretsClient

# 2. Auto-install latest official llama.cpp (CUDA) if missing
llama_bin = os.path.expanduser("~/.local/bin/llama")
if not os.path.exists(llama_bin):
    print("Installing official llama.cpp (CUDA)...", flush=True)
    subprocess.run("curl -LsSf https://llama.app/install.sh | sh", shell=True, check=True)

# 3. Auto-download Qwen4-35B-A3B-Uncensored-Heretic-v3 (GSQ-RCO-IQ2_S, 2 shards ~24.9 GB) + Vision mmproj
REPO_ID = "OS-Software/Qwen4-35B-A3B-Uncensored-Heretic-v3-GGUF"
MODEL_DIR = "/kaggle/model"
SHARD_1 = "Qwen4-35B-A3B-Uncensored-Heretic-v3-GSQ-RCO-IQ2_S-00001-of-00002.gguf"
SHARD_2 = "Qwen4-35B-A3B-Uncensored-Heretic-v3-GSQ-RCO-IQ2_S-00002-of-00002.gguf"
MMPROJ  = "mmproj-Qwen4-35B-A3B-BF16.gguf"

os.environ["HF_HUB_ENABLE_HF_TRANSFER"] = "1"
os.environ["HF_HOME"] = "/kaggle/hf_cache"
os.makedirs(MODEL_DIR, exist_ok=True)

for fname in (SHARD_1, SHARD_2, MMPROJ):
    fpath = os.path.join(MODEL_DIR, fname)
    if not os.path.exists(fpath):
        print(f"Downloading {fname}...", flush=True)
        hf_hub_download(repo_id=REPO_ID, filename=fname, local_dir=MODEL_DIR)

model_path = os.path.join(MODEL_DIR, SHARD_1)
mmproj_path = os.path.join(MODEL_DIR, MMPROJ)

# 4. Stop any old server & Ngrok processes cleanly
subprocess.run(["pkill", "-f", "llama_cpp.server"], check=False)
subprocess.run(["pkill", "-f", "llama serve"], check=False)
ngrok.kill()
time.sleep(2)

# 5. Ensure CUDA libraries are visible to llama.cpp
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

# 6. Start official llama.cpp server across both T4 GPUs (Vision + --jinja Tool Calling + 32K Context)
log_file = open("/kaggle/server.log", "w")
server_cmd = [
    llama_bin, "serve",
    "-m", model_path,
    "--mmproj", mmproj_path,
    "-a", "qwen4-35b-heretic-v3",
    "--host", "0.0.0.0",
    "--port", "8000",
    "-ngl", "99",
    "-ts", "1,1",
    "-np", "1",
    "-c", "32768",
    "-fa", "on",
    "-ctk", "q4_0",
    "-ctv", "q4_0",
    "--jinja",
    "--reasoning-format", "deepseek",
    "--chat-template-kwargs", '{"enable_thinking": false}',
    "--temp", "1.0",
    "--top-p", "0.95",
    "--top-k", "20",
    "--min-p", "0.0",
]
proc = subprocess.Popen(server_cmd, env=env, stdout=log_file, stderr=subprocess.STDOUT)

# 7. Wait for model + vision projector to load into both T4 GPUs
print("Loading Qwen4-35B-A3B-Uncensored-Heretic-v3 + Vision into both T4 GPUs (~1-2 minutes)...", flush=True)
ready = False
for _ in range(90):
    if proc.poll() is not None:
        print("Server exited early! Last 30 lines of /kaggle/server.log:")
        print("\\n".join(open("/kaggle/server.log").read().splitlines()[-30:]))
        raise RuntimeError("llama serve failed to start.")
    try:
        with urllib.request.urlopen("http://127.0.0.1:8000/v1/models", timeout=2) as resp:
            if resp.status == 200:
                print("Local server ready! Models:", resp.read().decode(), flush=True)
                ready = True
                break
    except Exception:
        time.sleep(2)

if not ready:
    print("Timed out waiting for server. Last 30 lines of /kaggle/server.log:")
    print("\\n".join(open("/kaggle/server.log").read().splitlines()[-30:]))
    raise TimeoutError("Server did not respond in time.")

# 8. Open Ngrok tunnel
ngrok_token = UserSecretsClient().get_secret("NGROK_AUTHTOKEN")
conf.get_default().auth_token = ngrok_token
tunnel = ngrok.connect(8000, "http")
public_url = tunnel.public_url.replace("http://", "https://")

print("\\n" + "=" * 52, flush=True)
print("LUMINA SETTINGS (JUST PASTE BASE URL!):", flush=True)
print(f"Base URL : {public_url}/v1", flush=True)
print("Model ID : qwen4-35b-heretic-v3  (pre-filled)", flush=True)
print("Context  : 32768                 (pre-filled)", flush=True)
print("API Key  : lm-studio             (pre-filled)", flush=True)
print("=" * 52, flush=True)

# 9. Keep Kaggle session active for 2 hours (120 minutes) without touching server or URL
KEEP_ALIVE_MINUTES = 120
print(f"\\nKeep-alive active for {KEEP_ALIVE_MINUTES} minutes. (Click Stop ■ anytime when done.)", flush=True)

try:
    for minute in range(1, KEEP_ALIVE_MINUTES + 1):
        time.sleep(60)
        if proc.poll() is not None:
            print(f"[{datetime.now().strftime('%H:%M:%S')}] Warning: llama server stopped unexpectedly.", flush=True)
            break
        if minute % 5 == 0:
            try:
                with urllib.request.urlopen("http://127.0.0.1:8000/v1/models", timeout=5) as r:
                    status = f"OK ({r.status})"
            except Exception as e:
                status = f"Check error: {e}"
            remaining = KEEP_ALIVE_MINUTES - minute
            print(f"[{datetime.now().strftime('%H:%M:%S')}] Server: {status} | {remaining} min left", flush=True)
    print("\\n2-hour keep-alive finished. Server stays up until Kaggle's idle timeout.", flush=True)
except KeyboardInterrupt:
    print("\\nKeep-alive stopped manually. (Server & Ngrok URL remain live until you stop Kaggle.)", flush=True)`;

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function KaggleSetupGuideModal({ open, onClose }: KaggleSetupGuideModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc, true);
    return () => window.removeEventListener('keydown', handleEsc, true);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyToClipboard(value);
    if (!ok) return;
    setCopiedKey(key);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          onClick={onClose}
          className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-[2px] flex items-center justify-center sm:p-5"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="kaggle-guide-title"
            initial={{ opacity: 0, scale: 0.98, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-2xl flex flex-col bg-[#1E1F20] text-[#E3E3E3] sm:rounded-2xl border-0 sm:border sm:border-[#333537] shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="border-b border-[#333537] bg-[#1E1F20] shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4">
              <div className="min-w-0">
                <h2
                  id="kaggle-guide-title"
                  className="text-base sm:text-lg font-semibold text-[#E3E3E3] leading-snug text-balance"
                >
                  Kaggle Free-Tier Setup Guide (Qwen4 35B Heretic v3)
                </h2>
                <p className="text-xs text-[#9AA0A6] mt-0.5">
                  Run Qwen4 35B Heretic v3 (32768 context, Vision + Tool Calling ready) free on dual T4 GPUs via Ngrok.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Kaggle Setup Guide"
                className="h-10 w-10 sm:h-9 sm:w-9 rounded-xl flex items-center justify-center text-[#9AA0A6] hover:text-[#E3E3E3] hover:bg-[#282A2C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-4 bg-[#131314]">
              {/* Quick Links */}
              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href="https://www.kaggle.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3.5 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] border border-[#333537] text-xs font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors"
                >
                  <span>Open Kaggle</span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#8AB4F8]" aria-hidden="true" />
                </a>
                <a
                  href="https://dashboard.ngrok.com/get-started/your-authtoken"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3.5 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] border border-[#333537] text-xs font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors"
                >
                  <span>Get Ngrok Token</span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#8AB4F8]" aria-hidden="true" />
                </a>
              </div>

              {/* Step 1: Notebook Settings */}
              <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                      Notebook Settings
                    </h3>
                    <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                      Create a new Kaggle notebook (phone-verified Kaggle account required) and open{' '}
                      <strong className="text-[#E3E3E3] font-medium">Session options</strong> on the right sidebar:
                    </p>
                  </div>
                </div>

                <div className="ml-0 sm:ml-10 rounded-xl border border-[#333537] bg-[#131314] overflow-hidden">
                  <div className="flex items-center gap-2 px-3.5 py-2 border-b border-[#333537] bg-[#1A1B1E] text-[0.6875rem] font-medium uppercase tracking-wider text-[#9AA0A6]">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#8AB4F8]" aria-hidden="true" />
                    <span>Session Options</span>
                  </div>
                  <div className="divide-y divide-[#333537]/80 text-xs">
                    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <span className="text-[#9AA0A6]">Accelerator</span>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/30 text-emerald-300 font-mono font-medium">
                        GPU T4 x2
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <span className="text-[#9AA0A6]">Internet</span>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/30 text-emerald-300 font-mono font-medium">
                        ON
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <span className="text-[#9AA0A6]">Persistence</span>
                      <span className="px-2 py-0.5 rounded-md bg-[#282A2C] border border-[#333537] text-[#E3E3E3] font-mono">
                        Off
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Step 2: Ngrok Secret */}
              <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                      Add Your Ngrok Secret
                    </h3>
                    <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                      In Kaggle&apos;s top menu, open{' '}
                      <strong className="text-[#E3E3E3] font-medium">Add-ons → Secrets → Add Secret</strong>, paste your Ngrok authtoken as the value, toggle it <strong className="text-[#E3E3E3] font-medium">ON</strong> for this notebook, and use this exact label:
                    </p>
                  </div>
                </div>

                <div className="ml-0 sm:ml-10 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('secret', 'NGROK_AUTHTOKEN')}
                    className="h-9 px-3 rounded-lg bg-[#131314] hover:bg-[#282A2C] border border-[#333537] text-xs font-mono text-[#E3E3E3] inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>NGROK_AUTHTOKEN</span>
                    {copiedKey === 'secret' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#8AB4F8]" />
                    )}
                  </button>
                  {copiedKey === 'secret' && (
                    <span className="text-xs text-emerald-400">Copied</span>
                  )}
                </div>
              </section>

              {/* Step 3: All-in-One 2-Hour Master Script */}
              <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                      Paste &amp; Run the 2-Hour Master Script
                    </h3>
                    <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                      Paste this single cell into your Kaggle notebook and press{' '}
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#282A2C] border border-[#333537] text-[#E3E3E3] font-medium">
                        <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" /> Run
                      </span>
                      . It installs <code className="font-mono text-[#E3E3E3]">llama.cpp</code>, downloads Qwen4-35B-A3B-Uncensored-Heretic-v3 + Vision projector, starts the server with 32K context &amp; tool calling, opens Ngrok, and keeps the session active for 2 hours.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-[#333537] bg-[#0D0E10] overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[#333537] bg-[#1A1B1E]">
                    <div className="inline-flex items-center gap-2 text-xs text-[#9AA0A6] font-mono min-w-0">
                      <Terminal className="w-3.5 h-3.5 text-[#8AB4F8] shrink-0" aria-hidden="true" />
                      <span className="truncate">kaggle_qwen4_heretic_v3.py</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('script', KAGGLE_MASTER_SCRIPT)}
                      aria-label="Copy Kaggle setup script"
                      className="h-8 px-3 rounded-lg bg-[#282A2C] hover:bg-[#333537] border border-[#444746] text-xs font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      {copiedKey === 'script' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-300">Copied ✓</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#8AB4F8]" />
                          <span>Copy Script</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="p-3.5 sm:p-4 text-[0.75rem] leading-relaxed font-mono text-[#E3E3E3] overflow-x-auto max-h-80 overflow-y-auto whitespace-pre select-all">
                    <code>{KAGGLE_MASTER_SCRIPT}</code>
                  </pre>
                </div>
              </section>

              {/* Step 4: Paste & Chat */}
              <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    4
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                      Paste &amp; Chat
                    </h3>
                    <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                      Copy the <code className="font-mono text-[#E3E3E3]">Base URL</code> (
                      <code className="font-mono text-[#E3E3E3]">https://.../v1</code>) printed by Kaggle, paste it into Lumina&apos;s <strong className="text-[#E3E3E3] font-medium">Endpoint URL</strong> box, click <strong className="text-[#E3E3E3] font-medium">Test → Save URL</strong>, and start chatting! Model ID (<code className="font-mono text-[#E3E3E3]">qwen4-35b-heretic-v3</code>), Context (<code className="font-mono text-[#E3E3E3]">32768</code>), and API Key (<code className="font-mono text-[#E3E3E3]">lm-studio</code>) are already pre-filled.
                    </p>
                  </div>
                </div>

                <div className="ml-0 sm:ml-10 flex flex-wrap gap-2">
                  {[
                    { key: 'model', label: 'Model ID', value: 'qwen4-35b-heretic-v3' },
                    { key: 'ctx', label: 'Context', value: '32768' },
                    { key: 'apiKey', label: 'API Key', value: 'lm-studio' },
                  ].map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleCopy(item.key, item.value)}
                      className="h-8 px-2.5 rounded-lg bg-[#131314] hover:bg-[#282A2C] border border-[#333537] text-[0.75rem] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span className="text-[#9AA0A6]">{item.label}:</span>
                      <span className="font-mono text-[#E3E3E3]">{item.value}</span>
                      {copiedKey === item.key ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3 text-[#8AB4F8]" />
                      )}
                    </button>
                  ))}
                </div>
              </section>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
