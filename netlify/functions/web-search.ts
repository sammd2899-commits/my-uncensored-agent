import { promises as dns } from 'node:dns';
import net from 'node:net';

export type WebSearchAction = 'search' | 'read_url' | 'github';

export interface WebSearchRequestBody {
  action?: WebSearchAction;
  query?: string;
  url?: string;
  maxResults?: number;
}

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

export interface GithubRepoResult {
  name: string;
  full_name: string;
  url: string;
  description: string;
  stars: number;
  language: string | null;
  updated_at: string;
}

export interface GithubIssueResult {
  title: string;
  url: string;
  state: string;
  snippet: string;
  updated_at: string;
}

export interface WebSearchResponsePayload {
  ok: boolean;
  action: WebSearchAction | string;
  provider?: 'tavily' | 'serper' | 'duckduckgo' | 'jina' | 'reddit_json' | 'github' | 'wikipedia';
  query?: string;
  url?: string;
  title?: string;
  content?: string;
  truncated?: boolean;
  results?: SearchResultItem[] | GithubRepoResult[];
  issues?: GithubIssueResult[];
  error?: string;
}

const REQUEST_TIMEOUT_MS = 8000;
const MAX_READ_CHARS = 6000;
const MAX_BODY_BYTES = 1_500_000;
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const CUSTOM_USER_AGENT = 'LuminaAgent/1.0 (+https://lumina.local)';

function clampMaxResults(raw: unknown, fallback = 6): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(10, Math.floor(num)));
}

function sanitizeHttpUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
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

