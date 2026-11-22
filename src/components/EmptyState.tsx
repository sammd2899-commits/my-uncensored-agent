import { motion } from 'motion/react';
import { Code2, Cpu, FileText, Sparkles } from 'lucide-react';
import type { CustomEndpoint } from '../types';

interface StarterPrompt {
  label: string;
  prompt: string;
  icon: typeof Code2;
}

const STARTER_PROMPTS: StarterPrompt[] = [
  {
    label: 'Debug a FastAPI async bottleneck',
    prompt:
      'Review a Python FastAPI endpoint that blocks the event loop during database queries and rewrite it cleanly using async SQLAlchemy with connection pooling.',
    icon: Code2,
  },
  {
    label: 'Benchmark quantization trade-offs',
    prompt:
      'Compare Q4_K_M, Q5_K_M, and Q8_0 GGUF quantization for a 27B parameter model running on dual Kaggle T4 GPUs in llama.cpp—cover VRAM fit, tokens/sec, and coding accuracy.',
    icon: Cpu,
  },
  {
    label: 'Draft an architecture decision record',
    prompt:
      'Help me write a concise Architecture Decision Record (ADR) for moving client-side AI chat history to IndexedDB vs localStorage with JSON export/import backup.',
    icon: FileText,
  },
  {
    label: 'Optimize a messy prompt with Agent Mode',
    prompt:
      'Hey so I have like a huge messy CSV file with sales dates and prices and duplicate rows and I kinda need a python script using pandas that cleans it up and gives me monthly totals and saves a clean file thanks',
    icon: Sparkles,
  },
];

interface EmptyStateProps {
  activeEndpoint: CustomEndpoint | undefined;
  onSelectPrompt: (prompt: string) => void;
  onOpenQuickUrl: () => void;
}

export function EmptyState({
  activeEndpoint,
  onSelectPrompt,
  onOpenQuickUrl,
}: EmptyStateProps) {
  const isDefaultPlaceholderUrl = activeEndpoint?.url.includes('your-tunnel.ngrok-free.app');

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="flex-1 flex flex-col items-center justify-center px-4 sm:px-6 pt-4 pb-6 sm:py-10 max-w-[780px] w-full mx-auto"
    >
      <div className="w-full my-auto">
        <div className="w-full text-left sm:text-center pt-4 sm:pt-6 mb-6 sm:mb-9">
          <h1 className="text-3xl sm:text-[2.625rem] font-semibold tracking-tight leading-[1.18] [text-wrap:balance]">
            <span className="accent-gradient-text">Hello, Sameer</span>
          </h1>
          <p className="mt-2 text-2xl sm:text-[2rem] font-medium tracking-tight text-[#5F6368] dark:text-[#9AA0A6] leading-snug [text-wrap:balance]">
            What shall we build today?
          </p>

          {isDefaultPlaceholderUrl && (
            <div className="mt-4 sm:mt-5 inline-flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 rounded-2xl bg-[#F0F4F9] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-xs sm:text-sm text-[#5F6368] dark:text-[#9AA0A6]">
              <span>Connect your Kaggle Ngrok tunnel to start streaming.</span>
              <button
                type="button"
                onClick={onOpenQuickUrl}
                className="font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:underline whitespace-nowrap cursor-pointer"
              >
                Set Endpoint URL →
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 w-full">
          {STARTER_PROMPTS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => onSelectPrompt(item.prompt)}
                className="group text-left p-3 sm:p-4 rounded-2xl bg-[#F0F4F9] dark:bg-[#1E1F20] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] border border-transparent hover:border-[#DDE3EA] dark:hover:border-[#333537] transition-all duration-150 flex flex-col justify-between gap-2 min-h-[88px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4]"
              >
                <span className="text-[0.84375rem] sm:text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] leading-snug line-clamp-2">
                  {item.label}
                </span>
                <span className="self-end w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/80 dark:bg-[#131314]/80 flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] group-hover:text-[#1F1F1F] dark:group-hover:text-[#E3E3E3] transition-colors shrink-0">
                  <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </motion.div>
  );
}
