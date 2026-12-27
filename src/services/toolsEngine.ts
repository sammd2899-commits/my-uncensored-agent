import type { ToolId, ToolSettings } from '../types';
import { evaluateSafeExpression } from '../utils/safeMath';
import {
  isSafePublicHttpUrl,
  mergeUniqueSources,
  sanitizeExternalHref,
  type BrowsePageResponse,
  type LiveSearchResponse,
  type SearchSource,
  type SearchSourceType,
} from '../utils/liveSearchUtils';

export interface OpenAiToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export const TOOL_METADATA: Record<
  ToolId,
  { name: string; fnName: string; description: string }
> = {
  calculator: {
    name: 'Calculator',
    fnName: 'calculator',
    description: 'Safely evaluate math and numerical expressions',
  },
  datetime: {
    name: 'Date & Time',
    fnName: 'get_current_datetime',
    description: 'Get current local date, time, and timezone',
  },
  url_reader: {
    name: 'URL Reader',
    fnName: 'read_webpage',
    description: 'Fetch clean readable text from any public webpage or GitHub file',
  },
  web_search: {
    name: 'Live Multi-Source Search',
    fnName: 'web_search',
    description: 'Search GitHub, Hugging Face, Wikipedia, Reddit, and the live web with no API key required',
  },
};

export function hasConfiguredSearchKey(toolSettings: ToolSettings): boolean {
  if (toolSettings.searchProvider === 'tavily') {
    return Boolean(toolSettings.tavilyApiKey.trim());
  }
  return Boolean(toolSettings.serperApiKey.trim());
}

/**
 * Builds the OpenAI-compatible `tools` schema.
 * When `liveSearchActive` is true, always exposes the full multi-source search
 * and URL reader suite (zero API key required via `/api/search` & `/api/browse`).
 */
export function buildOpenAiToolsSchema(
  toolSettings: ToolSettings,
  options?: { liveSearchActive?: boolean }
): OpenAiToolDefinition[] {
  const tools: OpenAiToolDefinition[] = [];
  const enableLiveSearch = Boolean(options?.liveSearchActive || toolSettings.enabledTools.web_search);
  const enableUrlReader = Boolean(options?.liveSearchActive || toolSettings.enabledTools.url_reader);

  if (toolSettings.enabledTools.calculator) {
    tools.push({
      type: 'function',
      function: {
        name: 'calculator',
        description:
          'Evaluate a mathematical expression accurately. Supports +, -, *, /, %, ^, parentheses, PI, E, sqrt, pow, abs, round, floor, ceil, sin, cos, tan, log, log10, min, max, sum, avg.',
        parameters: {
          type: 'object',
          properties: {
            expression: {
              type: 'string',
              description: 'Mathematical expression to evaluate, e.g. "(128 * 42) + sqrt(144)"',
            },
          },
          required: ['expression'],
        },
      },
    });
  }

  if (toolSettings.enabledTools.datetime) {
    tools.push({
      type: 'function',
      function: {
        name: 'get_current_datetime',
        description: 'Return the current local date, time, day of week, UTC timestamp, and timezone.',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    });
  }

  if (enableLiveSearch) {
    tools.push(
      {
        type: 'function',
        function: {
          name: 'search_github',
          description:
            'Search live GitHub repositories (and issues when troubleshooting bugs/errors). Returns verified exact URLs, descriptions, stars, and primary language.',
          parameters: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description: 'Concise GitHub search query, e.g. "llama.cpp qwen4" or "react markdown viewer"',
              },
            },
            required: ['query'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'search_huggingface',
          description:
            'Search Hugging Face models, datasets, or Spaces by keyword. Returns verified exact huggingface.co URLs, downloads, and likes.',
          parameters: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description: 'Model, dataset, or Space search query, e.g. "qwen 35b gguf"',
              },
            },
            required: ['query'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'search_wikipedia',
          description: 'Search English Wikipedia articles and return verified exact URLs and summaries.',
          parameters: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description: 'Topic or entity to look up on Wikipedia.',
              },
            },
            required: ['query'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'search_reddit',
          description: 'Search live Reddit discussions and community feedback. Returns verified exact reddit.com URLs.',
          parameters: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description: 'Topic or question to search on Reddit.',
              },
            },
            required: ['query'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'web_search',
          description:
            'Search the live web (and optionally GitHub, Hugging Face, Wikipedia, or Reddit). Returns verified exact URLs and snippets.',
          parameters: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description: 'Concise search query.',
              },
            },
            required: ['query'],
          },
        },
      }
    );
  }

  if (enableUrlReader) {
    tools.push({
      type: 'function',
      function: {
        name: 'read_webpage',
        description:
          'Fetch and extract clean readable text from a public HTTP/HTTPS URL (automatically reads raw content for GitHub blob/README URLs).',
        parameters: {
          type: 'object',
          properties: {
            url: {
              type: 'string',
              description: 'Public https:// or http:// URL to read.',
            },
          },
          required: ['url'],
        },
      },
    });
  }

  return tools;
}

