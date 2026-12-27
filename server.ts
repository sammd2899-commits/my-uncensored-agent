import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import { promises as dns } from 'node:dns';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_SOURCE_PARAMS,
  ALL_CONCRETE_SOURCES,
  detectSearchSources,
  extractHtmlTitle,
  isPrivateIpAddress,
  isSafePublicHttpUrl,
  mergeUniqueSources,
  sanitizeExternalHref,
  stripHtmlToReadableText,
  type BrowsePageResponse,
  type ConcreteSearchSource,
  type LiveSearchResponse,
  type SearchSource,
  type SearchSourceType,
} from './src/utils/liveSearchUtils.ts';
import {
  handleWebSearchAction,
  type WebSearchRequestBody,
} from './netlify/functions/web-search.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const USER_AGENT = 'LuminaAgent/1.0 (+https://lumina.local)';
const CACHE_TTL_MS = 8 * 60 * 1000; // 8 minutes
const MAX_CACHE_ENTRIES = 250;
const FETCH_TIMEOUT_MS = 9000;
const MAX_BROWSE_BYTES = 1_500_000; // 1.5 MB cap
const MAX_BROWSE_CHARS = 5500;
const MAX_REDIRECTS = 3;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

class TtlCache<T> {
  private store = new Map<string, CacheEntry<T>>();
  private ttlMs: number;
  private maxEntries: number;

  constructor(ttlMs: number, maxEntries: number) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  get(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, {
      expiresAt: Date.now() + this.ttlMs,
      value,
    });
  }
}

const searchCache = new TtlCache<LiveSearchResponse>(CACHE_TTL_MS, MAX_CACHE_ENTRIES);
const browseCache = new TtlCache<BrowsePageResponse>(CACHE_TTL_MS, MAX_CACHE_ENTRIES);

function formatCompactCount(n: number | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function clampLimit(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 5;
  return Math.max(1, Math.min(8, Math.floor(num)));
}

function normalizeSourceParam(raw: unknown): SearchSourceType {
  const s = String(raw ?? 'auto').trim().toLowerCase() as SearchSourceType;
  return ALLOWED_SOURCE_PARAMS.includes(s) ? s : 'auto';
}

function resolveSourcesToQuery(query: string, requested: SearchSourceType): ConcreteSearchSource[] {
  if (requested === 'all') return [...ALL_CONCRETE_SOURCES];
  if (requested === 'auto') return detectSearchSources(query);
  return [requested];
}

async function assertPublicDnsHost(rawUrl: string): Promise<string> {
  const check = isSafePublicHttpUrl(rawUrl);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const parsed = new URL(check.url);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');

  // If literal IP, already validated by isSafePublicHttpUrl
  if (net.isIP(host) !== 0) {
    if (isPrivateIpAddress(host)) {
      throw new Error('Private or loopback IP addresses cannot be fetched.');
    }
    return check.url;
  }

  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('Hostname could not be resolved.');
  }
  for (const rec of records) {
    if (isPrivateIpAddress(rec.address)) {
      throw new Error('Resolved address points to a private or internal network.');
    }
  }
  return check.url;
}

async function safePublicFetch(
  initialUrl: string,
  headers: Record<string, string>,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<{ response: globalThis.Response; finalUrl: string }> {
  let currentUrl = await assertPublicDnsHost(initialUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(currentUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    const isRedirect =
      response.status >= 300 && response.status < 400 && response.headers.has('location');
    if (!isRedirect) {
      return { response, finalUrl: currentUrl };
    }

    if (hop === MAX_REDIRECTS) {
      throw new Error('Too many redirects.');
    }

    const location = response.headers.get('location') || '';
    const nextUrl = new URL(location, currentUrl).toString();
    currentUrl = await assertPublicDnsHost(nextUrl);
  }

  throw new Error('Redirect validation failed.');
}

async function readResponseTextCapped(
  response: globalThis.Response,
  maxBytes = MAX_BROWSE_BYTES
): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, maxBytes);
  }
  const reader = response.body.getReader();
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