function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (mapped.includes('.')) return isPrivateIp(mapped);
    const parts = mapped.split(':');
    if (parts.length === 2) {
      const hi = parseInt(parts[0], 16);
      const lo = parseInt(parts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        return isPrivateIp(
          `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
        );
      }
    }
    return true;
  }

  const ipv4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const octets = ipv4.slice(1).map((o) => Number(o));
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return true;
    const [a, b, c] = octets;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && c === 2) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    return false;
  }

  if (ip.includes(':')) {
    if (ip === '::' || ip === '::1') return true;
    const firstWord = parseInt(ip.split(':')[0] || '0', 16);
    if (!Number.isFinite(firstWord)) return true;
    if ((firstWord & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((firstWord & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((firstWord & 0xff00) === 0xff00) return true; // ff00::/8
    return false;
  }

  return true;
}

async function validatePublicTargetUrl(
  rawUrl: string
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) {
    return { ok: false, error: 'Only valid public http:// and https:// URLs are allowed.' };
  }

  const parsed = new URL(safe);
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return { ok: false, error: 'Private or local hostnames cannot be fetched.' };
  }

  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return { ok: false, error: 'Numeric IP literals are not allowed.' };
  }

  const bareHost = host.replace(/^\[|\]$/g, '');
  if (net.isIP(bareHost) !== 0) {
    if (isPrivateIp(bareHost)) {
      return { ok: false, error: 'Private or loopback IP addresses cannot be fetched.' };
    }
    return { ok: true, url: safe };
  }

  try {
    const records = await dns.lookup(bareHost, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, error: 'Hostname could not be resolved.' };
    }
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        return { ok: false, error: 'URL resolves to a private or internal network address.' };
      }
    }
  } catch {
    return { ok: false, error: 'Could not resolve target hostname.' };
  }

  return { ok: true, url: safe };
}

function stripTagsAndEntities(html: string, maxLen = 360): string {
  const text = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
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
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > maxLen ? `${text.slice(0, maxLen).trimEnd()}…` : text;
}

function decodeDdgUrl(rawHref: string): string | null {
  try {
    const unescaped = rawHref.replace(/&amp;/gi, '&').trim();
    const normalized = unescaped.startsWith('//') ? `https:${unescaped}` : unescaped;
    const parsed = new URL(normalized, 'https://duckduckgo.com');
    const uddg = parsed.searchParams.get('uddg');
    const target = uddg || parsed.toString();
    return sanitizeHttpUrl(target);
  } catch {
    return null;
  }
}

async function readTextCapped(res: Response, maxBytes = MAX_BODY_BYTES): Promise<string> {
  if (!res.body) {
    return (await res.text()).slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - total;
      if (remaining <= 0) {
        void reader.cancel().catch(() => {});
        break;
      }
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        void reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks));
}

function truncateCleanly(text: string, maxChars = MAX_READ_CHARS): { content: string; truncated: boolean } {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return { content: trimmed, truncated: false };
  }
  return {
    content: `${trimmed.slice(0, maxChars).trimEnd()}\n\n[...truncated at ${maxChars} characters]`,
    truncated: true,
  };
}

// ---------------------------------------------------------------------------
// Action: "search" (Tavily -> Serper -> DuckDuckGo Lite (+ GitHub) -> Jina if keyed -> Wikipedia)
// ---------------------------------------------------------------------------

const GITHUB_FILLER_WORDS = new Set([
  'search',
  'github',
  'find',
  'show',
  'give',
  'me',
  'best',
  'top',
  'repo',
  'repos',
  'repository',
  'repositories',
  'on',
  'for',
  'about',
  'please',
  'url',
  'urls',
  'links',
  'live',
  'and',
  'the',
  'a',
  'an',
  'in',
  'of',
  'to',
  'with',
]);

export function cleanGithubQuery(raw: string): string {
  const tokens = raw
    .trim()
    .replace(/[^\p{L}\p{N}._+/\-#\s]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[-._+]+|[-._+]+$/g, ''))
    .filter(Boolean);

  const filtered = tokens.filter((t) => !GITHUB_FILLER_WORDS.has(t.toLowerCase()));
  const chosen = (filtered.length > 0 ? filtered : tokens).slice(0, 5);
  return chosen.join(' ') || raw.trim();
}

function getGithubRetryQuery(cleanedQuery: string): string | null {
  const parts = cleanedQuery.split(/\s+/).filter(Boolean);
  if (parts.length <= 2) return null;
  return parts.slice(0, 2).join(' ');
}

function isGithubSearchQuery(query: string): boolean {
  return /\b(github|repo|repos|repository|repositories|package|packages|open[- ]source|release|issue|issues|cve|exploit|poc|library|sdk)\b/i.test(
    query
  );
}

function dedupeSearchResults(items: SearchResultItem[], maxResults: number): SearchResultItem[] {
  const seen = new Set<string>();
  const out: SearchResultItem[] = [];
  for (const item of items) {
    const key = item.url.replace(/\/+$/, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= maxResults) break;
  }
  return out;
}

export function parseDuckDuckGoLiteHtml(html: string, maxResults: number): SearchResultItem[] {
  const results: SearchResultItem[] = [];
  const regex =
    /<a\b([^>]*\bclass\s*=\s*["'][^"']*\bresult-link\b[^"']*["'][^>]*)>([\s\S]*?)<\/a>([\s\S]*?)(?=<a\b[^>]*\bclass\s*=\s*["'][^"']*\bresult-link\b|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null && results.length < maxResults) {
    const hrefMatch = match[1].match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    const targetUrl = decodeDdgUrl(hrefMatch[1]);
    if (!targetUrl) continue;
    const title = stripTagsAndEntities(match[2], 180);
    if (!title) continue;
    const snippetMatch = match[3].match(
      /<td\b[^>]*\bclass\s*=\s*["'][^"']*\bresult-snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i
    );
    const snippet = snippetMatch ? stripTagsAndEntities(snippetMatch[1], 360) : '';
    results.push({ title, url: targetUrl, snippet });
  }
  return results;
}

async function searchTavily(query: string, maxResults: number, apiKey: string): Promise<SearchResultItem[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: maxResults,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
  const json = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>;
  };
  return (json.results || [])
    .slice(0, maxResults)
    .map((r): SearchResultItem | null => {
      const safe = sanitizeHttpUrl(r.url);
      if (!safe) return null;
      return {
        title: (r.title || safe).trim().slice(0, 180),
        url: safe,
        snippet: stripTagsAndEntities(r.content || '', 360),
      };
    })
    .filter((x): x is SearchResultItem => x !== null);
}

async function searchSerper(query: string, maxResults: number, apiKey: string): Promise<SearchResultItem[]> {
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': apiKey,
    },
    body: JSON.stringify({ q: query, num: maxResults }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Serper HTTP ${res.status}`);
  const json = (await res.json()) as {
    organic?: Array<{ title?: string; link?: string; snippet?: string }>;
  };
  return (json.organic || [])
    .slice(0, maxResults)
    .map((r): SearchResultItem | null => {
      const safe = sanitizeHttpUrl(r.link);
      if (!safe) return null;
      return {
        title: (r.title || safe).trim().slice(0, 180),
        url: safe,
        snippet: stripTagsAndEntities(r.snippet || '', 360),
      };
    })
    .filter((x): x is SearchResultItem => x !== null);
}

async function searchDuckDuckGoLite(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const res = await fetch('https://lite.duckduckgo.com/lite/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    body: new URLSearchParams({ q: query }).toString(),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`DuckDuckGo Lite HTTP ${res.status}`);
  const html = await readTextCapped(res, 700_000);
  return parseDuckDuckGoLiteHtml(html, maxResults);
}

async function fetchGithubRepoItems(
  ghQuery: string,
  maxResults: number,
  headers: Record<string, string>
): Promise<{
  ok: boolean;
  status: number;
  items: Array<{
    name?: string;
    full_name?: string;
    html_url?: string;
    description?: string;
    stargazers_count?: number;
    language?: string | null;
    updated_at?: string;
  }>;
}> {
  const res = await fetch(
    `https://api.github.com/search/repositories?q=${encodeURIComponent(ghQuery)}&sort=stars&per_page=${maxResults}`,
    {
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }
  );
  if (!res.ok) {
    return { ok: false, status: res.status, items: [] };
  }
  const json = (await res.json()) as {
    items?: Array<{
      name?: string;
      full_name?: string;
      html_url?: string;
      description?: string;
      stargazers_count?: number;
      language?: string | null;
      updated_at?: string;
    }>;
  };
  return { ok: true, status: res.status, items: json.items || [] };
}

async function searchGithubReposForSearch(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': CUSTOM_USER_AGENT,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const ghToken = (process.env.GITHUB_TOKEN || '').trim();
  if (ghToken) {
    headers.Authorization = `Bearer ${ghToken}`;
  }
  const cleaned = cleanGithubQuery(query);
  let res = await fetchGithubRepoItems(cleaned, maxResults, headers);
  if (res.ok && res.items.length === 0) {
    const retryQuery = getGithubRetryQuery(cleaned);
    if (retryQuery) {
      res = await fetchGithubRepoItems(retryQuery, maxResults, headers);
    }
  }
  if (!res.ok) return [];
  return res.items
    .slice(0, maxResults)
    .map((r): SearchResultItem | null => {
      const safe = sanitizeHttpUrl(r.html_url);
      if (!safe || !r.full_name) return null;
      const meta = [
        typeof r.stargazers_count === 'number' ? `★ ${r.stargazers_count}` : '',
        r.language || '',
      ]
        .filter(Boolean)
        .join(' · ');
      const desc = (r.description || '').trim();
      return {
        title: r.full_name,
        url: safe,
        snippet: [meta, desc].filter(Boolean).join(' — ').slice(0, 360),
      };
    })
    .filter((x): x is SearchResultItem => x !== null);
}

async function searchWikipediaFallback(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const cleaned = query.replace(/\bsite:\S+/gi, ' ').replace(/\s+/g, ' ').trim() || query.trim();
  const res = await fetch(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleaned)}&srlimit=${maxResults}&format=json`,
    {
      headers: {
        Accept: 'application/json',
        'User-Agent': CUSTOM_USER_AGENT,
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }
  );
  if (!res.ok) return [];
  const json = (await res.json()) as {
    query?: { search?: Array<{ title?: string; snippet?: string }> };
  };
  return (json.query?.search || [])
    .slice(0, maxResults)
    .map((item): SearchResultItem | null => {
      if (!item.title) return null;
      const safe = sanitizeHttpUrl(
        `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, '_'))}`
      );
      if (!safe) return null;
      return {
        title: item.title,
        url: safe,
        snippet: stripTagsAndEntities(item.snippet || '', 360),
      };
    })
    .filter((x): x is SearchResultItem => x !== null);
}

async function searchJina(query: string, maxResults: number, apiKey: string): Promise<SearchResultItem[]> {
  if (!apiKey) {
    throw new Error('JINA_API_KEY is not configured.');
  }
  const url = `https://s.jina.ai/${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'User-Agent': CUSTOM_USER_AGENT,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Jina Search HTTP ${res.status}`);
  const json = (await res.json()) as {
    data?: Array<{ title?: string; url?: string; description?: string; content?: string }>;
  };
  return (json.data || [])
    .slice(0, maxResults)
    .map((item): SearchResultItem | null => {
      const safe = sanitizeHttpUrl(item.url);
      if (!safe) return null;
      return {
        title: (item.title || safe).trim().slice(0, 180),
        url: safe,
        snippet: stripTagsAndEntities(item.description || item.content || '', 360),
      };
    })
    .filter((x): x is SearchResultItem => x !== null);
}

