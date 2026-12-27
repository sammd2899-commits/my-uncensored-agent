import type { ToolCallRecord } from '../types';

export type ConcreteSearchSource =
  | 'github'
  | 'huggingface'
  | 'wikipedia'
  | 'reddit'
  | 'web';

export type SearchSourceType = 'auto' | 'all' | ConcreteSearchSource;

export interface SearchSource {
  title: string;
  url: string;
  snippet: string;
  source: ConcreteSearchSource;
  meta?: string;
}

export interface LiveSearchResponse {
  ok: boolean;
  query: string;
  sources: SearchSource[];
  sourcesQueried?: ConcreteSearchSource[];
  cached?: boolean;
  warnings?: string[];
  error?: string;
}

export interface BrowsePageResponse {
  ok: boolean;
  url: string;
  title?: string;
  content: string;
  truncated?: boolean;
  cached?: boolean;
  via?: 'direct' | 'jina';
  error?: string;
}

export const ALL_CONCRETE_SOURCES: readonly ConcreteSearchSource[] = [
  'github',
  'huggingface',
  'wikipedia',
  'reddit',
  'web',
];

export const ALLOWED_SOURCE_PARAMS: readonly SearchSourceType[] = [
  'auto',
  'all',
  ...ALL_CONCRETE_SOURCES,
];

/**
 * Strict URL sanitizer for clickable links rendered in React JSX.
 * Returns normalized URL only for http:// or https:// schemes (blocks javascript:, data:, etc.).
 */
export function sanitizeExternalHref(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to a private, loopback, link-local,
 * multicast, or reserved internal network range (SSRF protection).
 */
export function isPrivateIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses (e.g., ::ffff:127.0.0.1)
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (mapped.includes('.')) {
      return isPrivateIpAddress(mapped);
    }
    // Hex form like ::ffff:7f00:1
    const parts = mapped.split(':');
    if (parts.length === 2) {
      const hi = parseInt(parts[0], 16);
      const lo = parseInt(parts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateIpAddress(ipv4);
      }
    }
    return true;
  }

  // Standard IPv4 dotted quad
  const ipv4Match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((o) => Number(o));
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // Link-local / cloud metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0 && octets[2] === 2) return true; // TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  // IPv6 checks
  if (ip.includes(':')) {
    if (ip === '::' || ip === '::1') return true;
    const firstSegment = ip.split(':')[0] || '0';
    const firstWord = parseInt(firstSegment, 16);
    if (!Number.isFinite(firstWord)) return true;
    if ((firstWord & 0xfe00) === 0xfc00) return true; // Unique local fc00::/7
    if ((firstWord & 0xffc0) === 0xfe80) return true; // Link-local fe80::/10
    if ((firstWord & 0xff00) === 0xff00) return true; // Multicast ff00::/8
    return false;
  }

  return true;
}

/**
 * Validates that a URL is a public http:// or https:// address with no credentials,
 * loopback hostnames, local domains, or private IP literals.
 */
export function isSafePublicHttpUrl(
  rawUrl: string
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'URL is required.' };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: 'URL is too long.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs containing credentials are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host) {
    return { ok: false, error: 'URL hostname is missing.' };
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return { ok: false, error: 'Private or local hostnames cannot be fetched.' };
  }

  // Block numeric/hex single-integer IPv4 representations (e.g., http://2130706433 or http://0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return { ok: false, error: 'Numeric IP literals are not allowed.' };
  }

  // Check explicit IPv4 or IPv6 literals
  if (host.includes(':') || host.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    if (isPrivateIpAddress(host)) {
      return { ok: false, error: 'Private or loopback IP addresses cannot be fetched.' };
    }
  }

  return { ok: true, url: parsed.toString() };
}

/**
 * Smart source router for natural-language queries so Composer Live Search queries
 * the most relevant public sources without wasting context tokens.
 */