function maybeConvertGithubBlobToRaw(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.toLowerCase() !== 'github.com') return rawUrl;
    const match = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/);
    if (!match) return rawUrl;
    const [, owner, repo, branch, filePath] = match;
    return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
  } catch {
    return rawUrl;
  }
}

// ---------------------------------------------------------------------------
// Live Search Source Adapters (Zero-Key Public APIs + Optional Env/User Keys)
// ---------------------------------------------------------------------------

async function searchGithub(query: string, limit: number): Promise<SearchSource[]> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': USER_AGENT,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = (process.env.GITHUB_TOKEN || '').trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const wantsIssues = /\b(issue|bug|error|exception|crash|fix|pr|pull request)\b/i.test(query);
  const reposUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(
    query
  )}&sort=stars&order=desc&per_page=${limit}`;

  const requests: Array<Promise<SearchSource[]>> = [
    (async () => {
      const res = await fetch(reposUrl, {
        headers,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
      const json = (await res.json()) as {
        items?: Array<{
          full_name?: string;
          html_url?: string;
          description?: string;
          stargazers_count?: number;
          language?: string;
          updated_at?: string;
        }>;
      };
      return (json.items || [])
        .slice(0, limit)
        .map((repo): SearchSource | null => {
          const safeUrl = sanitizeExternalHref(repo.html_url);
          if (!safeUrl || !repo.full_name) return null;
          const stars = formatCompactCount(repo.stargazers_count);
          const metaParts = [
            stars ? `★ ${stars}` : '',
            repo.language || '',
          ].filter(Boolean);
          return {
            title: repo.full_name,
            url: safeUrl,
            snippet: repo.description || 'GitHub repository',
            source: 'github',
            meta: metaParts.join(' · ') || undefined,
          };
        })
        .filter((x): x is SearchSource => x !== null);
    })(),
  ];

  if (wantsIssues) {
    const issueLimit = Math.min(3, limit);
    const issuesUrl = `https://api.github.com/search/issues?q=${encodeURIComponent(
      query
    )}&per_page=${issueLimit}`;
    requests.push(
      (async () => {
        const res = await fetch(issuesUrl, {
          headers,
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) return [];
        const json = (await res.json()) as {
          items?: Array<{
            title?: string;
            html_url?: string;
            body?: string;
            state?: string;
            comments?: number;
          }>;
        };
        return (json.items || [])
          .slice(0, issueLimit)
          .map((item): SearchSource | null => {
            const safeUrl = sanitizeExternalHref(item.html_url);
            if (!safeUrl || !item.title) return null;
            return {
              title: item.title,
              url: safeUrl,
              snippet: (item.body || '').replace(/\s+/g, ' ').slice(0, 260),
              source: 'github',
              meta: `issue · ${item.state || 'open'}`,
            };
          })
          .filter((x): x is SearchSource => x !== null);
      })()
    );
  }

  const settled = await Promise.allSettled(requests);
  const combined: SearchSource[] = [];
  let firstError: Error | null = null;
  for (const s of settled) {
    if (s.status === 'fulfilled') combined.push(...s.value);
    else if (!firstError) firstError = s.reason instanceof Error ? s.reason : new Error('GitHub search failed');
  }
  if (combined.length === 0 && firstError) throw firstError;
  return combined.slice(0, limit);
}

async function searchHuggingFace(query: string, limit: number): Promise<SearchSource[]> {
  const headers = { Accept: 'application/json', 'User-Agent': USER_AGENT };
  const wantsDataset = /\bdataset[s]?\b/i.test(query);
  const wantsSpace = /\bspace[s]?|demo\b/i.test(query);

  const endpointKind = wantsDataset ? 'datasets' : wantsSpace ? 'spaces' : 'models';
  const url = `https://huggingface.co/api/${endpointKind}?search=${encodeURIComponent(
    query
  )}&sort=downloads&direction=-1&limit=${limit}`;

  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Hugging Face API HTTP ${res.status}`);

  const items = (await res.json()) as Array<{
    id?: string;
    modelId?: string;
    downloads?: number;
    likes?: number;
    pipeline_tag?: string;
    library_name?: string;
  }>;

  const prefix = endpointKind === 'datasets' ? 'datasets/' : endpointKind === 'spaces' ? 'spaces/' : '';
  return (Array.isArray(items) ? items : [])
    .slice(0, limit)
    .map((item): SearchSource | null => {
      const id = (item.id || item.modelId || '').trim();
      if (!id) return null;
      const safeUrl = sanitizeExternalHref(`https://huggingface.co/${prefix}${id}`);
      if (!safeUrl) return null;
      const metaParts = [
        item.pipeline_tag || '',
        typeof item.downloads === 'number' ? `↓ ${formatCompactCount(item.downloads)}` : '',
        typeof item.likes === 'number' ? `♥ ${formatCompactCount(item.likes)}` : '',
      ].filter(Boolean);
      const snippetParts = [
        endpointKind === 'datasets' ? 'Hugging Face dataset' : endpointKind === 'spaces' ? 'Hugging Face Space' : 'Hugging Face model',
        item.library_name ? `(${item.library_name})` : '',
        item.pipeline_tag ? `for ${item.pipeline_tag}` : '',
      ].filter(Boolean);
      return {
        title: id,
        url: safeUrl,
        snippet: snippetParts.join(' '),
        source: 'huggingface',
        meta: metaParts.join(' · ') || undefined,
      };
    })
    .filter((x): x is SearchSource => x !== null);
}

