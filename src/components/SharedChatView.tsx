import { useEffect, useState } from 'react';
import { AlertCircle, ArrowUpRight, Check, Copy, Loader2, Lock } from 'lucide-react';
import type { PublicSharedChat, SupabaseConfig } from '../types';
import { fetchPublicSharedChat } from '../services/supabaseClient';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SparkleIcon } from './SparkleIcon';

interface SharedChatViewProps {
  shareId: string;
  supabaseConfig: SupabaseConfig;
  onNavigateHome: () => void;
}

export function SharedChatView({
  shareId,
  supabaseConfig,
  onNavigateHome,
}: SharedChatViewProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chat, setChat] = useState<PublicSharedChat | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      const res = await fetchPublicSharedChat(supabaseConfig, shareId);
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) {
        setError(res.error);
        setChat(null);
        return;
      }
      setChat(res.chat);
    })();
    return () => {
      cancelled = true;
    };
  }, [shareId, supabaseConfig]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#131314] text-[#E3E3E3] flex flex-col">
      {/* Minimal Read-Only Header */}
      <header className="sticky top-0 z-20 h-14 px-4 sm:px-6 border-b border-[#333537]/80 bg-[#131314]/90 backdrop-blur-md flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <SparkleIcon className="w-5 h-5 shrink-0" />
          <span className="text-sm font-semibold tracking-tight text-[#E3E3E3] whitespace-nowrap">
            Lumina
          </span>
          <span className="text-xs text-[#9AA0A6] hidden sm:inline">· Read-only shared chat</span>
        </div>

        <button
          type="button"
          onClick={onNavigateHome}
          className="h-9 px-3.5 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] border border-[#333537] text-xs font-medium text-[#E3E3E3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <span>Open Lumina</span>
          <ArrowUpRight className="w-3.5 h-3.5 text-[#8AB4F8]" />
        </button>
      </header>

      {/* Transcript Body */}
      <main className="flex-1 w-full max-w-[780px] mx-auto px-4 sm:px-6 py-8">
        {loading && (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-sm text-[#9AA0A6]">
            <Loader2 className="w-6 h-6 animate-spin text-[#4285F4]" />
            <span>Loading shared conversation...</span>
          </div>
        )}

        {!loading && error && (
          <div className="py-20 max-w-md mx-auto text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#1E1F20] border border-[#333537] flex items-center justify-center mx-auto text-rose-400">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold text-[#E3E3E3]">Chat Unavailable</h1>
              <p className="text-sm text-[#9AA0A6] leading-relaxed">{error}</p>
            </div>
            <button
              type="button"
              onClick={onNavigateHome}
              className="h-10 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium transition-colors cursor-pointer"
            >
              Go to Lumina
            </button>
          </div>
        )}

        {!loading && chat && (
          <article className="space-y-8">
            <div className="space-y-2 pb-5 border-b border-[#333537]">
              <h1 className="text-xl sm:text-2xl font-semibold text-[#E3E3E3] text-balance">
                {chat.title}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#9AA0A6]">
                <span>{chat.messages.length} messages</span>
                {chat.modelId && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{chat.modelId}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{new Date(chat.updatedAt).toLocaleDateString()}</span>
              </div>
            </div>

            {chat.messages.length === 0 ? (
              <p className="text-sm text-[#9AA0A6] py-8 text-center">
                This shared conversation has no messages yet.
              </p>
            ) : (
              <div className="space-y-7">
                {chat.messages.map((msg) =>
                  msg.role === 'user' ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] sm:max-w-[78%] rounded-3xl rounded-br-lg bg-[#282A2C] px-5 py-3.5 text-[0.96875rem] sm:text-[1rem] leading-7 text-[#E3E3E3] whitespace-pre-wrap break-words">
                        {msg.content}
                      </div>
                    </div>
                  ) : (
                    <div key={msg.id} className="flex items-start gap-3.5">
                      <div className="w-7 h-7 rounded-full bg-[#1E1F20] border border-[#333537] flex items-center justify-center shrink-0 mt-0.5">
                        <SparkleIcon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="text-[0.96875rem] sm:text-[1rem] leading-7 text-[#E3E3E3]">
                          <MarkdownRenderer content={msg.content} />
                        </div>
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 text-xs text-[#9AA0A6] hover:text-[#E3E3E3] transition-colors cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span className="text-emerald-400">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                          {msg.modelId && (
                            <span className="text-[0.6875rem] font-mono text-[#9AA0A6]/75">
                              · {msg.modelId}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                )}
              </div>
            )}

            <footer className="pt-8 border-t border-[#333537] flex flex-wrap items-center justify-between gap-3 text-xs text-[#9AA0A6]">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>Read-only snapshot shared via Lumina</span>
              </span>
              <button
                type="button"
                onClick={onNavigateHome}
                className="text-[#8AB4F8] hover:underline font-medium cursor-pointer"
              >
                Start your own chat →
              </button>
            </footer>
          </article>
        )}
      </main>
    </div>
  );
}