export function detectSearchSources(query: string): ConcreteSearchSource[] {
  const q = (query || '').toLowerCase();
  const picked = new Set<ConcreteSearchSource>();

  const wantsGithub =
    /\b(github|repo|repository|open[- ]source|source code|library|framework|package|npm|pip|crate|issue|pull request|pr\b|readme|llama\.cpp|vllm|star[s]?|fork|typescript|python|rust|golang|react|vite|next\.?js|fastapi|pytorch|transformers)\b/.test(
      q
    );
  const wantsHuggingFace =
    /\b(hugging\s*face|huggingface|hf\.co|gguf|quantiz|safetensors|model weight|dataset|lora|fine[- ]?tun|qwen|llama|mistral|deepseek|gemma|phi[- ]?\d|diffusers|embedding model|space[s]?)\b/.test(
      q
    );
  const wantsReddit =
    /\b(reddit|discussion|community|opinion|worth it|review[s]?|best .* reddit|experience with|people think|vs\b|versus|recommend|pros and cons)\b/.test(
      q
    );
  const wantsWiki =
    /\b(wikipedia|wiki\b|history of|who is|who was|biography|definition of|what is|when was|founded|theory|algorithm|theorem|country|city|capital)\b/.test(
      q
    );

  if (wantsGithub) picked.add('github');
  if (wantsHuggingFace) picked.add('huggingface');
  if (wantsReddit) picked.add('reddit');
  if (wantsWiki) picked.add('wikipedia');

  // Always include general web for balanced coverage unless user explicitly asked only one narrow source
  const explicitSingle =
    (q.includes('on github') || q.includes('github repo')) &&
    !wantsHuggingFace &&
    !wantsReddit &&
    !wantsWiki;

  if (!explicitSingle) {
    picked.add('web');
  }

  // Default fallback when no specific platform keywords matched: web + github + wikipedia
  if (picked.size <= 1 && !explicitSingle) {
    picked.add('github');
    picked.add('wikipedia');
    picked.add('web');
  }

  // Cap at 3–4 sources per auto query for fast latency and clean context budget
  return Array.from(picked).slice(0, 4);
}

/**
 * Normalizes HTML into compact readable text capped at `maxChars` (~1,500 tokens default).
 */
