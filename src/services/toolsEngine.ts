import type { ToolId, ToolSettings } from '../types';
import { evaluateSafeExpression } from '../utils/safeMath';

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
    description: 'Fetch clean markdown content from a public webpage via r.jina.ai',
  },
  web_search: {
    name: 'Web Search',
    fnName: 'web_search',
    description: 'Search the web using your optional Tavily or Serper API key',
  },
};

export function hasConfiguredSearchKey(toolSettings: ToolSettings): boolean {
  if (toolSettings.searchProvider === 'tavily') {
    return Boolean(toolSettings.tavilyApiKey.trim());
  }
  return Boolean(toolSettings.serperApiKey.trim());
}

export function buildOpenAiToolsSchema(toolSettings: ToolSettings): OpenAiToolDefinition[] {
  const tools: OpenAiToolDefinition[] = [];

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

  if (toolSettings.enabledTools.url_reader) {
    tools.push({
      type: 'function',
      function: {
        name: 'read_webpage',
        description: 'Fetch and extract clean readable markdown text from a public HTTP/HTTPS URL.',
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

  if (toolSettings.enabledTools.web_search && hasConfiguredSearchKey(toolSettings)) {
    tools.push({
      type: 'function',
      function: {
        name: 'web_search',
        description: 'Search the live web for recent facts, documentation, or news.',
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
    });
  }

  return tools;
}

function validatePublicHttpUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host.startsWith('169.254.')
  ) {
    throw new Error('Private or loopback network addresses cannot be fetched.');
  }
  return parsed.toString();
}

export async function executeClientTool(
  name: string,
  rawArgs: string,
  toolSettings: ToolSettings,
  signal?: AbortSignal
): Promise<{ ok: boolean; output: string }> {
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

    if (name === 'read_webpage') {
      const safeUrl = validatePublicHttpUrl(String(args.url ?? ''));
      const readerUrl = `https://r.jina.ai/${safeUrl}`;
      const res = await fetch(readerUrl, {
        method: 'GET',
        headers: { Accept: 'text/plain, text/markdown' },
        signal,
      });
      if (!res.ok) {
        return { ok: false, output: `Failed to read webpage (HTTP ${res.status}).` };
      }
      const text = await res.text();
      const trimmed =
        text.length > 8000
          ? `${text.slice(0, 8000)}\n\n[...truncated at 8000 characters]`
          : text;
      return { ok: true, output: trimmed || 'Page returned empty content.' };
    }

    if (name === 'web_search') {
      const query = String(args.query ?? '').trim();
      if (!query) return { ok: false, output: 'Missing search query.' };

      if (toolSettings.searchProvider === 'tavily') {
        const apiKey = toolSettings.tavilyApiKey.trim();
        if (!apiKey) {
          return { ok: false, output: 'Web Search skipped: no Tavily API key configured in Settings -> Tools & Keys.' };
        }
        const res = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: apiKey,
            query,
            max_results: 5,
            include_answer: true,
          }),
          signal,
        });
        if (!res.ok) {
          return { ok: false, output: `Tavily search failed (HTTP ${res.status}).` };
        }
        const json = (await res.json()) as {
          answer?: string;
          results?: Array<{ title?: string; url?: string; content?: string }>;
        };
        const snippets = (json.results || [])
          .slice(0, 5)
          .map((r, i) => `${i + 1}. ${r.title || 'Result'} (${r.url || ''})\n${r.content || ''}`)
          .join('\n\n');
        return {
          ok: true,
          output: [json.answer ? `Summary: ${json.answer}` : '', snippets]
            .filter(Boolean)
            .join('\n\n') || 'No results found.',
        };
      }

      // Serper.dev
      const serperKey = toolSettings.serperApiKey.trim();
      if (!serperKey) {
        return { ok: false, output: 'Web Search skipped: no Serper API key configured in Settings -> Tools & Keys.' };
      }
      const res = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-KEY': serperKey,
        },
        body: JSON.stringify({ q: query, num: 5 }),
        signal,
      });
      if (!res.ok) {
        return { ok: false, output: `Serper search failed (HTTP ${res.status}).` };
      }
      const json = (await res.json()) as {
        organic?: Array<{ title?: string; link?: string; snippet?: string }>;
      };
      const snippets = (json.organic || [])
        .slice(0, 5)
        .map((r, i) => `${i + 1}. ${r.title || 'Result'} (${r.link || ''})\n${r.snippet || ''}`)
        .join('\n\n');
      return { ok: true, output: snippets || 'No results found.' };
    }

    return { ok: false, output: `Unknown tool: ${name}` };
  } catch (err) {
    return {
      ok: false,
      output: err instanceof Error ? err.message : 'Tool execution error.',
    };
  }
}
