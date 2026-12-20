import type { ChatMessage, MemoryItem, WireMessageContent } from '../types';
import { selectMemoriesForPrompt } from './memoryUtils';

export const DEFAULT_CONTEXT_WINDOW = 131072;
export const SAFE_MAX_OUTPUT_TOKENS = 4096;
export const DEFAULT_CONTEXT_BUDGET_RATIO = 0.85;

/**
 * Lightweight token estimator (~3.5 chars per token, conservative for Qwen/Llama)
 * tuned for local llama.cpp context budgeting so prompts never overflow.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 3.5));
}

export function parseContextWindow(contextLength?: string): number {
  if (!contextLength) return DEFAULT_CONTEXT_WINDOW;
  const cleaned = contextLength.trim().toLowerCase();
  if (!cleaned || cleaned === 'auto') return DEFAULT_CONTEXT_WINDOW;
  const numeric = Number(cleaned.replace(/[^0-9]/g, ''));
  if (!Number.isFinite(numeric) || numeric < 512) return DEFAULT_CONTEXT_WINDOW;
  return numeric;
}

/**
 * Caps outgoing `max_tokens` to 2048–4096 (and never equal to the full context window)
 * so generation budget cannot trigger `Context size has been exceeded`.
 */
export function capOutputMaxTokens(requestedMaxTokens: number, contextWindow: number): number {
  const raw =
    Number.isFinite(requestedMaxTokens) && requestedMaxTokens > 0
      ? Math.floor(requestedMaxTokens)
      : 2048;
  const proportionalCap = Math.max(512, Math.floor(contextWindow * 0.25));
  const hardCap = Math.min(SAFE_MAX_OUTPUT_TOKENS, proportionalCap);
  return Math.max(256, Math.min(raw, hardCap));
}

export const IMAGE_TOKEN_ESTIMATE = 1024;

export function estimateWireContentTokens(content: WireMessageContent): number {
  if (typeof content === 'string') {
    return estimateTokens(content);
  }
  if (!Array.isArray(content)) return 0;
  let total = 0;
  for (const part of content) {
    if (part.type === 'text') {
      total += estimateTokens(part.text);
    } else if (part.type === 'image_url') {
      total += IMAGE_TOKEN_ESTIMATE;
    }
  }
  return total;
}

export interface TrimmableWireMessage {
  role: 'system' | 'user' | 'assistant';
  content: WireMessageContent;
}

/**
 * Estimates total tokens (`systemPrompt + history + maxTokens`) using `Math.ceil(chars / 3.5)`.
 * When total exceeds 85% of the endpoint's context window, drops the oldest middle messages
 * while ALWAYS preserving the `system` message and the latest user message.
 */
export function trimMessagesToContextBudget(params: {
  systemPrompt: string;
  conversationMessages: Array<{ role: 'user' | 'assistant'; content: WireMessageContent }>;
  contextWindow: number;
  maxTokens: number;
  budgetRatio?: number;
}): {
  messages: TrimmableWireMessage[];
  safeMaxTokens: number;
  droppedCount: number;
  estimatedTotalTokens: number;
} {
  const safeMaxTokens = capOutputMaxTokens(params.maxTokens, params.contextWindow);
  const budget = Math.floor(params.contextWindow * (params.budgetRatio ?? DEFAULT_CONTEXT_BUDGET_RATIO));
  const systemMsg: TrimmableWireMessage = { role: 'system', content: params.systemPrompt };
  const systemTokens = estimateTokens(params.systemPrompt) + 8;

  const working = params.conversationMessages.map((m) => ({
    role: m.role,
    content: m.content,
    tokens: estimateWireContentTokens(m.content) + 8,
  }));

  let historyTokens = working.reduce((sum, m) => sum + m.tokens, 0);
  let droppedCount = 0;

  while (working.length > 1 && systemTokens + historyTokens + safeMaxTokens > budget) {
    const removed = working.shift();
    if (removed) {
      historyTokens -= removed.tokens;
      droppedCount += 1;
    }
    // Keep clean user/assistant turn alternation by dropping an orphaned leading assistant turn
    if (working.length > 1 && working[0].role === 'assistant') {
      const orphan = working.shift();
      if (orphan) {
        historyTokens -= orphan.tokens;
        droppedCount += 1;
      }
    }
  }

  return {
    messages: [
      systemMsg,
      ...working.map(({ role, content }) => ({ role, content })),
    ],
    safeMaxTokens,
    droppedCount,
    estimatedTotalTokens: systemTokens + historyTokens + safeMaxTokens,
  };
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
    const queryHints = [
      params.draftText || '',
      ...params.messages.slice(-3).map((m) => m.content || ''),
    ]
      .join(' ')
      .trim();
    const selected = selectMemoriesForPrompt(params.memories, queryHints);
    if (selected.length > 0) {
      total += estimateTokens(selected.map((m) => `- [${m.category}] ${m.content}`).join('\n')) + 24;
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
        if (att.isImage || att.type.startsWith('image/')) {
          total += IMAGE_TOKEN_ESTIMATE;
        } else {
          total += estimateTokens(att.content) + 12;
        }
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
