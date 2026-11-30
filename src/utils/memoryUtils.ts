import type { MemoryItem } from '../types';
import { estimateTokens } from './tokenUtils';

export type MemoryCategory = 'preference' | 'profile' | 'stack' | 'project' | 'rule';

export const MEMORY_CATEGORIES: MemoryCategory[] = [
  'preference',
  'profile',
  'stack',
  'project',
  'rule',
];

// Tuned specifically for ~27B parameter models (e.g. Qwen 3.8 27B) so persistent context
// stays sharp, non-contradictory, and compact without diluting instruction adherence.
export const MEMORY_PROMPT_LIMITS = {
  MAX_ITEMS_PER_PROMPT: 14,
  MAX_TOKENS_PER_PROMPT: 420,
  AUTO_CONSOLIDATE_ITEM_THRESHOLD: 14,
  AUTO_CONSOLIDATE_TOKEN_THRESHOLD: 380,
  MAX_CHARS_PER_MEMORY: 120,
} as const;

export interface LearnedMemoryOp {
  action: 'add' | 'update';
  category: MemoryCategory;
  content: string;
  replaces?: string | null;
}

const SENSITIVE_PATTERN =
  /\b(sk-[a-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|rzp_(?:live|test)_[0-9A-Za-z]+|ghp_[0-9A-Za-z]{20,}|Bearer\s+[A-Za-z0-9._-]{16,}|api[_ -]?key\s*(?:is|=|:)\s*\S{8,}|password\s*(?:is|=|:)\s*\S{4,}|secret\s*(?:is|=|:)\s*\S{6,})\b/i;

const EPHEMERAL_CHATTER_PATTERN =
  /^(?:user\s+)?(?:said\s+(?:hi|hello|thanks|thank you|ok|bye)|greeted|asked\s+(?:a\s+)?question\s+about\s+this|wants\s+help\s+right\s+now|is\s+testing\s+chat)\b/i;

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'but',
  'in',
  'on',
  'at',
  'to',
  'for',
  'of',
  'with',
  'by',
  'from',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'have',
  'has',
  'had',
  'do',
  'does',
  'did',
  'will',
  'would',
  'should',
  'can',
  'could',
  'this',
  'that',
  'these',
  'those',
  'it',
  'its',
  'user',
  'they',
  'their',
  'them',
  'you',
  'your',
  'i',
  'my',
  'me',
  'we',
  'our',
  'about',
  'into',
  'using',
  'use',
  'uses',
]);

export function normalizeMemoryCategory(raw?: string): MemoryCategory {
  const c = (raw || '').trim().toLowerCase();
  if (c === 'preference' || c === 'preferences' || c === 'pref' || c === 'style' || c === 'tone') {
    return 'preference';
  }
  if (c === 'profile' || c === 'identity' || c === 'bio' || c === 'hardware' || c === 'personal') {
    return 'profile';
  }
  if (
    c === 'stack' ||
    c === 'tech' ||
    c === 'tech stack' ||
    c === 'tech_stack' ||
    c === 'tools' ||
    c === 'environment'
  ) {
    return 'stack';
  }
  if (c === 'project' || c === 'projects' || c === 'work' || c === 'goal' || c === 'app') {
    return 'project';
  }
  if (
    c === 'rule' ||
    c === 'rules' ||
    c === 'correction' ||
    c === 'workflow' ||
    c === 'lesson' ||
    c === 'constraint' ||
    c === 'instruction' ||
    c === 'knowledge' ||
    c === 'fact'
  ) {
    return 'rule';
  }
  return 'preference';
}