async function searchWikipedia(query: string, limit: number): Promise<SearchSource[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query
  )}&srlimit=${limit}&format=json&utf8=1`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Wikipedia API HTTP ${res.status}`);

  const json = (await res.json()) as {
    query?: {
      search?: Array<{ title?: string; snippet?: string; pageid?: number }>;
    };
  };

  return (json.query?.search || [])
    .slice(0, limit)
    .map((entry): SearchSource | null => {
      const title = (entry.title || '').trim();
      if (!title) return null;
      const slug = encodeURIComponent(title.replace(/\s+/g, '_'));
      const safeUrl = sanitizeExternalHref(`https://en.wikipedia.org/wiki/${slug}`);
      if (!safeUrl) return null;
      const cleanSnippet = stripHtmlToReadableText(entry.snippet || '', 300).replace(/\s+/g, ' ');
      return {
        title,
        url: safeUrl,
        snippet: cleanSnippet,
        source: 'wikipedia',
        meta: 'Wikipedia',
      };
    })
    .filter((x): x is SearchSource => x !== null);
}

async function searchReddit(query: string, limit: number): Promise<SearchSource[]> {
  try {
    const url = `https://www.reddit.com/search.json?q=${encodeURIComponent(
      query
    )}&sort=relevance&t=all&limit=${limit}&raw_json=1`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        data?: {
          children?: Array<{
            data?: {
              title?: string;
              permalink?: string;
              selftext?: string;
              subreddit_name_prefixed?: string;
              score?: number;
              num_comments?: number;
            };
          }>;
        };
      };

      const mapped = (json.data?.children || [])
        .slice(0, limit)
        .map((child): SearchSource | null => {
          const d = child.data;
          if (!d?.title || !d.permalink) return null;
          const safeUrl = sanitizeExternalHref(`https://www.reddit.com${d.permalink}`);
          if (!safeUrl) return null;
          const metaParts = [
            d.subreddit_name_prefixed || '',
            typeof d.score === 'number' ? `▲ ${formatCompactCount(d.score)}` : '',
            typeof d.num_comments === 'number' ? `${formatCompactCount(d.num_comments)} comments` : '',
          ].filter(Boolean);
          const snippet = (d.selftext || '').replace(/\s+/g, ' ').trim().slice(0, 280);
          return {
            title: d.title.trim(),
            url: safeUrl,
            snippet: snippet || `Discussion in ${d.subreddit_name_prefixed || 'Reddit'}`,
            source: 'reddit',
            meta: metaParts.join(' · ') || undefined,
          };
        })
        .filter((x): x is SearchSource => x !== null);
      if (mapped.length > 0) return mapped;
    }
  } catch {
    // Fall through to site:reddit.com fallback
  }

  // Resilient fallback when Reddit blocks datacenter JSON requests (HTTP 403/429)
  const webFallback = await searchDuckDuckGoZeroKey(`reddit ${query}`, Math.max(limit * 2, 8));
  return webFallback
    .filter((item) => {
      try {
        return new URL(item.url).hostname.toLowerCase().includes('reddit.com');
      } catch {
        return false;
      }
    })
    .slice(0, limit)
    .map((item) => {
      const subMatch = item.url.match(/\/r\/([^/]+)/i);
      return {
        ...item,
        source: 'reddit' as const,
        meta: subMatch ? `r/${subMatch[1]}` : 'Reddit',
      };
    });
}

