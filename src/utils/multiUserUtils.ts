import type {
  FeedbackCategory,
  MarketplaceCategory,
  MarketplacePersona,
  UsageStats,
} from '../types';

export const MARKETPLACE_LIMITS = {
  MAX_PER_USER: 5,
  MAX_NAME_CHARS: 40,
  MAX_DESCRIPTION_CHARS: 100,
  MAX_PROMPT_CHARS: 1500,
  PAGE_SIZE: 20,
} as const;

export const FEEDBACK_MAX_CHARS = 1000;

export const FEEDBACK_CATEGORIES: FeedbackCategory[] = [
  'Bug Report',
  'Feature Request',
  'General',
];

export const MARKETPLACE_CATEGORIES: MarketplaceCategory[] = [
  'All',
  'Coding',
  'Content',
  'Data',
  'Business',
  'General',
];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function extractShareIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/share\/([^/?#]+)\/?$/i);
  if (!match) return null;
  const candidate = decodeURIComponent(match[1]).trim();
  return isValidUuid(candidate) ? candidate : null;
}

export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function validateMarketplacePersonaInput(input: {
  name: string;
  shortDescription: string;
  category: string;
  systemPrompt: string;
  currentUserPublishedCount: number;
}): { ok: true } | { ok: false; error: string } {
  if (input.currentUserPublishedCount >= MARKETPLACE_LIMITS.MAX_PER_USER) {
    return {
      ok: false,
      error: `You have reached the free-tier limit of ${MARKETPLACE_LIMITS.MAX_PER_USER} published personas. Delete one first to publish another.`,
    };
  }
  const name = input.name.trim();
  const desc = input.shortDescription.trim();
  const prompt = input.systemPrompt.trim();

  if (!name) return { ok: false, error: 'Persona name is required.' };
  if (name.length > MARKETPLACE_LIMITS.MAX_NAME_CHARS) {
    return {
      ok: false,
      error: `Name must be ${MARKETPLACE_LIMITS.MAX_NAME_CHARS} characters or fewer.`,
    };
  }
  if (!desc) return { ok: false, error: 'Short description is required.' };
  if (desc.length > MARKETPLACE_LIMITS.MAX_DESCRIPTION_CHARS) {
    return {
      ok: false,
      error: `Short description must be ${MARKETPLACE_LIMITS.MAX_DESCRIPTION_CHARS} characters or fewer.`,
    };
  }
  if (!prompt) return { ok: false, error: 'System prompt is required.' };
  if (prompt.length > MARKETPLACE_LIMITS.MAX_PROMPT_CHARS) {
    return {
      ok: false,
      error: `System prompt must be ${MARKETPLACE_LIMITS.MAX_PROMPT_CHARS} characters or fewer.`,
    };
  }
  const allowedCategories = MARKETPLACE_CATEGORIES.filter((c) => c !== 'All');
  if (!allowedCategories.includes(input.category as Exclude<MarketplaceCategory, 'All'>)) {
    return { ok: false, error: 'Select a valid category.' };
  }
  return { ok: true };
}

export function validateFeedbackInput(input: {
  category: string;
  message: string;
}): { ok: true } | { ok: false; error: string } {
  if (!FEEDBACK_CATEGORIES.includes(input.category as FeedbackCategory)) {
    return { ok: false, error: 'Select a valid feedback category.' };
  }
  const msg = input.message.trim();
  if (!msg) return { ok: false, error: 'Please write a message before submitting.' };
  if (msg.length > FEEDBACK_MAX_CHARS) {
    return {
      ok: false,
      error: `Feedback message must be ${FEEDBACK_MAX_CHARS} characters or fewer.`,
    };
  }
  return { ok: true };
}

export const EMPTY_USAGE_STATS: UsageStats = {
  totalMessages: 0,
  totalTokens: 0,
  speedSamplesCount: 0,
  speedTpsSum: 0,
  modelCounts: {},
  personaCounts: {},
  updatedAt: 0,
};

export function recordUsageSample(
  prev: UsageStats,
  sample: {
    tokensAdded: number;
    tokensPerSecond?: number;
    modelId?: string;
    personaName?: string;
    messagesAdded?: number;
  }
): UsageStats {
  const messagesAdded = Math.max(0, Math.round(sample.messagesAdded ?? 1));
  const tokensAdded = Math.max(0, Math.round(sample.tokensAdded));
  const validTps =
    typeof sample.tokensPerSecond === 'number' &&
    Number.isFinite(sample.tokensPerSecond) &&
    sample.tokensPerSecond > 0 &&
    sample.tokensPerSecond < 5000
      ? sample.tokensPerSecond
      : null;

  const modelKey = (sample.modelId || '').trim();
  const personaKey = (sample.personaName || '').trim();

  const nextModelCounts = { ...prev.modelCounts };
  if (modelKey) {
    nextModelCounts[modelKey] = (nextModelCounts[modelKey] || 0) + 1;
  }

  const nextPersonaCounts = { ...prev.personaCounts };
  if (personaKey) {
    nextPersonaCounts[personaKey] = (nextPersonaCounts[personaKey] || 0) + 1;
  }

  return {
    totalMessages: prev.totalMessages + messagesAdded,
    totalTokens: prev.totalTokens + tokensAdded,
    speedSamplesCount: prev.speedSamplesCount + (validTps !== null ? 1 : 0),
    speedTpsSum: prev.speedTpsSum + (validTps ?? 0),
    modelCounts: nextModelCounts,
    personaCounts: nextPersonaCounts,
    updatedAt: Date.now(),
  };
}

export function computeUsageSummary(stats: UsageStats): {
  avgTokensPerSecond: number;
  topModel: string;
  topPersona: string;
} {
  const avgTokensPerSecond =
    stats.speedSamplesCount > 0
      ? Math.round((stats.speedTpsSum / stats.speedSamplesCount) * 10) / 10
      : 0;

  const pickTop = (counts: Record<string, number>): string => {
    let bestKey = '—';
    let bestVal = 0;
    for (const [k, v] of Object.entries(counts)) {
      if (v > bestVal) {
        bestVal = v;
        bestKey = k;
      }
    }
    return bestKey;
  };

  return {
    avgTokensPerSecond,
    topModel: pickTop(stats.modelCounts),
    topPersona: pickTop(stats.personaCounts),
  };
}

export function getUserInitials(email: string): string {
  const local = email.split('@')[0] || 'U';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

export const STARTER_MARKETPLACE_PERSONAS: MarketplacePersona[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    userId: null,
    name: 'Code Reviewer',
    shortDescription: 'Spots bugs, security edge cases, and clean refactors fast.',
    category: 'Coding',
    systemPrompt:
      'You are a pragmatic senior staff engineer reviewing code. Prioritize correctness bugs, security issues, race conditions, and maintainability. Present concrete diffs and concise explanations without fluff.',
    authorName: 'Lumina Team',
    importsCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    userId: null,
    name: 'Reel Scriptwriter',
    shortDescription: 'Writes punchy 30-60s Reels/Shorts hooks, beats, and CTAs.',
    category: 'Content',
    systemPrompt:
      'You are a short-form video strategist. Write high-retention scripts with a 2-second scroll-stopping hook, tight visual/spoken beats, natural pacing, and a clear ending CTA. Keep every line spoken-word friendly.',
    authorName: 'Lumina Team',
    importsCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    userId: null,
    name: 'SQL Architect',
    shortDescription: 'Designs clean PostgreSQL schemas, indexes, and RLS rules.',
    category: 'Data',
    systemPrompt:
      'You are a PostgreSQL & Supabase database architect. Produce idempotent, well-indexed SQL schemas, parameterized queries, and strict Row Level Security policies optimized for low storage and predictable performance.',
    authorName: 'Lumina Team',
    importsCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    userId: null,
    name: 'Startup Strategist',
    shortDescription: 'Sharpens positioning, MVP scope, pricing, and GTM plans.',
    category: 'Business',
    systemPrompt:
      'You are a candid early-stage startup advisor. Focus on concrete customer pain, lean MVP scope, distribution channels, and unit economics. Challenge vague assumptions and give actionable next steps.',
    authorName: 'Lumina Team',
    importsCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];