/**
 * Calls the lightweight server proxy `/api/search` (with direct public API fallback only
 * if running purely static without server.ts).
 */
export async function runLiveSearch(params: {
  query: string;
  source?: SearchSourceType;
  limit?: number;
  toolSettings?: ToolSettings;
  signal?: AbortSignal;
}): Promise<LiveSearchResponse> {
  const query = params.query.trim();
  const source: SearchSourceType = params.source ?? 'auto';
  const limit = params.limit ?? 5;

  if (!query) {
    return { ok: false, query: '', sources: [], error: 'Missing search query.' };
  }

  const userProvider = params.toolSettings?.searchProvider;
  const userApiKey =
    userProvider === 'tavily'
      ? params.toolSettings?.tavilyApiKey?.trim()
      : params.toolSettings?.serperApiKey?.trim();

  try {
    const res = await fetch('/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        source,
        limit,
        ...(userApiKey ? { searchProvider: userProvider, searchApiKey: userApiKey } : {}),
      }),
      signal: params.signal,
    });

    if (res.ok) {
      const json = (await res.json()) as LiveSearchResponse;
      return {
        ...json,
        sources: mergeUniqueSources(json.sources),
      };
    }

    const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
    if (res.status !== 404 && res.status !== 405) {
      return {
        ok: false,
        query,
        sources: [],
        error: errJson?.error || `Live search failed (HTTP ${res.status}).`,
      };
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    // Fall through to CORS-friendly public API fallback if proxy isn't reachable
  }

  return fallbackPublicApiSearch(query, source, limit, params.signal);
}