function decodeDuckDuckGoTarget(rawHref: string): string | null {
  try {
    const unescaped = rawHref.replace(/&amp;/gi, '&').trim();
    const normalized = unescaped.startsWith('//') ? `https:${unescaped}` : unescaped;
    const parsed = new URL(normalized, 'https://duckduckgo.com');
    const uddg = parsed.searchParams.get('uddg');
    const target = uddg ? uddg : parsed.toString();
    const safe = isSafePublicHttpUrl(target);
    return safe.ok ? safe.url : null;
  } catch {
    return null;
  }
}

function cleanPlatformQuery(query: string, source: ConcreteSearchSource): string {
  let cleaned = query.trim();
  if (source === 'github' || source === 'huggingface') {
    cleaned = cleaned
      .replace(/\b(on\s+)?(github|hugging\s*face|huggingface|hf\.co|reddit|wikipedia)\b/gi, ' ')
      .replace(/\b(best|top|latest|repo|repos|repository|repositories|discussion|discussions)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } else if (source === 'reddit') {
    cleaned = cleaned
      .replace(/\b(on\s+)?reddit\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } else if (source === 'wikipedia') {
    cleaned = cleaned
      .replace(/\b(on\s+)?wikipedia|wiki\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return cleaned.length >= 2 ? cleaned : query.trim();
}

async function searchDuckDuckGoZeroKey(query: string, limit: number): Promise<SearchSource[]> {
  const ddgHeaders = {
    'User-Agent':
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml',
    'Accept-Language': 'en-US,en;q=0.9',
  };

  const results: SearchSource[] = [];

  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: ddgHeaders,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.ok) {
      const html = await readResponseTextCapped(res, 700_000);
      const anchorRegex = /<a\b([^>]*\bresult__a\b[^>]*)>([\s\S]*?)<\/a>([\s\S]*?)(?=<a\b[^>]*\bresult__a\b|$)/gi;
      let match: RegExpExecArray | null;
      while ((match = anchorRegex.exec(html)) !== null && results.length < limit) {
        const attrs = match[1];
        const titleHtml = match[2];
        const tailHtml = match[3] || '';
        const hrefMatch = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i);
        if (!hrefMatch) continue;
        const targetUrl = decodeDuckDuckGoTarget(hrefMatch[1]);
        if (!targetUrl) continue;
        const title = stripHtmlToReadableText(titleHtml, 180).replace(/\s+/g, ' ').trim();
        const snippetMatch = tailHtml.match(
          /class\s*=\s*["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div)>/i
        );
        const snippet = snippetMatch
          ? stripHtmlToReadableText(snippetMatch[1], 320).replace(/\s+/g, ' ').trim()
          : '';
        if (!title) continue;
        let hostLabel = '';
        try {
          hostLabel = new URL(targetUrl).hostname.replace(/^www\./, '');
        } catch {
          hostLabel = '';
        }
        results.push({
          title,
          url: targetUrl,
          snippet,
          source: 'web',
          meta: hostLabel || undefined,
        });
      }
    }
  } catch {
    // Fall through to DuckDuckGo Lite
  }

  if (results.length > 0) return results;

  // Secondary zero-key fallback: DuckDuckGo Lite
  const liteUrl = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
  const liteRes = await fetch(liteUrl, {
    headers: ddgHeaders,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!liteRes.ok) throw new Error(`DuckDuckGo Lite HTTP ${liteRes.status}`);
  const liteHtml = await readResponseTextCapped(liteRes, 500_000);
  const liteRegex = /<a\b([^>]*\bresult-link\b[^>]*)>([\s\S]*?)<\/a>([\s\S]*?)(?=<a\b[^>]*\bresult-link\b|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = liteRegex.exec(liteHtml)) !== null && results.length < limit) {
    const attrs = match[1];
    const titleHtml = match[2];
    const tailHtml = match[3] || '';
    const hrefMatch = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    const targetUrl = decodeDuckDuckGoTarget(hrefMatch[1]);
    if (!targetUrl) continue;
    const title = stripHtmlToReadableText(titleHtml, 180).replace(/\s+/g, ' ').trim();
    const snippetMatch = tailHtml.match(/class\s*=\s*["'][^"']*result-snippet[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
    const snippet = snippetMatch
      ? stripHtmlToReadableText(snippetMatch[1], 320).replace(/\s+/g, ' ').trim()
      : '';
    if (!title) continue;
    let hostLabel = '';
    try {
      hostLabel = new URL(targetUrl).hostname.replace(/^www\./, '');
    } catch {
      hostLabel = '';
    }
    results.push({
      title,
      url: targetUrl,
      snippet,
      source: 'web',
      meta: hostLabel || undefined,
    });
  }

  return results;
}

async function searchGeneralWeb(
  query: string,
  limit: number,
  options?: { provider?: 'tavily' | 'serper'; apiKey?: string }
): Promise<SearchSource[]> {
  const envTavily = (process.env.TAVILY_API_KEY || '').trim();
  const envSerper = (process.env.SERPER_API_KEY || '').trim();

  const tavilyKey =
    options?.provider === 'tavily' && options.apiKey?.trim()
      ? options.apiKey.trim()
      : envTavily;
  const serperKey =
    options?.provider === 'serper' && options.apiKey?.trim()
      ? options.apiKey.trim()
      : envSerper;

  if (tavilyKey) {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: tavilyKey,
        query,
        max_results: limit,
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        results?: Array<{ title?: string; url?: string; content?: string }>;
      };
      const items = (json.results || [])
        .slice(0, limit)
        .map((r): SearchSource | null => {
          const safeUrl = sanitizeExternalHref(r.url);
          if (!safeUrl) return null;
          return {
            title: r.title || safeUrl,
            url: safeUrl,
            snippet: r.content || '',
            source: 'web',
            meta: new URL(safeUrl).hostname.replace(/^www\./, ''),
          };
        })
        .filter((x): x is SearchSource => x !== null);
      if (items.length > 0) return items;
    }
  }

  if (serperKey) {
    const res = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-KEY': serperKey,
      },
      body: JSON.stringify({ q: query, num: limit }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        organic?: Array<{ title?: string; link?: string; snippet?: string }>;
      };
      const items = (json.organic || [])
        .slice(0, limit)
        .map((r): SearchSource | null => {
          const safeUrl = sanitizeExternalHref(r.link);
          if (!safeUrl) return null;
          return {
            title: r.title || safeUrl,
            url: safeUrl,
            snippet: r.snippet || '',
            source: 'web',
            meta: new URL(safeUrl).hostname.replace(/^www\./, ''),
          };
        })
        .filter((x): x is SearchSource => x !== null);
      if (items.length > 0) return items;
    }
  }

  // Zero-key general web fallback
  return searchDuckDuckGoZeroKey(query, limit);
}