export function cleanMemoryFact(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw
    .replace(/\r?\n+/g, ' ')
    .replace(/^[-*•\d.)\s]+/, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^(?:remember(?:\s+that)?|note(?:\s+that)?|fact|memory)\s*:\s*/i, '')
    .trim();

  // Tighten verbose openings into telegraphic style for 27B token efficiency
  text = text
    .replace(/^(?:the\s+)?user\s+(?:explicitly\s+|strongly\s+)?prefers?\s+(?:to\s+)?/i, 'Prefers ')
    .replace(/^(?:the\s+)?user\s+(?:primarily\s+|currently\s+)?uses?\s+/i, 'Uses ')
    .replace(/^(?:the\s+)?user\s+is\s+(?:currently\s+)?(?:working\s+on|building|developing)\s+/i, 'Building ')
    .replace(/^(?:the\s+)?user\s+is\s+(?:a|an)\s+/i, '')
    .replace(/^(?:the\s+)?user\s+is\s+/i, '')
    .replace(/^(?:the\s+)?user\s+wants?\s+(?:the\s+assistant\s+to\s+)?/i, 'Wants ')
    .replace(/^(?:the\s+)?user\s+has\s+/i, 'Has ')
    .replace(/^(?:the\s+)?user(?:'s|s)\s+name\s+is\s+/i, 'Name: ')
    .replace(/\s+/g, ' ')
    .replace(/[.;,\s]+$/, '')
    .trim();

  if (!text) return '';

  // Capitalize first letter cleanly
  text = text.charAt(0).toUpperCase() + text.slice(1);

  if (text.length > MEMORY_PROMPT_LIMITS.MAX_CHARS_PER_MEMORY) {
    const sliced = text.slice(0, MEMORY_PROMPT_LIMITS.MAX_CHARS_PER_MEMORY - 1);
    const lastSpace = sliced.lastIndexOf(' ');
    text = (lastSpace > 60 ? sliced.slice(0, lastSpace) : sliced).trim() + '…';
  }

  return text;
}

export function isValidEnduringMemory(raw: string): boolean {
  const cleaned = cleanMemoryFact(raw);
  if (cleaned.length < 6) return false;
  if (SENSITIVE_PATTERN.test(raw) || SENSITIVE_PATTERN.test(cleaned)) return false;
  if (EPHEMERAL_CHATTER_PATTERN.test(cleaned)) return false;
  return true;
}

export function tokenizeMemoryText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+.#/_-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function computeMemorySimilarity(a: string, b: string): number {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (!cleanA || !cleanB) return 0;
  if (cleanA === cleanB) return 1;
  if (
    Math.min(cleanA.length, cleanB.length) >= 12 &&
    (cleanA.includes(cleanB) || cleanB.includes(cleanA))
  ) {
    return 0.85;
  }

  const tokensA = new Set(tokenizeMemoryText(cleanA));
  const tokensB = new Set(tokenizeMemoryText(cleanB));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function findBestReplacementTarget(
  existing: MemoryItem[],
  op: LearnedMemoryOp
): MemoryItem | null {
  if (op.replaces && op.replaces.trim().length >= 4) {
    const targetLower = cleanMemoryFact(op.replaces).toLowerCase();
    const rawTargetLower = op.replaces.trim().toLowerCase();

    // Direct or near match on `replaces`
    let bestExplicit: { item: MemoryItem; score: number } | null = null;
    for (const item of existing) {
      const itemLower = item.content.trim().toLowerCase();
      if (itemLower === targetLower || itemLower === rawTargetLower) {
        return item;
      }
      const sim = Math.max(
        computeMemorySimilarity(item.content, op.replaces),
        computeMemorySimilarity(item.content, op.content)
      );
      if (sim >= 0.48 && (!bestExplicit || sim > bestExplicit.score)) {
        bestExplicit = { item, score: sim };
      }
    }
    if (bestExplicit) return bestExplicit.item;
  }

  // Fallback near-duplicate / refinement detection against existing memories
  let bestDup: { item: MemoryItem; score: number } | null = null;
  for (const item of existing) {
    const sim = computeMemorySimilarity(item.content, op.content);
    if (sim >= 0.65 && (!bestDup || sim > bestDup.score)) {
      bestDup = { item, score: sim };
    }
  }
  return bestDup?.item ?? null;
}

export function applyMemoryLearningOperations(params: {
  existing: MemoryItem[];
  operations: LearnedMemoryOp[];
  createIdFn: (prefix: string) => string;
  now?: number;
}): {
  nextMemories: MemoryItem[];
  upserted: MemoryItem[];
  addedCount: number;
  updatedCount: number;
} {
  const now = params.now ?? Date.now();
  const working = [...params.existing];
  const upsertedMap = new Map<string, MemoryItem>();
  let addedCount = 0;
  let updatedCount = 0;

  for (let i = 0; i < params.operations.length; i += 1) {
    const rawOp = params.operations[i];
    if (!isValidEnduringMemory(rawOp.content)) continue;

    const cleanedContent = cleanMemoryFact(rawOp.content);
    const category = normalizeMemoryCategory(rawOp.category);
    const normalizedOp: LearnedMemoryOp = {
      ...rawOp,
      category,
      content: cleanedContent,
    };

    const existingTarget = findBestReplacementTarget(working, normalizedOp);
    if (existingTarget) {
      const isExactSame =
        existingTarget.content.trim().toLowerCase() === cleanedContent.toLowerCase() &&
        normalizeMemoryCategory(existingTarget.category) === category;
      if (isExactSame) continue;

      const updated: MemoryItem = {
        ...existingTarget,
        content: cleanedContent,
        category,
        enabled: true,
        updatedAt: now + i,
      };
      const idx = working.findIndex((m) => m.id === existingTarget.id);
      if (idx !== -1) {
        working[idx] = updated;
        upsertedMap.set(updated.id, updated);
        updatedCount += 1;
      }
    } else {
      const created: MemoryItem = {
        id: params.createIdFn('mem'),
        content: cleanedContent,
        category,
        enabled: true,
        createdAt: now + i,
        updatedAt: now + i,
      };
      working.unshift(created);
      upsertedMap.set(created.id, created);
      addedCount += 1;
    }
  }

  return {
    nextMemories: working,
    upserted: Array.from(upsertedMap.values()),
    addedCount,
    updatedCount,
  };
}

export function estimateActiveMemoryTokens(memories: MemoryItem[]): number {
  const active = memories.filter((m) => m.enabled && m.content.trim());
  if (active.length === 0) return 0;
  return estimateTokens(active.map((m) => `- [${m.category}] ${m.content.trim()}`).join('\n')) + 16;
}

export function shouldAutoConsolidateMemories(memories: MemoryItem[]): boolean {
  const active = memories.filter((m) => m.enabled && m.content.trim());
  if (active.length >= MEMORY_PROMPT_LIMITS.AUTO_CONSOLIDATE_ITEM_THRESHOLD) return true;
  if (estimateActiveMemoryTokens(active) >= MEMORY_PROMPT_LIMITS.AUTO_CONSOLIDATE_TOKEN_THRESHOLD) {
    return true;
  }
  return false;
}

/**
 * Selects only the necessary, non-redundant memories that fit comfortably within
 * a 27B model's context budget:
 * - Always prioritizes core behavioral rules/preferences/profile identity.
 * - Boosts stack & project facts relevant to the active prompt/topic.
 * - Drops excess low-relevance items from prompt injection while keeping them stored.
 */
export function selectMemoriesForPrompt(
  memories: MemoryItem[],
  queryText = '',
  options?: {
    maxItems?: number;
    maxTokens?: number;
  }
): MemoryItem[] {
  const maxItems = options?.maxItems ?? MEMORY_PROMPT_LIMITS.MAX_ITEMS_PER_PROMPT;
  const maxTokens = options?.maxTokens ?? MEMORY_PROMPT_LIMITS.MAX_TOKENS_PER_PROMPT;

  const active = memories.filter((m) => m.enabled && m.content.trim());
  if (active.length === 0) return [];

  // Deduplicate on-the-fly by lowercased normalized content (keep newest)
  const seen = new Set<string>();
  const deduped: MemoryItem[] = [];
  const byNewest = [...active].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  for (const m of byNewest) {
    const key = cleanMemoryFact(m.content).toLowerCase() || m.content.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(m);
    }
  }

  const queryTokens = new Set(tokenizeMemoryText(queryText));

  const scored = deduped.map((m) => {
    const cat = normalizeMemoryCategory(m.category);
    let score = 0;

    // Core personality/rules/profile instructions stay highest priority for consistent 27B behavior
    if (cat === 'rule') score += 55;
    else if (cat === 'preference') score += 50;
    else if (cat === 'profile') score += 40;
    else if (cat === 'stack') score += 26;
    else if (cat === 'project') score += 24;

    if (queryTokens.size > 0) {
      const memTokens = tokenizeMemoryText(m.content);
      let overlap = 0;
      for (const tok of memTokens) {
        if (queryTokens.has(tok)) overlap += 1;
      }
      score += overlap * 30;
    }

    // Gentle recency tie-breaker (0..10)
    const ageDays = Math.max(0, (Date.now() - (m.updatedAt || m.createdAt || Date.now())) / 86400000);
    score += Math.max(0, 10 - ageDays * 0.25);

    return { item: m, score };
  });

  scored.sort((a, b) => b.score - a.score);

  const selected: MemoryItem[] = [];
  let tokenCount = 16; // header overhead

  for (const { item } of scored) {
    if (selected.length >= maxItems) break;
    const itemTokens = estimateTokens(`- [${normalizeMemoryCategory(item.category)}] ${item.content.trim()}`) + 2;
    if (selected.length > 0 && tokenCount + itemTokens > maxTokens) {
      continue;
    }
    selected.push(item);
    tokenCount += itemTokens;
  }

  // Group nicely by category order for clean 27B comprehension
  const catOrder: Record<MemoryCategory, number> = {
    profile: 0,
    preference: 1,
    rule: 2,
    stack: 3,
    project: 4,
  };
  return selected.sort(
    (a, b) =>
      catOrder[normalizeMemoryCategory(a.category)] -
      catOrder[normalizeMemoryCategory(b.category)]
  );
}