async function fallbackPublicApiSearch(
  query: string,
  source: SearchSourceType,
  limit: number,
  signal?: AbortSignal
): Promise<LiveSearchResponse> {
  const isGithubQuery =
    source === 'github' ||
    /\b(github|repo|repos|repository|repositories|package|packages|open[- ]source|cve|exploit|poc)\b/i.test(
      query
    );
  const picked =
    source === 'auto' || source === 'all'
      ? (isGithubQuery ? (['github', 'wikipedia'] as const) : (['wikipedia'] as const))
      : source === 'github'
        ? (['github'] as const)
        : (['wikipedia'] as const);

  const collected: SearchSource[] = [];
  for (const src of picked) {
    try {
      if (src === 'github') {
        const res = await fetch(
          `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&per_page=${limit}`,
          { headers: { Accept: 'application/vnd.github+json' }, signal }
        );
        if (res.ok) {
          const json = (await res.json()) as {
            items?: Array<{ full_name?: string; html_url?: string; description?: string; stargazers_count?: number }>;
          };
          for (const item of (json.items || []).slice(0, limit)) {
            const safeUrl = sanitizeExternalHref(item.html_url);
            if (!safeUrl || !item.full_name) continue;
            collected.push({
              title: item.full_name,
              url: safeUrl,
              snippet: item.description || 'GitHub repository',
              source: 'github',
              meta: typeof item.stargazers_count === 'number' ? `★ ${item.stargazers_count}` : undefined,
            });
          }
        }
      } else if (src === 'wikipedia') {
        const res = await fetch(
          `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json&origin=*`,
          { signal }
        );
        if (res.ok) {
          const json = (await res.json()) as {
            query?: { search?: Array<{ title?: string; snippet?: string }> };
          };
          for (const item of (json.query?.search || []).slice(0, limit)) {
            if (!item.title) continue;
            const safeUrl = sanitizeExternalHref(
              `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, '_'))}`
            );
            if (!safeUrl) continue;
            collected.push({
              title: item.title,
              url: safeUrl,
              snippet: (item.snippet || '').replace(/<[^>]+>/g, ''),
              source: 'wikipedia',
              meta: 'Wikipedia',
            });
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
    }
  }

  return {
    ok: collected.length > 0,
    query,
    sources: mergeUniqueSources(collected),
    error: collected.length === 0 ? 'Live search proxy unavailable and fallback returned no results.' : undefined,
  };
}

/**
 * Fetches clean readable page text via `/api/browse` (SSRF-protected server proxy),
 * falling back to `r.jina.ai` only if the proxy endpoint isn't present.
 */
export async function browseUrlViaProxy(
  rawUrl: string,
  signal?: AbortSignal
): Promise<BrowsePageResponse> {
  const check = isSafePublicHttpUrl(rawUrl);
  if (!check.ok) {
    return { ok: false, url: rawUrl, content: '', error: check.error };
  }

  try {
    const res = await fetch('/api/browse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: check.url }),
      signal,
    });
    if (res.ok) {
      return (await res.json()) as BrowsePageResponse;
    }
    const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
    if (res.status !== 404 && res.status !== 405) {
      return {
        ok: false,
        url: check.url,
        content: '',
        error: errJson?.error || `Failed to read webpage (HTTP ${res.status}).`,
      };
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
  }

  // Fallback for static-only hosts without server.ts
  const readerUrl = `https://r.jina.ai/${check.url}`;
  const res = await fetch(readerUrl, {
    method: 'GET',
    headers: { Accept: 'text/plain, text/markdown' },
    signal,
  });
  if (!res.ok) {
    return { ok: false, url: check.url, content: '', error: `Failed to read webpage (HTTP ${res.status}).` };
  }
  const text = (await res.text()).trim();
  const capped = text.length > 5500 ? `${text.slice(0, 5500)}\n\n[...truncated]` : text;
  return {
    ok: true,
    url: check.url,
    content: capped || 'Page returned empty content.',
    truncated: text.length > 5500,
    via: 'jina',
  };
}

export interface ToolExecutionResult {
  ok: boolean;
  output: string;
  sources?: SearchSource[];
}

export async function executeClientTool(
  name: string,
  rawArgs: string,
  toolSettings: ToolSettings,
  signal?: AbortSignal
): Promise<ToolExecutionResult> {
  let args: Record<string, unknown> = {};
  try {
    args = rawArgs.trim() ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    args = {};
  }

  try {
    if (name === 'calculator') {
      const expr = String(args.expression ?? '');
      const result = evaluateSafeExpression(expr);
      return { ok: true, output: JSON.stringify({ expression: expr, result }) };
    }

    if (name === 'get_current_datetime') {
      const now = new Date();
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      return {
        ok: true,
        output: JSON.stringify({
          localString: now.toLocaleString(),
          iso: now.toISOString(),
          timezone: tz,
          dayOfWeek: now.toLocaleDateString(undefined, { weekday: 'long' }),
        }),
      };
    }

    if (name === 'read_webpage' || name === 'open_url') {
      const res = await browseUrlViaProxy(String(args.url ?? ''), signal);
      if (!res.ok) {
        return { ok: false, output: res.error || 'Failed to read webpage.' };
      }
      const lowerUrl = res.url.toLowerCase();
      const sourceKind: SearchSource['source'] = lowerUrl.includes('github.com')
        ? 'github'
        : lowerUrl.includes('huggingface.co')
          ? 'huggingface'
          : lowerUrl.includes('wikipedia.org')
            ? 'wikipedia'
            : lowerUrl.includes('reddit.com')
              ? 'reddit'
              : 'web';
      const sources: SearchSource[] = [
        {
          title: res.title || res.url,
          url: res.url,
          snippet: '',
          source: sourceKind,
        },
      ];
      return {
        ok: true,
        sources,
        output: JSON.stringify({
          url: res.url,
          title: res.title,
          content: res.content,
          note: 'Cite ONLY this exact verified URL.',
        }),
      };
    }

    const searchToolSourceMap: Record<string, SearchSourceType> = {
      search_github: 'github',
      search_huggingface: 'huggingface',
      search_wikipedia: 'wikipedia',
      search_reddit: 'reddit',
      web_search: 'auto',
    };

    if (name in searchToolSourceMap) {
      const query = String(args.query ?? '').trim();
      if (!query) return { ok: false, output: 'Missing search query.' };
      const targetSource = searchToolSourceMap[name];
      const res = await runLiveSearch({
        query,
        source: targetSource,
        limit: 5,
        toolSettings,
        signal,
      });
      if (!res.ok) {
        return { ok: false, output: res.error || 'Live search returned no results.' };
      }
      return {
        ok: true,
        sources: res.sources,
        output: JSON.stringify({
          query: res.query,
          sources: res.sources,
          citationRule:
            'Cite ONLY exact URLs present in the sources array above. Never guess, shorten, or fabricate a URL.',
        }),
      };
    }

    return { ok: false, output: `Unknown tool: ${name}` };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return {
      ok: false,
      output: err instanceof Error ? err.message : 'Tool execution error.',
    };
  }
}

export interface UnifiedWebSearchResult {
  ok: boolean;
  provider?: string;
  url?: string;
  title?: string;
  content?: string;
  results?: Array<{
    title?: string;
    name?: string;
    full_name?: string;
    url: string;
    snippet?: string;
    description?: string;
    stars?: number;
    language?: string | null;
    updated_at?: string;
  }>;
  issues?: Array<{
    title: string;
    url: string;
    state: string;
    snippet: string;
    updated_at: string;
  }>;
  error?: string;
}

/**
 * CORS-safe direct browser fallback when both `/api/web-search` and
 * `/.netlify/functions/web-search` are unreachable (never calls `s.jina.ai`).
 */
async function directCorsSafeSearchFallback(
  payload: {
    action: 'search' | 'read_url' | 'github';
    query?: string;
    maxResults?: number;
  },
  signal: AbortSignal
): Promise<UnifiedWebSearchResult | null> {
  const query = (payload.query || '').trim();
  const maxResults = Math.max(1, Math.min(10, Math.floor(payload.maxResults ?? 6)));
  if (!query || payload.action === 'read_url') return null;

  const isGithubQuery =
    payload.action === 'github' ||
    /\b(github|repo|repos|repository|repositories|package|packages|open[- ]source|cve|exploit|poc)\b/i.test(
      query
    );

  if (isGithubQuery) {
    const cleaned =
      query
        .replace(/\b(on\s+)?github\b/gi, ' ')
        .replace(/\b(best|top|latest|repo|repos|repository|repositories)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim() || query;
    const res = await fetch(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(cleaned)}&sort=stars&order=desc&per_page=${maxResults}`,
      { headers: { Accept: 'application/vnd.github+json' }, signal }
    );
    if (res.ok) {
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
      const results = (json.items || [])
        .slice(0, maxResults)
        .map((r) => {
          const safeUrl = sanitizeExternalHref(r.html_url);
          if (!safeUrl || !r.full_name) return null;
          return {
            name: r.name || r.full_name,
            full_name: r.full_name,
            title: r.full_name,
            url: safeUrl,
            description: (r.description || '').trim().slice(0, 320),
            snippet: (r.description || '').trim().slice(0, 320),
            stars: typeof r.stargazers_count === 'number' ? r.stargazers_count : 0,
            language: r.language ?? null,
            updated_at: r.updated_at || '',
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      return { ok: true, provider: 'github', results };
    }
  }

  if (payload.action === 'search') {
    const cleaned = query.replace(/\bsite:\S+/gi, ' ').replace(/\s+/g, ' ').trim() || query;
    const res = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleaned)}&srlimit=${maxResults}&format=json&origin=*`,
      { signal }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        query?: { search?: Array<{ title?: string; snippet?: string }> };
      };
      const results = (json.query?.search || [])
        .slice(0, maxResults)
        .map((item) => {
          if (!item.title) return null;
          const safeUrl = sanitizeExternalHref(
            `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, '_'))}`
          );
          if (!safeUrl) return null;
          return {
            title: item.title,
            url: safeUrl,
            snippet: (item.snippet || '').replace(/<[^>]+>/g, ''),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      return { ok: true, provider: 'wikipedia', results };
    }
  }

  return null;
}

/**
 * Calls the unified serverless endpoint (`POST /api/web-search`, falling back to
 * `POST /.netlify/functions/web-search` in Netlify production) with a strict 8s timeout.
 */
export async function callWebSearchEndpoint(
  payload: {
    action: 'search' | 'read_url' | 'github';
    query?: string;
    url?: string;
    maxResults?: number;
  },
  parentSignal?: AbortSignal
): Promise<UnifiedWebSearchResult> {
  const controller = new AbortController();
  let timedOut = false;

  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 8000);

  const endpoints = ['/api/web-search', '/.netlify/functions/web-search'];
  let lastError = 'Live web search unavailable.';

  try {
    for (const ep of endpoints) {
      try {
        const res = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        if (res.status === 404 || res.status === 405) {
          lastError = `Endpoint ${ep} not found`;
          continue;
        }
        const json = (await res.json().catch(() => null)) as UnifiedWebSearchResult | null;
        if (!res.ok || !json) {
          return {
            ok: false,
            error: json?.error || `Web search request failed (HTTP ${res.status}).`,
          };
        }
        return json;
      } catch (err) {
        if (parentSignal?.aborted) throw err;
        if (timedOut) {
          return { ok: false, error: 'Live web search timed out after 8s.' };
        }
        lastError = err instanceof Error ? err.message : 'Network error';
      }
    }

    // Proxy unreachable in browser -> CORS-safe GitHub / Wikipedia fallback (never s.jina.ai)
    try {
      const directFallback = await directCorsSafeSearchFallback(payload, controller.signal);
      if (directFallback) {
        return directFallback;
      }
    } catch (err) {
      if (parentSignal?.aborted) throw err;
    }

    return { ok: false, error: lastError };
  } finally {
    globalThis.clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