// ---------------------------------------------------------------------------
// Express App & API Routes
// ---------------------------------------------------------------------------

const app = express();
app.use(express.json({ limit: '64kb' }));

async function handleSearchRequest(req: Request, res: Response): Promise<void> {
  const input = req.method === 'POST' ? (req.body ?? {}) : req.query;
  const query = String(input.q ?? input.query ?? '').trim();
  if (!query) {
    res.status(400).json({ ok: false, query: '', sources: [], error: 'Query parameter "q" is required.' });
    return;
  }
  if (query.length > 300) {
    res.status(400).json({ ok: false, query: query.slice(0, 300), sources: [], error: 'Query is too long (max 300 chars).' });
    return;
  }

  const requestedSource = normalizeSourceParam(input.source);
  const limit = clampLimit(input.limit);
  const sourcesQueried = resolveSourcesToQuery(query, requestedSource);

  // Optional user-supplied search key for Tavily/Serper (never cached across keys)
  const userProvider =
    input.searchProvider === 'tavily' || input.searchProvider === 'serper'
      ? input.searchProvider
      : undefined;
  const userApiKey =
    typeof input.searchApiKey === 'string' && input.searchApiKey.trim().length <= 200
      ? input.searchApiKey.trim()
      : undefined;

  const cacheKey = `${sourcesQueried.slice().sort().join(',')}|${limit}|${query.toLowerCase()}`;
  if (!userApiKey) {
    const cached = searchCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }
  }

  const perSourceLimit = sourcesQueried.length > 2 ? Math.min(3, limit) : limit;
  const settled = await Promise.allSettled(
    sourcesQueried.map((src) => {
      const targetQuery = cleanPlatformQuery(query, src);
      if (src === 'github') return searchGithub(targetQuery, perSourceLimit);
      if (src === 'huggingface') return searchHuggingFace(targetQuery, perSourceLimit);
      if (src === 'wikipedia') return searchWikipedia(targetQuery, perSourceLimit);
      if (src === 'reddit') return searchReddit(targetQuery, perSourceLimit);
      return searchGeneralWeb(query, perSourceLimit, {
        provider: userProvider,
        apiKey: userApiKey,
      });
    })
  );

  const collected: SearchSource[] = [];
  const warnings: string[] = [];

  settled.forEach((outcome, idx) => {
    const srcName = sourcesQueried[idx];
    if (outcome.status === 'fulfilled') {
      collected.push(...outcome.value);
    } else {
      const msg = outcome.reason instanceof Error ? outcome.reason.message : 'Source error';
      warnings.push(`${srcName}: ${msg}`);
    }
  });

  const maxTotal = sourcesQueried.length === 1 ? limit : Math.min(10, Math.max(5, limit * 2));
  const uniqueSources = mergeUniqueSources(collected).slice(0, maxTotal);

  const payload: LiveSearchResponse = {
    ok: true,
    query,
    sources: uniqueSources,
    sourcesQueried,
    warnings: warnings.length > 0 ? warnings : undefined,
  };

  if (!userApiKey && uniqueSources.length > 0) {
    searchCache.set(cacheKey, payload);
  }

  res.json(payload);
}

