import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Info,
  MessageSquare,
  Play,
  SlidersHorizontal,
  Terminal,
  X,
} from 'lucide-react';

type GuideTab = 'chat' | 'image';

interface KaggleSetupGuideModalProps {
  open: boolean;
  onClose: () => void;
}

const KAGGLE_SETUP_SCRIPT = `import os, glob, time, shutil, subprocess, urllib.request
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

# 7. Wait for model & vision projector to load
ready = False
for _ in range(150):
    if proc.poll() is not None:
        print("Server exited early! Last 30 lines of /kaggle/server.log:", flush=True)
        print("\\n".join(open("/kaggle/server.log").read().splitlines()[-30:]), flush=True)
        raise RuntimeError("llama serve failed to start.")
    try:
        with urllib.request.urlopen("http://127.0.0.1:8000/v1/models", timeout=2) as resp:
            if resp.status == 200:
                print("[5/6] Local server ready!", flush=True)
                ready = True
                break
    except Exception:
        time.sleep(2)

if not ready:
    print("Timed out waiting for server. Last 30 lines of /kaggle/server.log:", flush=True)
    print("\\n".join(open("/kaggle/server.log").read().splitlines()[-30:]), flush=True)
    raise TimeoutError("Server did not respond in time.")

# 8. Open Ngrok tunnel
ngrok_token = UserSecretsClient().get_secret("NGROK_AUTHTOKEN")
conf.get_default().auth_token = ngrok_token
tunnel = ngrok.connect(8000, "http")
public_url = tunnel.public_url.replace("http://", "https://")

print("\\n" + "=" * 54, flush=True)
print("[6/6] LUMINA CONNECTION DETAILS:", flush=True)
print(f"Base URL : {public_url}/v1", flush=True)
print(f"Model ID : {MODEL_ALIAS}", flush=True)
print("API Key  : lm-studio", flush=True)
print(f"Context  : {CTX_SIZE} (Vision + Thinking Ready)", flush=True)
print("=" * 54, flush=True)

# 9. Keep Kaggle session active
print(f"\\nKeep-alive active for {KEEP_ALIVE_MINUTES} minutes. (Click Stop anytime to end early.)", flush=True)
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
    print("\\nKeep-alive finished. Server remains active until Kaggle's idle timeout.", flush=True)
except KeyboardInterrupt:
    print("\\nKeep-alive stopped manually.", flush=True)`;