async function executeSearch(
  query: string,
  maxResults: number
): Promise<{ status: number; body: WebSearchResponsePayload }> {
  const tavilyKey = (process.env.TAVILY_API_KEY || '').trim();
  const serperKey = (process.env.SERPER_API_KEY || '').trim();
  const jinaKey = (process.env.JINA_API_KEY || '').trim();
  const wantsGithub = isGithubSearchQuery(query);

  if (tavilyKey) {
    try {
      const results = await searchTavily(query, maxResults, tavilyKey);
      if (results.length > 0) {
        return { status: 200, body: { ok: true, action: 'search', provider: 'tavily', query, results } };
      }
    } catch {
      // Fall through to next provider
    }
  } else if (serperKey) {
    try {
      const results = await searchSerper(query, maxResults, serperKey);
      if (results.length > 0) {
        return { status: 200, body: { ok: true, action: 'search', provider: 'serper', query, results } };
      }
    } catch {
      // Fall through to zero-key fallbacks
    }
  }

  // Free Zero-Key Fallback: DuckDuckGo Lite (+ GitHub Search API for GitHub queries)
  let ddgError: string | undefined;
  const [ddgOutcome, ghOutcome] = await Promise.allSettled([
    searchDuckDuckGoLite(query, maxResults),
    wantsGithub ? searchGithubReposForSearch(query, Math.min(4, maxResults)) : Promise.resolve([]),
  ]);

  const ddgResults = ddgOutcome.status === 'fulfilled' ? ddgOutcome.value : [];
  if (ddgOutcome.status === 'rejected') {
    ddgError = ddgOutcome.reason instanceof Error ? ddgOutcome.reason.message : 'DuckDuckGo Lite failed.';
  }
  const ghResults = ghOutcome.status === 'fulfilled' ? ghOutcome.value : [];
  const combined = dedupeSearchResults([...ghResults, ...ddgResults], maxResults);

  if (combined.length > 0) {
    return {
      status: 200,
      body: {
        ok: true,
        action: 'search',
        provider: ddgResults.length > 0 ? 'duckduckgo' : 'github',
        query,
        results: combined,
      },
    };
  }

  // Optional Jina Search ONLY when JINA_API_KEY is explicitly configured
  if (jinaKey) {
    try {
      const jinaResults = await searchJina(query, maxResults, jinaKey);
      if (jinaResults.length > 0) {
        return {
          status: 200,
          body: { ok: true, action: 'search', provider: 'jina', query, results: jinaResults },
        };
      }
    } catch (err) {
      ddgError = err instanceof Error ? err.message : ddgError;
    }
  }

  // Zero-key Wikipedia fallback if DuckDuckGo Lite is rate-limited/blocked on cloud IPs
  try {
    const wikiResults = await searchWikipediaFallback(query, maxResults);
    if (wikiResults.length > 0) {
      return {
        status: 200,
        body: {
          ok: true,
          action: 'search',
          provider: 'wikipedia',
          query,
          results: wikiResults,
        },
      };
    }
  } catch {
    // Fall through to 502 error if every zero-key provider failed
  }

  if (ddgError) {
    return {
      status: 502,
      body: {
        ok: false,
        action: 'search',
        query,
        results: [],
        error: ddgError,
      },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      action: 'search',
      provider: 'duckduckgo',
      query,
      results: [],
    },
  };
}