async function handleBrowseRequest(req: Request, res: Response): Promise<void> {
  const input = req.method === 'POST' ? (req.body ?? {}) : req.query;
  const rawUrl = String(input.url ?? '').trim();

  const initialCheck = isSafePublicHttpUrl(rawUrl);
  if (!initialCheck.ok) {
    res.status(400).json({ ok: false, url: rawUrl, content: '', error: initialCheck.error });
    return;
  }

  const normalizedUrl = maybeConvertGithubBlobToRaw(initialCheck.url);
  const cached = browseCache.get(normalizedUrl);
  if (cached) {
    res.json({ ...cached, cached: true });
    return;
  }

  let finalUrl = normalizedUrl;
  let title: string | undefined;
  let content = '';
  let via: 'direct' | 'jina' = 'direct';

  try {
    const { response, finalUrl: resolvedUrl } = await safePublicFetch(normalizedUrl, {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,text/plain,text/markdown,application/json;q=0.9,*/*;q=0.5',
    });
    finalUrl = resolvedUrl;

    if (response.ok) {
      const ct = (response.headers.get('content-type') || '').toLowerCase();
      if (
        ct.includes('image/') ||
        ct.includes('audio/') ||
        ct.includes('video/') ||
        ct.includes('application/pdf') ||
        ct.includes('application/octet-stream')
      ) {
        res.status(415).json({
          ok: false,
          url: finalUrl,
          content: '',
          error: `Unsupported binary content type (${ct.split(';')[0]}).`,
        });
        return;
      }

      const body = await readResponseTextCapped(response, MAX_BROWSE_BYTES);
      if (ct.includes('text/html') || /<!doctype html|<html\b/i.test(body.slice(0, 500))) {
        title = extractHtmlTitle(body);
        content = stripHtmlToReadableText(body, MAX_BROWSE_CHARS + 400);
      } else {
        content = body.trim();
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to fetch URL.';
    if (/private|loopback|local|hostname|credential|only http|numeric ip|redirect/i.test(message)) {
      res.status(400).json({ ok: false, url: rawUrl, content: '', error: message });
      return;
    }
  }

  // Fallback to r.jina.ai reader only for JS-heavy pages where direct extraction returned very little text
  if (content.length < 180) {
    try {
      await assertPublicDnsHost(initialCheck.url);
      const jinaRes = await fetch(`https://r.jina.ai/${initialCheck.url}`, {
        headers: { Accept: 'text/plain, text/markdown', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (jinaRes.ok) {
        const jinaText = (await readResponseTextCapped(jinaRes, 250_000)).trim();
        if (jinaText.length > content.length) {
          content = jinaText;
          via = 'jina';
          finalUrl = initialCheck.url;
        }
      }
    } catch {
      // Keep whatever direct fetch returned
    }
  }

  if (!content) {
    res.status(502).json({
      ok: false,
      url: finalUrl,
      content: '',
      error: 'Could not extract readable text from this page.',
    });
    return;
  }

  const truncated = content.length > MAX_BROWSE_CHARS;
  const trimmedContent = truncated
    ? `${content.slice(0, MAX_BROWSE_CHARS).trimEnd()}\n\n[...truncated at ${MAX_BROWSE_CHARS} characters]`
    : content;

  const payload: BrowsePageResponse = {
    ok: true,
    url: finalUrl,
    title,
    content: trimmedContent,
    truncated,
    via,
  };

  browseCache.set(normalizedUrl, payload);
  res.json(payload);
}

app.get('/api/search', (req, res) => {
  void handleSearchRequest(req, res).catch(() => {
    res.status(500).json({ ok: false, query: '', sources: [], error: 'Live search failed.' });
  });
});

app.post('/api/search', (req, res) => {
  void handleSearchRequest(req, res).catch(() => {
    res.status(500).json({ ok: false, query: '', sources: [], error: 'Live search failed.' });
  });
});

app.get('/api/browse', (req, res) => {
  void handleBrowseRequest(req, res).catch(() => {
    res.status(500).json({ ok: false, url: '', content: '', error: 'Failed to read page.' });
  });
});

app.post('/api/browse', (req, res) => {
  void handleBrowseRequest(req, res).catch(() => {
    res.status(500).json({ ok: false, url: '', content: '', error: 'Failed to read page.' });
  });
});

app.get('/api/web-search', (_req, res) => {
  res.status(200).json({
    ok: true,
    hasTavily: Boolean((process.env.TAVILY_API_KEY || '').trim()),
    hasGithub: Boolean((process.env.GITHUB_TOKEN || '').trim()),
  });
});

app.post('/api/web-search', (req, res) => {
  void handleWebSearchAction((req.body ?? {}) as WebSearchRequestBody)
    .then((result) => {
      res.status(result.status).json(result.body);
    })
    .catch(() => {
      res.status(500).json({ ok: false, action: 'unknown', error: 'Web search failed.' });
    });
});

async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lumina server listening on http://localhost:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

void startServer();