const KAGGLE_IMAGE_SETUP_SCRIPT = `import os, io, gc, time, base64, subprocess, threading, urllib.request
from datetime import datetime

# 1. Fast Hugging Face downloads on Kaggle's large root overlay
os.environ["HF_HOME"] = "/kaggle/hf_cache"
os.environ["HF_HUB_ENABLE_HF_TRANSFER"] = "1"
os.environ["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"

# 2. Auto-install required packages if missing
try:
    import bitsandbytes, accelerate, uvicorn, fastapi
    from pyngrok import ngrok, conf
    from diffusers import QwenImage21Pipeline
    from transformers import Qwen3VLForConditionalGeneration, BitsAndBytesConfig
except ImportError:
    print("Installing dependencies...")
    subprocess.run([
        "pip", "install", "-q", "--upgrade",
        "git+https://github.com/huggingface/diffusers.git",
        "transformers", "accelerate", "bitsandbytes", "hf_transfer",
        "fastapi", "uvicorn", "pyngrok", "pillow", "pydantic",
    ], check=True)
    from pyngrok import ngrok, conf
    from diffusers import QwenImage21Pipeline
    from transformers import Qwen3VLForConditionalGeneration, BitsAndBytesConfig

import torch, uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from kaggle_secrets import UserSecretsClient

# 3. Clear any old pipeline and load BOTH encoder & pipe in aligned float16
for var in ("pipe", "text_encoder"):
    if var in globals():
        del globals()[var]
gc.collect()
torch.cuda.empty_cache()

print("Loading abliterated text encoder (8-bit, float16)...")
bnb_config = BitsAndBytesConfig(load_in_8bit=True)
text_encoder = Qwen3VLForConditionalGeneration.from_pretrained(
    "pottokao/Qwen-Image-2.1-Text-Encoder-Heretic",
    quantization_config=bnb_config,
    torch_dtype=torch.float16,
    device_map="balanced",
)

print("Loading Qwen-Image-2.1-Turbo (float16) across both T4 GPUs...")
pipe = QwenImage21Pipeline.from_pretrained(
    "Qwen/Qwen-Image-2.1-Turbo",
    text_encoder=text_encoder,
    torch_dtype=torch.float16,
    device_map="balanced",
)

for fn_name in ("enable_vae_slicing", "enable_vae_tiling"):
    if hasattr(pipe, fn_name):
        try:
            getattr(pipe, fn_name)()
        except Exception:
            pass
print("Model is ready on both T4 GPUs!", flush=True)

# 4. OpenAI-Compatible FastAPI Image Server
MODEL_ID = "qwen-image-2.1-turbo"
gen_lock = threading.Lock()

app = FastAPI(title="Lumina Qwen-Image-2.1-Turbo Server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"],
)

class ImageGenRequest(BaseModel):
    prompt: str
    model: str | None = MODEL_ID
    size: str | None = "1024x1024"
    n: int | None = 1
    response_format: str | None = "b64_json"
    num_inference_steps: int | None = 8
    seed: int | None = None

@app.get("/v1/health")
def health():
    return {"status": "ok", "model": MODEL_ID}

@app.get("/v1/models")
def list_models():
    return {"object": "list", "data": [{"id": MODEL_ID, "object": "model"}]}

@app.post("/v1/images/generations")
def generate_image(req: ImageGenRequest):
    if not req.prompt or not req.prompt.strip():
        raise HTTPException(status_code=400, detail="Prompt cannot be empty.")
    try:
        w, h = [int(x) for x in (req.size or "1024x1024").lower().split("x")]
        w = max(512, min(1344, (w // 16) * 16))
        h = max(512, min(1344, (h // 16) * 16))
    except Exception:
        w, h = 1024, 1024

    steps = max(4, min(20, req.num_inference_steps or 8))
    generator = torch.Generator(device="cuda:0").manual_seed(req.seed) if req.seed is not None else None

    with gen_lock:
        t0 = time.time()
        try:
            with torch.inference_mode(), torch.amp.autocast("cuda", dtype=torch.float16):
                kwargs = dict(prompt=req.prompt.strip(), width=w, height=h, num_inference_steps=steps)
                if generator is not None:
                    kwargs["generator"] = generator
                image = pipe(**kwargs).images[0]

            buf = io.BytesIO()
            image.save(buf, format="PNG")
            b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
            print(f"[{datetime.now().strftime('%H:%M:%S')}] Generated {w}x{h} in {time.time() - t0:.1f}s", flush=True)
            return {"created": int(time.time()), "data": [{"b64_json": b64}]}
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Image generation failed: {e}")
        finally:
            gc.collect()
            torch.cuda.empty_cache()

# 5. Start Uvicorn & Ngrok Tunnel
threading.Thread(
    target=lambda: uvicorn.run(app, host="0.0.0.0", port=8002, log_level="warning"),
    daemon=True,
).start()
time.sleep(2)

ngrok.kill()
conf.get_default().auth_token = UserSecretsClient().get_secret("NGROK_AUTHTOKEN")
public_url = ngrok.connect(8002, "http").public_url.replace("http://", "https://")

print("\\n" + "=" * 52, flush=True)
print(f"Endpoint URL : {public_url}/v1", flush=True)
print("API Mode     : Image Generation", flush=True)
print(f"Model ID     : {MODEL_ID}", flush=True)
print("Context      : Auto", flush=True)
print("API Key      : lm-studio", flush=True)
print("=" * 52, flush=True)

# 6. Keep Kaggle alive for 2 hours
KEEP_ALIVE_MINUTES = 120
try:
    for minute in range(1, KEEP_ALIVE_MINUTES + 1):
        time.sleep(60)
        if minute % 5 == 0:
            print(f"[{datetime.now().strftime('%H:%M:%S')}] Image Server OK | {KEEP_ALIVE_MINUTES - minute} min left", flush=True)
except KeyboardInterrupt:
    print("\\nKeep-alive stopped manually.", flush=True)`;

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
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
  const [activeTab, setActiveTab] = useState<GuideTab>('chat');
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
            {/* Sticky Modal Header + Minimalist 2-Tab Switcher */}
            <div className="border-b border-[#333537] bg-[#1E1F20] shrink-0">
              <div className="flex items-center justify-between gap-3 px-4 sm:px-6 pt-3.5 sm:pt-4 pb-3">
                <div className="min-w-0">
                  <h2
                    id="kaggle-guide-title"
                    className="text-base sm:text-lg font-semibold text-[#E3E3E3] leading-snug text-balance"
                  >
                    {activeTab === 'chat'
                      ? 'Kaggle Free-Tier Setup Guide (Qwen4 35B)'
                      : 'Kaggle Free-Tier Setup Guide (Qwen-Image 2.1)'}
                  </h2>
                  <p className="text-xs text-[#9AA0A6] mt-0.5">
                    {activeTab === 'chat'
                      ? 'Run Qwen4-35B-A3B-Unbound (128K context + Vision) free on dual T4 GPUs via Ngrok.'
                      : 'Deploy Qwen-Image-2.1-Turbo free on dual T4 GPUs and connect via Ngrok in 4 steps.'}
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

              {/* Minimalist 2-Tab Switcher */}
              <div className="px-4 sm:px-6 pb-3">
                <div
                  role="tablist"
                  aria-label="Kaggle setup guide model type"
                  className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#131314] border border-[#333537]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'chat'}
                    onClick={() => setActiveTab('chat')}
                    className={`h-9 px-3 rounded-lg text-xs sm:text-[0.8125rem] font-medium inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap truncate cursor-pointer ${
                      activeTab === 'chat'
                        ? 'bg-[#282A2C] text-[#E3E3E3] border border-[#444746] shadow-xs'
                        : 'text-[#9AA0A6] hover:text-[#E3E3E3]'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0 text-[#8AB4F8]" aria-hidden="true" />
                    <span className="truncate">Chat (Qwen4 35B)</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'image'}
                    onClick={() => setActiveTab('image')}
                    className={`h-9 px-3 rounded-lg text-xs sm:text-[0.8125rem] font-medium inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap truncate cursor-pointer ${
                      activeTab === 'image'
                        ? 'bg-[#282A2C] text-[#E3E3E3] border border-[#444746] shadow-xs'
                        : 'text-[#9AA0A6] hover:text-[#E3E3E3]'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5 shrink-0 text-purple-300" aria-hidden="true" />
                    <span className="truncate">Image (Qwen-Image 2.1)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-5 bg-[#131314]">
              {/* Top Quick-Links Row */}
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

              {activeTab === 'chat' ? (
                <>

              {/* Step 1: Get your Ngrok token */}
              <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-2.5">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                      Get your Ngrok token
                    </h3>
                    <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                      Open{' '}
                      <a
                        href="https://dashboard.ngrok.com/get-started/your-authtoken"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#8AB4F8] hover:underline font-mono"
                      >
                        dashboard.ngrok.com
                      </a>{' '}
                      → <strong className="text-[#E3E3E3] font-medium">Your Authtoken</strong> → copy it.
                    </p>
                  </div>
                </div>
              </section>

              {/* Step 2: Create a Kaggle Notebook */}
              <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-2.5">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                      Create a Kaggle Notebook
                    </h3>
                    <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                      Sign in to{' '}
                      <a
                        href="https://www.kaggle.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#8AB4F8] hover:underline"
                      >
                        Kaggle
                      </a>{' '}
                      and click <strong className="text-[#E3E3E3] font-medium">Create → New Notebook</strong> (requires a phone-verified Kaggle account).
                    </p>
                  </div>
                </div>
              </section>

              {/* Step 3: Configure Session Options (right sidebar) */}
              <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3.5">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                      Configure Session Options (right sidebar)
                    </h3>
                    <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                      Set <strong className="text-[#E3E3E3] font-medium">Accelerator:</strong> <code className="font-mono text-[#E3E3E3]">GPU T4 x2</code>,{' '}
                      <strong className="text-[#E3E3E3] font-medium">Internet:</strong> <code className="font-mono text-[#E3E3E3]">ON</code>, and{' '}
                      <strong className="text-[#E3E3E3] font-medium">Persistence:</strong> <code className="font-mono text-[#E3E3E3]">OFF</code>{' '}
                      <em className="text-[#9AA0A6]">(important: keeps the ~38 GB model in scratch space instead of <code className="font-mono">/kaggle/working</code>)</em>.
                    </p>
                  </div>
                </div>

                {/* Mini UI Mockup: Kaggle Right-Hand Notebook Options Panel */}
                <div
                  aria-label="Kaggle Notebook Options panel preview"
                  className="rounded-xl border border-[#333537] bg-[#131314] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-[#333537]/80 pb-2">
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-[#E3E3E3]">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#9AA0A6]" aria-hidden="true" />
                      <span>Notebook Options</span>
                    </div>
                    <span className="text-[0.6875rem] text-[#9AA0A6]">Right sidebar</span>
                  </div>

                  <div className="space-y-2.5">
                    {/* Accelerator Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#4285F4]/10 border border-[#4285F4]/40 px-3 py-2">
                      <div>
                        <div className="text-xs font-medium text-[#E3E3E3]">Accelerator</div>
                        <div className="text-[0.6875rem] text-[#9AA0A6]">Required for ~38 GB model + Vision</div>
                      </div>
                      <div className="inline-flex items-center gap-2 rounded-md bg-[#1E1F20] border border-[#4285F4]/50 px-2.5 py-1 text-xs font-mono text-[#8AB4F8]">
                        <span>GPU T4 x2</span>
                        <svg
                          className="w-3 h-3 text-[#8AB4F8]"
                          viewBox="0 0 12 12"
                          fill="none"
                          aria-hidden="true"
                        >
                          <path
                            d="M3 4.5L6 7.5L9 4.5"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </div>
                    </div>

                    {/* Internet Toggle Row */}
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-[#1E1F20]/70 border border-[#333537] px-3 py-2">
                      <div className="text-xs font-medium text-[#E3E3E3]">Internet</div>
                      <div className="inline-flex items-center gap-2">
                        <span className="text-[0.6875rem] font-medium text-emerald-400">ON</span>
                        <span
                          aria-hidden="true"
                          className="w-8 h-4.5 rounded-full bg-emerald-500 p-0.5 flex items-center justify-end"
                        >
                          <span className="w-3.5 h-3.5 rounded-full bg-white shadow-xs" />
                        </span>
                      </div>
                    </div>

                    {/* Persistence Row */}
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-[#1E1F20]/40 border border-[#333537]/70 px-3 py-2">
                      <div className="text-xs font-medium text-[#9AA0A6]">Persistence</div>
                      <span className="text-xs font-mono text-[#9AA0A6]">OFF</span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Step 4: Add Ngrok Secret */}
              <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3.5">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    4
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                      Add Ngrok Secret
                    </h3>
                    <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                      Top menu → <strong className="text-[#E3E3E3] font-medium">Add-ons → Secrets → Add a new secret</strong> with Label{' '}
                      <code className="font-mono text-[#E3E3E3]">NGROK_AUTHTOKEN</code> and your token as Value, then check the box to attach it.
                    </p>
                  </div>
                </div>

                {/* Mini UI Mockup: Kaggle Add-ons -> Secrets Dialog */}
                <div
                  aria-label="Kaggle Secrets dialog preview"
                  className="rounded-xl border border-[#333537] bg-[#131314] p-3.5 space-y-3"
                >
                  <div className="flex items-center gap-1.5 text-[0.6875rem] text-[#9AA0A6] border-b border-[#333537]/80 pb-2">
                    <span className="text-[#E3E3E3] font-medium">Add-ons</span>
                    <span aria-hidden="true">›</span>
                    <span className="text-[#E3E3E3] font-medium">Secrets</span>
                    <span aria-hidden="true">›</span>
                    <span className="text-[#8AB4F8]">Add a new secret</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* Label field with 1-click Copy */}
                    <div className="space-y-1">
                      <div className="text-[0.6875rem] text-[#9AA0A6]">Label</div>
                      <div className="flex items-center justify-between gap-2 h-9 px-2.5 rounded-lg bg-[#1E1F20] border border-[#4285F4]/45">
                        <code className="text-xs font-mono text-[#E3E3E3] truncate">
                          NGROK_AUTHTOKEN
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy('secretLabel', 'NGROK_AUTHTOKEN')}
                          aria-label="Copy NGROK_AUTHTOKEN label"
                          className="h-7 px-2 rounded-md bg-[#282A2C] hover:bg-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer"
                        >
                          {copiedKey === 'secretLabel' ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-[#9AA0A6]" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Value field */}
                    <div className="space-y-1">
                      <div className="text-[0.6875rem] text-[#9AA0A6]">Value</div>
                      <div className="flex items-center h-9 px-2.5 rounded-lg bg-[#1E1F20] border border-[#333537] text-xs font-mono text-[#9AA0A6] truncate">
                        paste token from Ngrok link above
                      </div>
                    </div>
                  </div>

                  {/* Attached Checkbox Row */}
                  <div className="flex items-center gap-2.5 rounded-lg bg-[#1E1F20]/70 border border-[#333537] px-3 py-2">
                    <span
                      aria-hidden="true"
                      className="w-4 h-4 rounded bg-[#4285F4] flex items-center justify-center shrink-0"
                    >
                      <Check className="w-3 h-3 text-white stroke-[3]" />
                    </span>
                    <span className="text-xs text-[#E3E3E3]">
                      Check <code className="font-mono text-[#8AB4F8]">NGROK_AUTHTOKEN</code> to attach it to this notebook
                    </span>
                  </div>
                </div>
              </section>

              {/* Step 5: Paste & Run Script */}
              <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3.5">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    5
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                      Paste &amp; Run Script
                    </h3>
                    <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                      Paste the script below into <strong className="text-[#E3E3E3] font-medium">Cell 1</strong> and click{' '}
                      <strong className="text-[#E3E3E3] font-medium inline-flex items-center gap-1">Run <Play className="w-3 h-3 fill-current inline" aria-hidden="true" /></strong>.
                      First run takes ~4–7 minutes to download the model and vision files.
                    </p>
                  </div>
                </div>

                {/* Dark Code Block with 1-Click Copy Script */}
                <div className="rounded-xl border border-[#333537] bg-[#131314] overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[#333537] bg-[#1A1B1C]">
                    <div className="inline-flex items-center gap-2 text-xs text-[#9AA0A6]">
                      <Terminal className="w-3.5 h-3.5 text-[#8AB4F8]" aria-hidden="true" />
                      <span className="font-mono">kaggle_qwen4_35b.py</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('script', KAGGLE_SETUP_SCRIPT)}
                      className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer ${
                        copiedKey === 'script'
                          ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                          : 'bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[#E3E3E3]'
                      }`}
                    >
                      {copiedKey === 'script' ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Copied ✓</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Script</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="p-3.5 text-[0.71875rem] leading-relaxed font-mono text-[#E3E3E3] overflow-x-auto max-h-72 overflow-y-auto select-all">
                    <code>{KAGGLE_SETUP_SCRIPT}</code>
                  </pre>
                </div>
              </section>

              {/* Step 6: Connect Lumina */}
              <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3.5">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    6
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                      Connect Lumina
                    </h3>
                    <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                      Copy the printed <strong className="text-[#E3E3E3] font-medium">Base URL</strong> (<code className="font-mono text-[#E3E3E3]">https://.../v1</code>) and paste it into Lumina&apos;s Base URL field—Model ID (<code className="font-mono text-[#E3E3E3]">qwen4-35b-a3b-unbound</code>) and API Key (<code className="font-mono text-[#E3E3E3]">lm-studio</code>) are already pre-filled.
                    </p>
                  </div>
                </div>

                {/* Mini UI Mockup: Kaggle Output Values with Quick-Copy */}
                <div
                  aria-label="Expected Kaggle output preview"
                  className="rounded-xl border border-[#333537] bg-[#131314] divide-y divide-[#333537]/80 overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="text-[0.6875rem] text-[#9AA0A6]">Endpoint URL (printed by Kaggle)</div>
                      <div className="text-xs font-mono text-[#8AB4F8] truncate mt-0.5">
                        https://xxxx.ngrok-free.app/v1
                      </div>
                    </div>
                    <span className="text-[0.6875rem] text-[#9AA0A6] whitespace-nowrap shrink-0">
                      Copy from output
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="text-[0.6875rem] text-[#9AA0A6]">API Mode</div>
                      <div className="text-xs font-mono text-[#8AB4F8] truncate mt-0.5">
                        Chat Completions
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('chatApiMode', 'Chat Completions')}
                      aria-label="Copy API Mode Chat Completions"
                      className="h-8 px-2.5 rounded-lg bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer"
                    >
                      {copiedKey === 'chatApiMode' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-[#9AA0A6]" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="text-[0.6875rem] text-[#9AA0A6]">Model ID</div>
                      <div className="text-xs font-mono text-[#E3E3E3] truncate mt-0.5">
                        qwen4-35b-a3b-unbound
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('modelId', 'qwen4-35b-a3b-unbound')}
                      aria-label="Copy Model ID qwen4-35b-a3b-unbound"
                      className="h-8 px-2.5 rounded-lg bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer"
                    >
                      {copiedKey === 'modelId' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-[#9AA0A6]" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#333537]/80">
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <div className="text-[0.6875rem] text-[#9AA0A6]">Context</div>
                        <div className="text-xs font-mono text-[#E3E3E3] truncate mt-0.5">
                          131072
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy('contextLength', '131072')}
                        aria-label="Copy Context 131072"
                        className="h-8 px-2.5 rounded-lg bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer"
                      >
                        {copiedKey === 'contextLength' ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3 text-[#9AA0A6]" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <div className="text-[0.6875rem] text-[#9AA0A6]">API Key</div>
                        <div className="text-xs font-mono text-[#E3E3E3] truncate mt-0.5">
                          lm-studio
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy('apiKey', 'lm-studio')}
                        aria-label="Copy API Key lm-studio"
                        className="h-8 px-2.5 rounded-lg bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer"
                      >
                        {copiedKey === 'apiKey' ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3 text-[#9AA0A6]" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </section>
                </>
              ) : (
                <>
                  {/* IMAGE TAB — Step 1: Create & Configure Kaggle Notebook */}
                  <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3.5">
                    <div className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <div className="min-w-0 space-y-1">
                        <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                          Create &amp; Configure Kaggle Notebook
                        </h3>
                        <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                          Sign in to{' '}
                          <a
                            href="https://www.kaggle.com/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#8AB4F8] hover:underline"
                          >
                            Kaggle
                          </a>{' '}
                          and click <strong className="text-[#E3E3E3] font-medium">Create → New Notebook</strong>.
                          Open the right-hand <strong className="text-[#E3E3E3] font-medium">Notebook Options</strong> panel and set:
                        </p>
                      </div>
                    </div>

                    {/* Mini Visual Card: Kaggle Notebook Options */}
                    <div
                      aria-label="Kaggle Notebook Options panel preview for Image Generation"
                      className="rounded-xl border border-[#333537] bg-[#131314] p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-[#333537]/80 pb-2">
                        <div className="inline-flex items-center gap-2 text-xs font-medium text-[#E3E3E3]">
                          <SlidersHorizontal className="w-3.5 h-3.5 text-[#9AA0A6]" aria-hidden="true" />
                          <span>Notebook Options</span>
                        </div>
                        <span className="text-[0.6875rem] text-[#9AA0A6]">Right sidebar</span>
                      </div>

                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#4285F4]/10 border border-[#4285F4]/40 px-3 py-2">
                          <div>
                            <div className="text-xs font-medium text-[#E3E3E3]">Accelerator</div>
                            <div className="text-[0.6875rem] text-[#9AA0A6]">
                              Balances Qwen-Image-2.1-Turbo + 8-bit encoder across 2×16 GB VRAM
                            </div>
                          </div>
                          <div className="inline-flex items-center gap-2 rounded-md bg-[#1E1F20] border border-[#4285F4]/50 px-2.5 py-1 text-xs font-mono text-[#8AB4F8]">
                            <span>GPU T4 x2</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 rounded-lg bg-[#1E1F20]/70 border border-[#333537] px-3 py-2">
                          <div className="text-xs font-medium text-[#E3E3E3]">Internet</div>
                          <div className="inline-flex items-center gap-2">
                            <span className="text-[0.6875rem] font-medium text-emerald-400">ON</span>
                            <span
                              aria-hidden="true"
                              className="w-8 h-4.5 rounded-full bg-emerald-500 p-0.5 flex items-center justify-end"
                            >
                              <span className="w-3.5 h-3.5 rounded-full bg-white shadow-xs" />
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 rounded-lg bg-[#1E1F20]/40 border border-[#333537]/70 px-3 py-2">
                          <div className="text-xs font-medium text-[#9AA0A6]">Persistence</div>
                          <span className="text-xs font-mono text-[#9AA0A6]">Off</span>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* IMAGE TAB — Step 2: Add Ngrok Secret */}
                  <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3.5">
                    <div className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <div className="min-w-0 space-y-1">
                        <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                          Add Ngrok Secret
                        </h3>
                        <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                          In Kaggle&apos;s top menu bar, click{' '}
                          <strong className="text-[#E3E3E3] font-medium">Add-ons → Secrets → Add Secret</strong>.
                          Set the label below, paste your{' '}
                          <a
                            href="https://dashboard.ngrok.com/get-started/your-authtoken"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#8AB4F8] hover:underline"
                          >
                            Ngrok Authtoken
                          </a>
                          , save it, and check the box to attach it.
                        </p>
                      </div>
                    </div>

                    <div
                      aria-label="Kaggle Secrets dialog preview for Image Generation"
                      className="rounded-xl border border-[#333537] bg-[#131314] p-3.5 space-y-3"
                    >
                      <div className="flex items-center gap-1.5 text-[0.6875rem] text-[#9AA0A6] border-b border-[#333537]/80 pb-2">
                        <span className="text-[#E3E3E3] font-medium">Add-ons</span>
                        <span aria-hidden="true">›</span>
                        <span className="text-[#E3E3E3] font-medium">Secrets</span>
                        <span aria-hidden="true">›</span>
                        <span className="text-[#8AB4F8]">Add Secret</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <div className="text-[0.6875rem] text-[#9AA0A6]">Label</div>
                          <div className="flex items-center justify-between gap-2 h-9 px-2.5 rounded-lg bg-[#1E1F20] border border-[#4285F4]/45">
                            <code className="text-xs font-mono text-[#E3E3E3] truncate">
                              NGROK_AUTHTOKEN
                            </code>
                            <button
                              type="button"
                              onClick={() => handleCopy('imgSecretLabel', 'NGROK_AUTHTOKEN')}
                              aria-label="Copy NGROK_AUTHTOKEN label"
                              className="h-7 px-2 rounded-md bg-[#282A2C] hover:bg-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer"
                            >
                              {copiedKey === 'imgSecretLabel' ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  <span className="text-emerald-400">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3 text-[#9AA0A6]" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="text-[0.6875rem] text-[#9AA0A6]">Value</div>
                          <div className="flex items-center h-9 px-2.5 rounded-lg bg-[#1E1F20] border border-[#333537] text-xs font-mono text-[#9AA0A6] truncate">
                            paste token from Ngrok link above
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 rounded-xl bg-[#131314] border border-[#333537] px-3 py-2.5 text-xs text-[#9AA0A6]">
                      <Info className="w-3.5 h-3.5 text-[#8AB4F8] shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        Ngrok&apos;s free plan allows 1 active tunnel per account. If you run both Chat and Image notebooks at the same time, use a second Ngrok account&apos;s token here.
                      </span>
                    </div>
                  </section>

                  {/* IMAGE TAB — Step 3: Paste & Run the Single Self-Healing Master Script */}
                  <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3.5">
                    <div className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <div className="min-w-0 space-y-1">
                        <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                          Paste &amp; Run the Single Self-Healing Master Script
                        </h3>
                        <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                          Create <strong className="text-[#E3E3E3] font-medium">ONE code cell</strong>, paste this script,
                          and click <strong className="text-[#E3E3E3] font-medium inline-flex items-center gap-1">Run <Play className="w-3 h-3 fill-current inline" aria-hidden="true" /></strong>.
                          It installs dependencies, loads <code className="font-mono text-[#E3E3E3]">Qwen/Qwen-Image-2.1-Turbo</code> + <code className="font-mono text-[#E3E3E3]">pottokao/Qwen-Image-2.1-Text-Encoder-Heretic</code> across both T4 GPUs, launches an OpenAI-compatible FastAPI image server, and keeps Kaggle awake for 2 hours.
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#333537] bg-[#131314] overflow-hidden">
                      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[#333537] bg-[#1A1B1C]">
                        <div className="inline-flex items-center gap-2 text-xs text-[#9AA0A6]">
                          <Terminal className="w-3.5 h-3.5 text-[#8AB4F8]" aria-hidden="true" />
                          <span className="font-mono">kaggle_qwen_image_2_1.py</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy('imageScript', KAGGLE_IMAGE_SETUP_SCRIPT)}
                          className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer ${
                            copiedKey === 'imageScript'
                              ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                              : 'bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[#E3E3E3]'
                          }`}
                        >
                          {copiedKey === 'imageScript' ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Copied ✓</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Script</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="p-3.5 text-[0.71875rem] leading-relaxed font-mono text-[#E3E3E3] overflow-x-auto max-h-72 overflow-y-auto select-all">
                        <code>{KAGGLE_IMAGE_SETUP_SCRIPT}</code>
                      </pre>
                    </div>
                  </section>

                  {/* IMAGE TAB — Step 4: Copy Credentials into Lumina */}
                  <section className="rounded-2xl border border-[#333537] bg-[#1E1F20] p-4 sm:p-5 space-y-3.5">
                    <div className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-[#4285F4]/15 border border-[#4285F4]/35 text-[#8AB4F8] text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                        4
                      </span>
                      <div className="min-w-0 space-y-1">
                        <h3 className="text-sm sm:text-[0.9375rem] font-semibold text-[#E3E3E3]">
                          Copy Credentials into Lumina
                        </h3>
                        <p className="text-xs sm:text-[0.8125rem] text-[#9AA0A6] leading-relaxed">
                          Once Kaggle prints your connection block, click <strong className="text-[#E3E3E3] font-medium">Add Endpoint</strong> in Custom Endpoints and enter these values:
                        </p>
                      </div>
                    </div>

                    <div
                      aria-label="Expected Kaggle Image Generation output preview"
                      className="rounded-xl border border-[#333537] bg-[#131314] divide-y divide-[#333537]/80 overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <div className="text-[0.6875rem] text-[#9AA0A6]">Endpoint URL</div>
                          <div className="text-xs font-mono text-[#8AB4F8] truncate mt-0.5">
                            https://xxxx.ngrok-free.app/v1
                          </div>
                        </div>
                        <span className="text-[0.6875rem] text-[#9AA0A6] whitespace-nowrap shrink-0">
                          Printed by Kaggle
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <div className="text-[0.6875rem] text-[#9AA0A6]">API Mode</div>
                          <div className="text-xs font-mono text-purple-300 truncate mt-0.5">
                            Image Generation
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy('imgApiMode', 'Image Generation')}
                          aria-label="Copy API Mode Image Generation"
                          className="h-8 px-2.5 rounded-lg bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer"
                        >
                          {copiedKey === 'imgApiMode' ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-[#9AA0A6]" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <div className="text-[0.6875rem] text-[#9AA0A6]">Model ID</div>
                          <div className="text-xs font-mono text-[#E3E3E3] truncate mt-0.5">
                            qwen-image-2.1-turbo
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy('imgModelId', 'qwen-image-2.1-turbo')}
                          aria-label="Copy Model ID qwen-image-2.1-turbo"
                          className="h-8 px-2.5 rounded-lg bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer"
                        >
                          {copiedKey === 'imgModelId' ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-[#9AA0A6]" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#333537]/80">
                        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                          <div className="min-w-0">
                            <div className="text-[0.6875rem] text-[#9AA0A6]">Context</div>
                            <div className="text-xs font-mono text-[#E3E3E3] truncate mt-0.5">
                              Auto
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy('imgContext', 'Auto')}
                            aria-label="Copy Context Auto"
                            className="h-8 px-2.5 rounded-lg bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer"
                          >
                            {copiedKey === 'imgContext' ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span className="text-emerald-400">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3 text-[#9AA0A6]" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                          <div className="min-w-0">
                            <div className="text-[0.6875rem] text-[#9AA0A6]">API Key</div>
                            <div className="text-xs font-mono text-[#E3E3E3] truncate mt-0.5">
                              lm-studio
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy('imgApiKey', 'lm-studio')}
                            aria-label="Copy API Key lm-studio"
                            className="h-8 px-2.5 rounded-lg bg-[#282A2C] hover:bg-[#333537] border border-[#333537] text-[0.6875rem] font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] transition-colors cursor-pointer"
                          >
                            {copiedKey === 'imgApiKey' ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span className="text-emerald-400">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3 text-[#9AA0A6]" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 rounded-xl bg-[#131314] border border-[#333537] px-3 py-2.5 text-xs text-[#9AA0A6]">
                      <Info className="w-3.5 h-3.5 text-[#8AB4F8] shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        Uncheck <strong className="text-[#E3E3E3] font-medium">&apos;Use for new chats&apos;</strong> if you want your text model to remain the default, then click <strong className="text-[#E3E3E3] font-medium">Test → Save</strong>.
                      </span>
                    </div>
                  </section>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