export function reconcileConsolidatedMemories(params: {
  existing: MemoryItem[];
  refinedItems: Array<{ category: MemoryCategory; content: string }>;
  createIdFn: (prefix: string) => string;
  now?: number;
}): {
  nextMemories: MemoryItem[];
  upserted: MemoryItem[];
  deletedIds: string[];
  beforeEnabledCount: number;
  afterEnabledCount: number;
} {
  const now = params.now ?? Date.now();
  const existingEnabled = params.existing.filter((m) => m.enabled);
  const existingDisabled = params.existing.filter((m) => !m.enabled);

  const usedExistingIds = new Set<string>();
  const refinedMemories: MemoryItem[] = [];
  const upserted: MemoryItem[] = [];

  for (let i = 0; i < params.refinedItems.length; i += 1) {
    const entry = params.refinedItems[i];
    const cleaned = cleanMemoryFact(entry.content);
    if (!isValidEnduringMemory(cleaned)) continue;
    const category = normalizeMemoryCategory(entry.category);

    // Reuse matching/closest existing ID if available to keep history tidy
    let matched: MemoryItem | null = null;
    let bestScore = 0;
    for (const candidate of existingEnabled) {
      if (usedExistingIds.has(candidate.id)) continue;
      if (candidate.content.trim().toLowerCase() === cleaned.toLowerCase()) {
        matched = candidate;
        bestScore = 1;
        break;
      }
      const sim = computeMemorySimilarity(candidate.content, cleaned);
      if (sim >= 0.55 && sim > bestScore) {
        matched = candidate;
        bestScore = sim;
      }
    }

    if (matched) {
      usedExistingIds.add(matched.id);
      const changed =
        matched.content !== cleaned || normalizeMemoryCategory(matched.category) !== category;
      const item: MemoryItem = changed
        ? { ...matched, content: cleaned, category, updatedAt: now + i }
        : matched;
      refinedMemories.push(item);
      if (changed) upserted.push(item);
    } else {
      const created: MemoryItem = {
        id: params.createIdFn('mem'),
        content: cleaned,
        category,
        enabled: true,
        createdAt: now + i,
        updatedAt: now + i,
      };
      refinedMemories.push(created);
      upserted.push(created);
    }
  }

  const deletedIds = existingEnabled
    .filter((m) => !usedExistingIds.has(m.id))
    .map((m) => m.id);

  return {
    nextMemories: [...refinedMemories, ...existingDisabled],
    upserted,
    deletedIds,
    beforeEnabledCount: existingEnabled.length,
    afterEnabledCount: refinedMemories.length,
  };
}

