import type { ApiMode, MessageErrorInfo } from '../types';

export function slugifyProviderId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function normalizeEndpointUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

export function buildRequestHeaders(apiKey?: string, apiMode?: ApiMode): Record<string, string> {
  const cleanKey = (apiKey ?? '').trim() || 'lm-studio';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'ngrok-skip-browser-warning': 'true',
    Authorization: `Bearer ${cleanKey}`,
  };

  if (apiMode === 'anthropic-messages') {
    headers['x-api-key'] = cleanKey;
    headers['anthropic-version'] = '2023-06-01';
  }

  return headers;
}

export function buildModelsUrl(baseUrl: string): string {
  const clean = normalizeEndpointUrl(baseUrl);
  if (!clean) return '';
  if (clean.endsWith('/models')) return clean;
  return `${clean}/models`;
}

export function buildImagesUrl(baseUrl: string): string {
  const clean = normalizeEndpointUrl(baseUrl);
  if (!clean) return '';
  if (clean.endsWith('/images/generations')) return clean;
  return `${clean}/images/generations`;
}

export function buildHealthUrls(baseUrl: string): string[] {
  const clean = normalizeEndpointUrl(baseUrl);
  if (!clean) return [];
  const candidates: string[] = [];
  if (clean.endsWith('/health')) {
    candidates.push(clean);
  } else {
    candidates.push(`${clean}/health`);
    if (clean.endsWith('/v1')) {
      candidates.push(`${clean.slice(0, -3)}/health`);
    }
  }
  return Array.from(new Set(candidates));
}

export function buildChatUrl(baseUrl: string, apiMode: ApiMode): string {
  const clean = normalizeEndpointUrl(baseUrl);
  if (!clean) return '';

  if (apiMode === 'image-generation') {
    return buildImagesUrl(clean);
  }

  if (apiMode === 'responses') {
    return clean.endsWith('/responses') ? clean : `${clean}/responses`;
  }

  if (apiMode === 'anthropic-messages') {
    if (clean.endsWith('/messages')) return clean;
    return `${clean}/messages`;
  }

  // Default for 'chat-completions' and 'auto' (OpenAI-compatible / Kaggle llama.cpp)
  if (clean.endsWith('/chat/completions')) return clean;
  return `${clean}/chat/completions`;
}

export function extractModelsFromResponse(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;

  const list = Array.isArray(obj.data)
    ? obj.data
    : Array.isArray(obj.models)
      ? obj.models
      : [];

  const ids: string[] = [];
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      ids.push(item.trim());
    } else if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      const id =
        typeof record.id === 'string'
          ? record.id
          : typeof record.name === 'string'
            ? record.name
            : typeof record.model === 'string'
              ? record.model
              : '';
      if (id.trim()) ids.push(id.trim());
    }
  }

  return Array.from(new Set(ids));
}

export function classifyEndpointError(
  status?: number,
  bodyText?: string,
  err?: unknown
): MessageErrorInfo {
  const text = (bodyText ?? '').trim();
  const lower = text.toLowerCase();

  // Detect Ngrok offline tunnel (ERR_NGROK_3200)
  if (
    lower.includes('err_ngrok_3200') ||
    lower.includes('is offline') ||
    (status === 404 && lower.includes('ngrok'))
  ) {
    return {
      code: 'ERR_NGROK_3200',
      isNgrokOffline: true,
      message: 'Ngrok tunnel is offline (ERR_NGROK_3200).',
      hint: 'Your Kaggle notebook session likely restarted with a new Ngrok URL. Tap "Update Endpoint URL" to paste the fresh tunnel address.',
    };
  }

  // Detect Ngrok HTML interstitial warning page
  if (
    lower.includes('<!doctype html') ||
    lower.includes('<html') ||
    lower.includes('ngrok-free') ||
    lower.includes('visit site')
  ) {
    return {
      code: status ? `HTTP_${status}` : 'HTML_RESPONSE',
      isNgrokOffline: true,
      message: 'Endpoint returned an HTML page instead of JSON.',
      hint: 'Check that your Endpoint URL ends with /v1 and your Kaggle llama.cpp server is actively running behind the Ngrok tunnel.',
    };
  }

  // HTTP status errors
  if (status === 401 || status === 403) {
    return {
      code: `HTTP_${status}`,
      isNgrokOffline: false,
      message: `Authentication failed (HTTP ${status}).`,
      hint: 'Verify your API Key in Custom Endpoints settings.',
    };
  }

  if (status === 404) {
    return {
      code: 'HTTP_404',
      isNgrokOffline: true,
      message: 'Endpoint route not found (HTTP 404).',
      hint: 'Ensure your URL includes /v1 (e.g. https://xxxx.ngrok-free.app/v1) and that the Ngrok tunnel is online.',
    };
  }

  if (status === 502 || status === 503 || status === 504) {
    return {
      code: `HTTP_${status}`,
      isNgrokOffline: true,
      message: `Upstream model server unavailable (HTTP ${status}).`,
      hint: 'The Ngrok tunnel is reachable, but llama.cpp on Kaggle may still be loading the model or crashed.',
    };
  }

  if (status && status >= 400) {
    // Try extracting JSON error message
    let detail = text.slice(0, 220);
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed.error === 'string') detail = parsed.error;
      else if (parsed.error?.message) detail = parsed.error.message;
      else if (parsed.message) detail = parsed.message;
    } catch {
      // keep plain text snippet
    }
    return {
      code: `HTTP_${status}`,
      isNgrokOffline: false,
      message: `Server returned HTTP ${status}${detail ? `: ${detail}` : ''}`,
      hint: 'Check the model ID, API Mode, or server logs.',
    };
  }

  // Abort / timeout / network errors
  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return {
        code: 'ABORTED',
        isNgrokOffline: false,
        message: 'Request stopped.',
      };
    }

    const msgLower = err.message.toLowerCase();
    if (msgLower.includes('timeout')) {
      return {
        code: 'TIMEOUT',
        isNgrokOffline: true,
        message: 'Connection timed out while waiting for the server.',
        hint: 'Large models on Kaggle can take a moment to warm up, or the Ngrok tunnel may be offline.',
      };
    }

    if (
      msgLower.includes('failed to fetch') ||
      msgLower.includes('networkerror') ||
      msgLower.includes('load failed') ||
      msgLower.includes('cors')
    ) {
      return {
        code: 'NETWORK_OR_CORS',
        isNgrokOffline: true,
        message: 'Could not reach the endpoint (Network or CORS error).',
        hint: 'Make sure the Ngrok URL is up to date, starts with https://, and your llama.cpp server allows browser CORS requests.',
      };
    }

    return {
      code: 'REQUEST_ERROR',
      isNgrokOffline: false,
      message: err.message,
      hint: 'Inspect your endpoint settings and try again.',
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    isNgrokOffline: false,
    message: 'An unexpected error occurred while connecting to the endpoint.',
  };
}