export function stripHtmlToReadableText(html: string, maxChars = 5500): string {
  if (!html) return '';

  let text = html
    // Remove noisy non-content blocks first
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, ' ')
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, ' ')
    // Preserve readable structure on block elements
    .replace(/<(h[1-6]|p|div|li|tr|br|section|article|blockquote|pre)\b[^>]*>/gi, '\n')
    .replace(/<\/(h[1-6]|p|div|li|tr|section|article|blockquote|pre)>/gi, '\n')
    // Strip remaining tags
    .replace(/<[^>]+>/g, ' ');

  // Decode common HTML entities
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code >= 32 && code <= 1114111
        ? String.fromCodePoint(code)
        : ' ';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code >= 32 && code <= 1114111
        ? String.fromCodePoint(code)
        : ' ';
    });

  const normalized = text
    .split('\n')
    .map((line) => line.replace(/[ \t\r\f]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');

  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars).trimEnd()}\n\n[...truncated]`;
}

export function extractHtmlTitle(html: string): string | undefined {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return undefined;
  const cleaned = stripHtmlToReadableText(match[1], 180).replace(/\s+/g, ' ').trim();
  return cleaned || undefined;
}

/**
 * Deduplicates SearchSource entries by canonical URL while validating http/https schemes.
 */
export function mergeUniqueSources(
  ...lists: Array<SearchSource[] | undefined>
): SearchSource[] {
  const seen = new Set<string>();
  const result: SearchSource[] = [];

  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const safeUrl = sanitizeExternalHref(item?.url);
      if (!safeUrl) continue;
      const key = safeUrl.replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        title: (item.title || safeUrl).trim().slice(0, 180),
        url: safeUrl,
        snippet: (item.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 360),
        source: ALL_CONCRETE_SOURCES.includes(item.source) ? item.source : 'web',
        meta: item.meta ? item.meta.trim().slice(0, 80) : undefined,
      });
    }
  }

  return result;
}

const SOURCE_LABEL_MAP: Record<ConcreteSearchSource, string> = {
  github: 'GitHub',
  huggingface: 'Hugging Face',
  wikipedia: 'Wikipedia',
  reddit: 'Reddit',
  web: 'Web',
};

const MAX_GROUNDED_RESULTS = 4;
const MAX_SNIPPET_CHARS = 300;
const MAX_WEB_CONTEXT_CHARS = 2500;

export const LIVE_WEB_RESULTS_PREFIX =
  'LIVE WEB RESULTS (verified): Use these for current facts. Only cite the exact URLs listed below—never invent, guess, or alter a URL. If the results do not answer the question, state that clearly instead of guessing.';

/**
 * Builds a compact, strictly grounded context block for injecting live search results
 * into the LLM prompt so every model cites only real verified URLs.
 * Capped at top 4 results, ~300-char snippets, and 2,500 characters total.
 */
export function formatSearchContextForPrompt(
  sources: SearchSource[],
  _query: string,
  extraPages?: Array<{ url: string; title?: string; content: string }>
): string {
  const cleanSources = mergeUniqueSources(sources).slice(0, MAX_GROUNDED_RESULTS);
  const safePages = (extraPages || [])
    .slice(0, 2)
    .map((page) => {
      const safe = sanitizeExternalHref(page.url);
      return safe ? { url: safe, title: page.title, content: (page.content || '').trim() } : null;
    })
    .filter((p): p is { url: string; title: string | undefined; content: string } => Boolean(p && p.content));

  if (cleanSources.length === 0 && safePages.length === 0) {
    return '';
  }

  const parts: string[] = [LIVE_WEB_RESULTS_PREFIX];

  cleanSources.forEach((s, idx) => {
    const label = SOURCE_LABEL_MAP[s.source] || 'Web';
    const metaPart = s.meta ? ` [${s.meta}]` : '';
    const rawSnippet = (s.snippet || '').replace(/\s+/g, ' ').trim();
    const snippet =
      rawSnippet.length > MAX_SNIPPET_CHARS
        ? `${rawSnippet.slice(0, MAX_SNIPPET_CHARS - 1).trimEnd()}…`
        : rawSnippet;
    const entryLines = [
      `${idx + 1}. [${label}] ${s.title}${metaPart}`,
      `   URL: ${s.url}`,
    ];
    if (snippet) {
      entryLines.push(`   Snippet: ${snippet}`);
    }
    const candidate = `${parts.join('\n')}\n${entryLines.join('\n')}`;
    if (candidate.length <= MAX_WEB_CONTEXT_CHARS || idx === 0) {
      parts.push(entryLines.join('\n'));
    }
  });

  if (safePages.length > 0) {
    const header = '\nFETCHED PAGE EXCERPTS:';
    let current = parts.join('\n');
    const remainingForPages = MAX_WEB_CONTEXT_CHARS - current.length - header.length - 40;
    if (remainingForPages > 120) {
      parts.push(header);
      current = parts.join('\n');
      for (const page of safePages) {
        const pageHeader = `--- ${page.title || page.url} (${page.url}) ---\n`;
        const available = MAX_WEB_CONTEXT_CHARS - current.length - pageHeader.length - 1;
        if (available < 80) break;
        const body =
          page.content.length > available
            ? `${page.content.slice(0, Math.max(0, available - 3)).trimEnd()}...`
            : page.content;
        const block = `${pageHeader}${body}`;
        parts.push(block);
        current = parts.join('\n');
      }
    }
  }

  const output = parts.join('\n');
  if (output.length <= MAX_WEB_CONTEXT_CHARS) {
    return output;
  }
  return `${output.slice(0, MAX_WEB_CONTEXT_CHARS - 3).trimEnd()}...`;
}

export interface ParsedTextToolTag {
  type: 'search' | 'browse';
  source?: SearchSourceType;
  target: string;
}

/**
 * Fallback parser for non-tool-calling models that emit simple XML-like tags:
 *   <search source="github">llama.cpp</search>
 *   <search>best local qwen models</search>
 *   <open_url>https://github.com/ggerganov/llama.cpp</open_url>
 */
export function parseTextToolTags(text: string): ParsedTextToolTag[] {
  if (!text) return [];
  const tags: ParsedTextToolTag[] = [];
  const seen = new Set<string>();

  const searchRegex =
    /<search(?:\s+source\s*=\s*["']?([a-z_-]+)["']?)?\s*>([\s\S]*?)<\/search>/gi;
  let match: RegExpExecArray | null;
  while ((match = searchRegex.exec(text)) !== null) {
    const rawSource = (match[1] || 'auto').toLowerCase() as SearchSourceType;
    const source: SearchSourceType = ALLOWED_SOURCE_PARAMS.includes(rawSource)
      ? rawSource
      : 'auto';
    const target = match[2].trim();
    if (!target || target.length > 260) continue;
    const key = `search:${source}:${target.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      tags.push({ type: 'search', source, target });
    }
    if (tags.length >= 3) break;
  }

  const browseRegex = /<open_url\s*>([\s\S]*?)<\/open_url>/gi;
  while ((match = browseRegex.exec(text)) !== null) {
    const rawTarget = match[1].trim();
    const safe = isSafePublicHttpUrl(rawTarget);
    if (!safe.ok) continue;
    const key = `browse:${safe.url.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      tags.push({ type: 'browse', target: safe.url });
    }
    if (tags.length >= 4) break;
  }

  return tags;
}

/**
 * Strips raw `<search>` and `<open_url>` helper tags from displayed assistant responses.
 */
export function stripTextToolTags(text: string): string {
  if (!text) return '';
  return text
    .replace(/<search(?:\s+source\s*=\s*["']?[a-z_-]+["']?)?\s*>[\s\S]*?<\/search>/gi, '')
    .replace(/<open_url\s*>[\s\S]*?<\/open_url>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Recovers verified SearchSource[] from persisted `toolCalls` records so clickable
 * Sources survive page reloads and Supabase sync without requiring new DB columns.
 */
export function extractSourcesFromToolCalls(
  toolCalls?: ToolCallRecord[]
): SearchSource[] {
  if (!Array.isArray(toolCalls) || toolCalls.length === 0) return [];
  const collected: SearchSource[] = [];

  for (const tc of toolCalls) {
    if (!tc?.result || tc.status === 'error') continue;
    const raw = tc.result.trim();
    if (!raw.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(raw) as {
        sources?: SearchSource[];
        url?: string;
        title?: string;
        source?: ConcreteSearchSource;
      };
      if (Array.isArray(parsed.sources)) {
        collected.push(...parsed.sources);
      } else if (typeof parsed.url === 'string' && sanitizeExternalHref(parsed.url)) {
        const lowerUrl = parsed.url.toLowerCase();
        const inferredSource: ConcreteSearchSource = lowerUrl.includes('github.com')
          ? 'github'
          : lowerUrl.includes('huggingface.co')
            ? 'huggingface'
            : lowerUrl.includes('wikipedia.org')
              ? 'wikipedia'
              : lowerUrl.includes('reddit.com')
                ? 'reddit'
                : 'web';
        collected.push({
          title: parsed.title || parsed.url,
          url: parsed.url,
          snippet: '',
          source: parsed.source ?? inferredSource,
        });
      }
    } catch {
      // Ignore non-JSON tool outputs (e.g., calculator)
    }
  }

  return mergeUniqueSources(collected).slice(0, 12);
}

export interface LiveSearchDecision {
  run: boolean;
  mode: 'none' | 'read_url' | 'github' | 'search';
}

const DIRECT_URL_REGEX = /https?:\/\/[^\s<>"')\]}]+/i;
const GITHUB_TRIGGER_REGEX =
  /\b(github|repo|repos|repository|repositories|open[- ]source\s+tools?|packages?\s+(?:for|on|to|in))\b/i;
const LIVE_SEARCH_TRIGGER_REGEX =
  /\b(search|look\s+up|browse|reddit|latest|today|news|current|prices?|releases?|versions?|2025|2026|urls?|links?|websites?|downloads?)\b|\bcve-/i;
const CASUAL_OR_ACK_REGEX =
  /^(?:hi|hey|hello|yo|sup|ok|okay|k|cool|nice|great|good|fine|thanks|thank\s+you|thx|ty|got\s+it|sure|yes|no|yep|nope|bye|gn|gm|good\s+(?:morning|afternoon|evening|night))[!.?,:\s]*$/i;
const FOLLOW_UP_ONLY_REGEX =
  /^(?:explain\s+that|make\s+it\s+shorter|make\s+it\s+longer|fix\s+this\s+code|debug\s+this|translate(?:\s+(?:it|this))?(?:\s+to\s+\w+)?|rewrite(?:\s+(?:it|this))?|summarize\s+that|simplify\s+that|continue|go\s+on|try\s+again|more\s+details?)[!.?,:\s]*$/i;

/**
 * Fast local gate determining whether a user message genuinely requires live web access.
 * Skips casual chat, greetings, follow-ups, coding/math/writing unless live triggers appear.
 */
export function shouldRunLiveSearch(userMessage: string): LiveSearchDecision {
  const message = (userMessage || '').trim();
  if (!message) {
    return { run: false, mode: 'none' };
  }

  // 1. Direct public http(s) URL -> read_url
  const urlMatch = message.match(DIRECT_URL_REGEX);
  if (urlMatch) {
    const cleaned = urlMatch[0].replace(/[.,;:!?]+$/, '');
    if (isSafePublicHttpUrl(cleaned).ok) {
      return { run: true, mode: 'read_url' };
    }
  }

  // 2. Skip greetings, short acknowledgments, and plain follow-ups with no live triggers
  if (CASUAL_OR_ACK_REGEX.test(message) || FOLLOW_UP_ONLY_REGEX.test(message)) {
    return { run: false, mode: 'none' };
  }

  // 3. GitHub / repo / open-source tool requests -> github
  if (GITHUB_TRIGGER_REGEX.test(message)) {
    return { run: true, mode: 'github' };
  }

  // 4. Explicit live/current info or link requests -> search
  if (LIVE_SEARCH_TRIGGER_REGEX.test(message)) {
    return { run: true, mode: 'search' };
  }

  return { run: false, mode: 'none' };
}

export interface WebSearchIntent {
  urlToRead: string | null;
  wantsGithub: boolean;
  wantsRedditSite: boolean;
  searchQuery: string;
  statusLabel: string;
}

/**
 * Inspects a user prompt to route Web Search mode to the exact action(s):
 * - Direct http(s) URL -> "read_url"
 * - GitHub / repo / package / tool / exploit mentions -> "github" alongside "search"
 * - Explicit Reddit discussion requests -> adds `site:reddit.com` to "search"
 */
export function detectWebSearchIntent(rawMessage: string): WebSearchIntent {
  const message = (rawMessage || '').trim();
  const urlMatch = message.match(DIRECT_URL_REGEX);
  let urlToRead: string | null = null;
  if (urlMatch) {
    const cleaned = urlMatch[0].replace(/[.,;:!?]+$/, '');
    const safe = isSafePublicHttpUrl(cleaned);
    if (safe.ok) urlToRead = safe.url;
  }

  const lower = message.toLowerCase();
  const wantsGithub =
    /\b(github|repo|repos|repository|repositories|package|packages|open[- ]source|exploit|exploits|poc)\b/.test(
      lower
    ) && !urlToRead;
  const wantsRedditSite =
    /\breddit\b/.test(lower) && !/\bsite:reddit\.com\b/i.test(message);

  const searchQuery = wantsRedditSite
    ? `site:reddit.com ${message}`.slice(0, 380)
    : message.slice(0, 380);

  const statusLabel = urlToRead
    ? 'Reading URL...'
    : wantsGithub
      ? 'Searching GitHub...'
      : 'Searching the web...';

  return {
    urlToRead,
    wantsGithub,
    wantsRedditSite,
    searchQuery,
    statusLabel,
  };
}


