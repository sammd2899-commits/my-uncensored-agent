import type { ChatMessage, MemoryItem } from '../types';

/**
 * Lightweight token estimator (~4 chars per token + per-message framing overhead)
 * tuned for local llama.cpp / Qwen / Llama context budgeting.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function parseContextWindow(contextLength?: string): number {
  if (!contextLength) return 32768;
  const cleaned = contextLength.trim().toLowerCase();
  if (!cleaned || cleaned === 'auto') return 32768;
  const numeric = Number(cleaned.replace(/[^0-9]/g, ''));
  if (!Number.isFinite(numeric) || numeric < 512) return 32768;
  return numeric;
}

export function estimateChatTokens(params: {
  messages: ChatMessage[];
  systemPrompt?: string;
  memories?: MemoryItem[];
  compactedSummary?: string;
  draftText?: string;
}): number {
  let total = 0;
  if (params.systemPrompt) {
    total += estimateTokens(params.systemPrompt) + 8;
  }
  if (params.memories && params.memories.length > 0) {
    const active = params.memories.filter((m) => m.enabled);
    if (active.length > 0) {
      total += estimateTokens(active.map((m) => `- ${m.content}`).join('\n')) + 24;
    }
  }
  if (params.compactedSummary) {
    total += estimateTokens(params.compactedSummary) + 20;
  }
  for (const msg of params.messages) {
    if (msg.error) continue;
    const body = msg.role === 'user' && msg.promptUsed ? msg.promptUsed : msg.content;
    total += estimateTokens(body) + 8;
    if (msg.attachments && msg.attachments.length > 0) {
      for (const att of msg.attachments) {
        total += estimateTokens(att.content) + 12;
      }
    }
  }
  if (params.draftText) {
    total += estimateTokens(params.draftText);
  }
  return total;
}

export function formatTokenCount(count: number): string {
  if (count >= 1000) {
    return `${(count / 1000).toFixed(1)}k`;
  }
  return String(count);
}