// ---------------------------------------------------------------------------
// Action: "read_url" (Jina Reader Markdown -> Reddit .json fallback)
// ---------------------------------------------------------------------------

async function readRedditJsonFallback(targetUrl: string): Promise<{ title?: string; content: string } | null> {
  try {
    const parsed = new URL(targetUrl);
    if (!parsed.hostname.toLowerCase().includes('reddit.com')) return null;
    const jsonPath = parsed.pathname.replace(/\/+$/, '');
    const redditJsonUrl = `https://www.reddit.com${jsonPath}.json?raw_json=1&limit=10`;
    const check = await validatePublicTargetUrl(redditJsonUrl);
    if (!check.ok) return null;

    const res = await fetch(check.url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': CUSTOM_USER_AGENT,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;

    const parts: string[] = [];
    let title: string | undefined;

    if (Array.isArray(data)) {
      const post = (data[0] as { data?: { children?: Array<{ data?: Record<string, unknown> }> } })
        ?.data?.children?.[0]?.data;
      if (post) {
        title = typeof post.title === 'string' ? post.title : undefined;
        const sub = typeof post.subreddit_name_prefixed === 'string' ? post.subreddit_name_prefixed : '';
        const body = typeof post.selftext === 'string' ? post.selftext.trim() : '';
        if (title) parts.push(`# ${title}${sub ? ` (${sub})` : ''}`);
        if (body) parts.push(body);
      }

      const comments = (data[1] as { data?: { children?: Array<{ data?: Record<string, unknown> }> } })
        ?.data?.children;
      if (Array.isArray(comments) && comments.length > 0) {
        const topComments: string[] = [];
        for (const c of comments.slice(0, 8)) {
          const body = typeof c?.data?.body === 'string' ? c.data.body.trim() : '';
          const score = typeof c?.data?.score === 'number' ? c.data.score : undefined;
          if (!body || body === '[deleted]' || body === '[removed]') continue;
          topComments.push(`- ${score !== undefined ? `[▲ ${score}] ` : ''}${body.slice(0, 600)}`);
        }
        if (topComments.length > 0) {
          parts.push('## Top Comments', ...topComments);
        }
      }
    }

    const joined = parts.join('\n\n').trim();
    return joined ? { title, content: joined } : null;
  } catch {
    return null;
  }
}

async function executeReadUrl(
  rawUrl: string
): Promise<{ status: number; body: WebSearchResponsePayload }> {
  const check = await validatePublicTargetUrl(rawUrl);
  if (!check.ok) {
    return {
      status: 400,
      body: { ok: false, action: 'read_url', url: rawUrl, content: '', error: check.error },
    };
  }

  const targetUrl = check.url;
  let isReddit = false;
  try {
    isReddit = new URL(targetUrl).hostname.toLowerCase().includes('reddit.com');
  } catch {
    isReddit = false;
  }

  // Primary: Jina Reader (clean Markdown)
  try {
    const jinaHeaders: Record<string, string> = {
      'X-Return-Format': 'markdown',
      Accept: 'text/markdown, text/plain;q=0.9',
      'User-Agent': CUSTOM_USER_AGENT,
    };
    const jinaKey = (process.env.JINA_API_KEY || '').trim();
    if (jinaKey) {
      jinaHeaders.Authorization = `Bearer ${jinaKey}`;
    }
    const jinaRes = await fetch(`https://r.jina.ai/${targetUrl}`, {
      headers: jinaHeaders,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (jinaRes.ok) {
      const markdown = await readTextCapped(jinaRes, MAX_BODY_BYTES);
      if (markdown.trim().length > 40) {
        const titleMatch = markdown.match(/^Title:\s*(.+)$/m) || markdown.match(/^#\s+(.+)$/m);
        const { content, truncated } = truncateCleanly(markdown, MAX_READ_CHARS);
        return {
          status: 200,
          body: {
            ok: true,
            action: 'read_url',
            provider: 'jina',
            url: targetUrl,
            title: titleMatch?.[1]?.trim().slice(0, 180),
            content,
            truncated,
          },
        };
      }
    }
  } catch {
    // Fall through to Reddit fallback if applicable
  }

  // Reddit-specific fallback: public .json endpoint
  if (isReddit) {
    const reddit = await readRedditJsonFallback(targetUrl);
    if (reddit) {
      const { content, truncated } = truncateCleanly(reddit.content, MAX_READ_CHARS);
      return {
        status: 200,
        body: {
          ok: true,
          action: 'read_url',
          provider: 'reddit_json',
          url: targetUrl,
          title: reddit.title,
          content,
          truncated,
        },
      };
    }
  }

  // Final zero-key fallback: direct SSRF-guarded fetch (when r.jina.ai rate-limits/blocks anonymous IP)
  try {
    let currentUrl = targetUrl;
    for (let hop = 0; hop <= 3; hop += 1) {
      const checkHop = await validatePublicTargetUrl(currentUrl);
      if (!checkHop.ok) break;
      currentUrl = checkHop.url;

      const directRes = await fetch(currentUrl, {
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,text/plain,text/markdown,application/json;q=0.9',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (
        directRes.status >= 300 &&
        directRes.status < 400 &&
        directRes.headers.has('location')
      ) {
        if (hop === 3) break;
        currentUrl = new URL(directRes.headers.get('location') || '', currentUrl).toString();
        continue;
      }

      if (directRes.ok) {
        const ct = (directRes.headers.get('content-type') || '').toLowerCase();
        if (
          !ct.includes('image/') &&
          !ct.includes('audio/') &&
          !ct.includes('video/') &&
          !ct.includes('application/pdf')
        ) {
          const raw = await readTextCapped(directRes, MAX_BODY_BYTES);
          const isHtml = ct.includes('text/html') || /<!doctype html|<html\b/i.test(raw.slice(0, 400));
          const titleMatch = isHtml ? raw.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) : null;
          const extracted = isHtml
            ? raw
                .replace(/<!--[\s\S]*?-->/g, ' ')
                .replace(/<(script|style|noscript|svg|nav|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
                .replace(/<(h[1-6]|p|div|li|tr|br|section|article|blockquote|pre)\b[^>]*>/gi, '\n')
                .replace(/<\/(h[1-6]|p|div|li|tr|section|article|blockquote|pre)>/gi, '\n')
                .replace(/<[^>]+>/g, ' ')
                .replace(/&nbsp;/gi, ' ')
                .replace(/&amp;/gi, '&')
                .replace(/&lt;/gi, '<')
                .replace(/&gt;/gi, '>')
                .replace(/&quot;/gi, '"')
                .replace(/&#39;|&apos;/gi, "'")
                .split('\n')
                .map((line) => line.replace(/[ \t\r\f]+/g, ' ').trim())
                .filter(Boolean)
                .join('\n')
            : raw.trim();

          if (extracted.length > 0) {
            const { content, truncated } = truncateCleanly(extracted, MAX_READ_CHARS);
            return {
              status: 200,
              body: {
                ok: true,
                action: 'read_url',
                provider: 'jina',
                url: currentUrl,
                title: titleMatch ? stripTagsAndEntities(titleMatch[1], 180) : undefined,
                content,
                truncated,
              },
            };
          }
        }
      }
      break;
    }
  } catch {
    // Fall through to 502 error
  }

  return {
    status: 502,
    body: {
      ok: false,
      action: 'read_url',
      url: targetUrl,
      content: '',
      error: 'Unable to extract readable content from this URL.',
    },
  };
}

// ---------------------------------------------------------------------------
// Action: "github" (Live GitHub Repo + optional Issues Search)
// ---------------------------------------------------------------------------

async function executeGithubSearch(
  query: string,
  maxResults: number
): Promise<{ status: number; body: WebSearchResponsePayload }> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': CUSTOM_USER_AGENT,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const ghToken = (process.env.GITHUB_TOKEN || '').trim();
  if (ghToken) {
    headers.Authorization = `Bearer ${ghToken}`;
  }

  const cleanedQuery = cleanGithubQuery(query);
  const wantsIssues = /\b(issue|issues|bug|error|cve|exploit|poc|fix|pr|pull request)\b/i.test(query);

  try {
    const repoFetch = fetchGithubRepoItems(cleanedQuery, maxResults, headers);

    const issueFetch = wantsIssues
      ? fetch(
          `https://api.github.com/search/issues?q=${encodeURIComponent(cleanedQuery)}&per_page=${Math.min(4, maxResults)}`,
          {
            headers,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          }
        ).catch(() => null)
      : Promise.resolve(null);

    let [repoRes, issueRes] = await Promise.all([repoFetch, issueFetch]);
    if (!repoRes.ok) {
      return {
        status: repoRes.status >= 400 && repoRes.status < 600 ? repoRes.status : 502,
        body: {
          ok: false,
          action: 'github',
          provider: 'github',
          query,
          results: [],
          error: `GitHub API returned HTTP ${repoRes.status}.`,
        },
      };
    }

    if (repoRes.items.length === 0) {
      const retryQuery = getGithubRetryQuery(cleanedQuery);
      if (retryQuery) {
        const retried = await fetchGithubRepoItems(retryQuery, maxResults, headers);
        if (retried.ok && retried.items.length > 0) {
          repoRes = retried;
        }
      }
    }

    const results: GithubRepoResult[] = repoRes.items
      .slice(0, maxResults)
      .map((r): GithubRepoResult | null => {
        const safeUrl = sanitizeHttpUrl(r.html_url);
        if (!safeUrl || !r.full_name) return null;
        return {
          name: r.name || r.full_name,
          full_name: r.full_name,
          url: safeUrl,
          description: (r.description || '').trim().slice(0, 320),
          stars: typeof r.stargazers_count === 'number' ? r.stargazers_count : 0,
          language: r.language ?? null,
          updated_at: r.updated_at || '',
        };
      })
      .filter((x): x is GithubRepoResult => x !== null);

    let issues: GithubIssueResult[] | undefined;
    if (issueRes && issueRes.ok) {
      const issueJson = (await issueRes.json()) as {
        items?: Array<{
          title?: string;
          html_url?: string;
          state?: string;
          body?: string;
          updated_at?: string;
        }>;
      };
      const parsedIssues = (issueJson.items || [])
        .slice(0, 4)
        .map((it): GithubIssueResult | null => {
          const safeUrl = sanitizeHttpUrl(it.html_url);
          if (!safeUrl || !it.title) return null;
          return {
            title: it.title.trim().slice(0, 180),
            url: safeUrl,
            state: it.state || 'open',
            snippet: stripTagsAndEntities(it.body || '', 260),
            updated_at: it.updated_at || '',
          };
        })
        .filter((x): x is GithubIssueResult => x !== null);
      if (parsedIssues.length > 0) issues = parsedIssues;
    }

    return {
      status: 200,
      body: {
        ok: true,
        action: 'github',
        provider: 'github',
        query,
        results,
        ...(issues ? { issues } : {}),
      },
    };
  } catch (err) {
    return {
      status: 502,
      body: {
        ok: false,
        action: 'github',
        provider: 'github',
        query,
        results: [],
        error: err instanceof Error ? err.message : 'GitHub search failed.',
      },
    };
  }
}

// ---------------------------------------------------------------------------
// Shared Entrypoint (Used by Netlify Functions AND Express server.ts)
// ---------------------------------------------------------------------------

export async function handleWebSearchAction(
  payload: WebSearchRequestBody
): Promise<{ status: number; body: WebSearchResponsePayload }> {
  const action = String(payload?.action || '').trim() as WebSearchAction;
  const maxResults = clampMaxResults(payload?.maxResults, 6);

  if (action === 'search') {
    const query = String(payload?.query || '').trim();
    if (!query) {
      return {
        status: 400,
        body: { ok: false, action: 'search', results: [], error: 'Query is required.' },
      };
    }
    if (query.length > 400) {
      return {
        status: 400,
        body: { ok: false, action: 'search', results: [], error: 'Query is too long (max 400 chars).' },
      };
    }
    return executeSearch(query, maxResults);
  }

  if (action === 'read_url') {
    const url = String(payload?.url || '').trim();
    if (!url) {
      return {
        status: 400,
        body: { ok: false, action: 'read_url', content: '', error: 'URL is required.' },
      };
    }
    return executeReadUrl(url);
  }

  if (action === 'github') {
    const query = String(payload?.query || '').trim();
    if (!query) {
      return {
        status: 400,
        body: { ok: false, action: 'github', results: [], error: 'Query is required.' },
      };
    }
    if (query.length > 300) {
      return {
        status: 400,
        body: { ok: false, action: 'github', results: [], error: 'Query is too long (max 300 chars).' },
      };
    }
    return executeGithubSearch(query, maxResults);
  }

  return {
    status: 400,
    body: {
      ok: false,
      action: action || 'unknown',
      error: 'Invalid action. Use "search", "read_url", or "github".',
    },
  };
}

// Standard Netlify Functions v1 export (universally supported, zero extra deps)
export const handler = async (event: {
  httpMethod?: string;
  body?: string | null;
}): Promise<{ statusCode: number; headers: Record<string, string>; body: string }> => {
  const corsHeaders = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders, body: '' };
  }

  if (event.httpMethod === 'GET') {
    return {
      statusCode: 200,
      headers: corsHeaders,
      body: JSON.stringify({
        ok: true,
        hasTavily: Boolean((process.env.TAVILY_API_KEY || '').trim()),
        hasGithub: Boolean((process.env.GITHUB_TOKEN || '').trim()),
      }),
    };
  }

  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: corsHeaders,
      body: JSON.stringify({ ok: false, action: 'unknown', error: 'Method not allowed. Use GET or POST.' }),
    };
  }

  let parsed: WebSearchRequestBody = {};
  try {
    parsed = event.body ? (JSON.parse(event.body) as WebSearchRequestBody) : {};
  } catch {
    return {
      statusCode: 400,
      headers: corsHeaders,
      body: JSON.stringify({ ok: false, action: 'unknown', error: 'Invalid JSON request body.' }),
    };
  }

  const result = await handleWebSearchAction(parsed);
  return {
    statusCode: result.status,
    headers: corsHeaders,
    body: JSON.stringify(result.body),
  };
};

