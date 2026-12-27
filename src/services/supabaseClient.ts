import { createClient, type AuthChangeEvent, type Session, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AgentModeSettings,
  AppearanceSettings,
  AuthUserProfile,
  ChatFolder,
  ChatMessage,
  ChatSession,
  CustomEndpoint,
  FeedbackCategory,
  ImageSizeOption,
  LicenseReceiptRecord,
  LicenseState,
  MarketplaceCategory,
  MarketplacePersona,
  MemoryItem,
  PersonaProfile,
  PublicSharedChat,
  SecuritySettings,
  SlashCommand,
  SupabaseConfig,
  ToolSettings,
  UsageStats,
} from '../types';
import { formatGeneratedImageMarker, parseGeneratedImageMarker } from '../utils/imageStore';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_LICENSE_STATE,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_TOOL_SETTINGS,
  MACHIAVELLI_PERSONA_ID,
  dedupeEndpoints,
  normalizeAgentSettings,
} from '../utils/storage';
import {
  EMPTY_USAGE_STATS,
  MARKETPLACE_LIMITS,
  isValidUuid,
  validateFeedbackInput,
  validateMarketplacePersonaInput,
} from '../utils/multiUserUtils';

let cachedKey = '';
let cachedClient: SupabaseClient | null = null;

// Resilient storage adapter so restricted mobile browsers / Private Safari never crash auth
const memoryAuthFallback = new Map<string, string>();
const safeAuthStorage = {
  getItem(key: string): string | null {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
    } catch {
      // Fall through to in-memory store
    }
    return memoryAuthFallback.get(key) ?? null;
  },
  setItem(key: string, value: string): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        return;
      }
    } catch {
      // Fall through to in-memory store
    }
    memoryAuthFallback.set(key, value);
  },
  removeItem(key: string): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors
    }
    memoryAuthFallback.delete(key);
  },
};

export function isSupabaseConfigured(config: SupabaseConfig): boolean {
  const url = config.url.trim();
  const key = config.anonKey.trim();
  return Boolean(url && key && /^https?:\/\//i.test(url));
}

export function getAuthRedirectUrl(): string | undefined {
  if (typeof window === 'undefined' || !window.location?.origin) return undefined;
  return `${window.location.origin}/`;
}

export function getSupabaseClient(config: SupabaseConfig): SupabaseClient | null {
  if (!isSupabaseConfigured(config)) return null;
  const sig = `${config.url.trim()}::${config.anonKey.trim()}`;
  if (cachedClient && cachedKey === sig) return cachedClient;
  cachedKey = sig;
  cachedClient = createClient(config.url.trim(), config.anonKey.trim(), {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
      storage: safeAuthStorage,
    },
  });
  return cachedClient;
}

function toAuthProfile(session: Session | null): AuthUserProfile | null {
  if (!session?.user?.id) return null;
  return {
    id: session.user.id,
    email: session.user.email || '',
  };
}

export type StructuredAuthErrorCode =
  | 'email_not_confirmed'
  | 'user_already_exists'
  | 'invalid_credentials'
  | 'rate_limited'
  | 'weak_password'
  | 'signup_disabled'
  | 'otp_expired'
  | 'network_error'
  | 'not_configured'
  | 'unknown';

export interface FormattedAuthError {
  message: string;
  code: StructuredAuthErrorCode;
  rawCode?: string;
}

export function formatSupabaseAuthError(err: unknown, fallback = 'Authentication failed.'): FormattedAuthError {
  const errObj = err && typeof err === 'object' ? (err as { message?: string; code?: string; status?: number; error_description?: string }) : null;
  const rawMessage = (
    (errObj?.message || errObj?.error_description || (typeof err === 'string' ? err : '')) ||
    fallback
  ).trim();
  const rawCode = typeof errObj?.code === 'string' && errObj.code.trim() ? errObj.code.trim() : undefined;
  const status = typeof errObj?.status === 'number' ? errObj.status : undefined;
  const lower = `${rawCode || ''} ${rawMessage}`.toLowerCase();

  const codeTag = rawCode ? ` (${rawCode})` : status ? ` (HTTP ${status})` : '';

  if (lower.includes('email not confirmed') || rawCode === 'email_not_confirmed') {
    return {
      code: 'email_not_confirmed',
      rawCode: rawCode || 'email_not_confirmed',
      message: `${rawMessage}${codeTag}. Please check your inbox and spam folder to confirm your email, or use "Resend confirmation email" below.`,
    };
  }

  if (
    rawCode === 'user_already_exists' ||
    rawCode === 'email_exists' ||
    lower.includes('user already registered') ||
    lower.includes('already been registered') ||
    lower.includes('already exists')
  ) {
    return {
      code: 'user_already_exists',
      rawCode: rawCode || 'user_already_exists',
      message: `An account with this email already exists${codeTag}. Please sign in or use Forgot Password.`,
    };
  }

  if (
    rawCode === 'invalid_credentials' ||
    lower.includes('invalid login credentials') ||
    lower.includes('invalid email or password')
  ) {
    return {
      code: 'invalid_credentials',
      rawCode: rawCode || 'invalid_credentials',
      message: `${rawMessage}${codeTag}. Double-check your email & password, confirm your email if you just signed up, or reset your password.`,
    };
  }

  if (
    status === 429 ||
    rawCode === 'over_email_send_rate_limit' ||
    rawCode === 'over_request_rate_limit' ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('for security purposes, you can only request this')
  ) {
    return {
      code: 'rate_limited',
      rawCode: rawCode || 'over_request_rate_limit',
      message: `${rawMessage}${codeTag}. Please wait about 60 seconds before trying again.`,
    };
  }

  if (rawCode === 'weak_password' || lower.includes('password should be at least') || lower.includes('weak password')) {
    return {
      code: 'weak_password',
      rawCode: rawCode || 'weak_password',
      message: `${rawMessage}${codeTag}.`,
    };
  }

  if (rawCode === 'signup_disabled' || lower.includes('signups not allowed')) {
    return {
      code: 'signup_disabled',
      rawCode: rawCode || 'signup_disabled',
      message: `${rawMessage}${codeTag}. New user sign-ups are currently disabled in Supabase Auth settings.`,
    };
  }

  if (
    rawCode === 'otp_expired' ||
    rawCode === 'flow_state_expired' ||
    rawCode === 'flow_state_not_found' ||
    lower.includes('expired') ||
    lower.includes('invalid flow state') ||
    lower.includes('pkce') ||
    lower.includes('code verifier')
  ) {
    return {
      code: 'otp_expired',
      rawCode: rawCode || 'otp_expired',
      message: `${rawMessage}${codeTag}. Your email link has expired or was opened in a different browser — please sign in or request a fresh confirmation/reset link.`,
    };
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('cors')
  ) {
    return {
      code: 'network_error',
      rawCode: rawCode || 'network_error',
      message: 'Could not reach the authentication server. Please check your internet connection and try again.',
    };
  }

  return {
    code: 'unknown',
    rawCode,
    message: codeTag && !rawMessage.includes(codeTag) ? `${rawMessage}${codeTag}` : rawMessage,
  };
}

function cleanAuthParamsFromUrl(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    const paramsToStrip = ['code', 'error', 'error_code', 'error_description', 'type', 'token_hash'];
    let changed = false;
    for (const p of paramsToStrip) {
      if (url.searchParams.has(p)) {
        url.searchParams.delete(p);
        changed = true;
      }
    }
    if (
      url.hash &&
      /(?:access_token|refresh_token|error|error_code|error_description|type=recovery|type=signup)/i.test(
        url.hash
      )
    ) {
      url.hash = '';
      changed = true;
    }
    if (changed) {
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, document.title, nextUrl || '/');
    }
  } catch {
    // Ignore history errors
  }
}

export function extractAuthCallbackParamsFromUrl(): {
  code: string | null;
  error: string | null;
  errorCode: string | null;
  type: string | null;
} {
  if (typeof window === 'undefined') {
    return { code: null, error: null, errorCode: null, type: null };
  }
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const rawHash = window.location.hash.startsWith('#')
      ? window.location.hash.slice(1)
      : window.location.hash;
    const hashParams = new URLSearchParams(rawHash);

    const code = searchParams.get('code');
    const errorDesc =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');
    const errorCode = searchParams.get('error_code') || hashParams.get('error_code');
    const type = searchParams.get('type') || hashParams.get('type');

    return {
      code: code && code.trim() ? code.trim() : null,
      error: errorDesc && errorDesc.trim() ? errorDesc.replace(/\+/g, ' ').trim() : null,
      errorCode: errorCode && errorCode.trim() ? errorCode.trim() : null,
      type: type && type.trim() ? type.trim() : null,
    };
  } catch {
    return { code: null, error: null, errorCode: null, type: null };
  }
}

// ============================================================
// Supabase Auth Helpers
// ============================================================

export interface InitialAuthResolution {
  user: AuthUserProfile | null;
  authError: string | null;
  authNotice: string | null;
  isPasswordRecovery: boolean;
}

/**
 * Resolves initial Supabase session safely on startup:
 * 1. Surfaces URL auth callback errors (expired confirmation link, OAuth errors) instead of failing silently.
 * 2. Exchanges PKCE ?code= if still present in the URL.
 * 3. Verifies cached sessions against Supabase Auth so stale/revoked tokens in localStorage self-heal cleanly.
 */
export async function resolveInitialAuthSession(
  config: SupabaseConfig
): Promise<InitialAuthResolution> {
  const client = getSupabaseClient(config);
  if (!client) {
    return { user: null, authError: null, authNotice: null, isPasswordRecovery: false };
  }

  const urlParams = extractAuthCallbackParamsFromUrl();
  if (urlParams.error) {
    cleanAuthParamsFromUrl();
    const formatted = formatSupabaseAuthError({
      message: urlParams.error,
      code: urlParams.errorCode || undefined,
    });
    return {
      user: null,
      authError: formatted.message,
      authNotice: null,
      isPasswordRecovery: false,
    };
  }

  let isPasswordRecovery = urlParams.type === 'recovery';

  try {
    // Allow Supabase detectSessionInUrl / PKCE exchange to settle, or exchange ?code= explicitly if needed
    let { data: sessionData, error: sessionError } = await client.auth.getSession();

    if (!sessionData.session && urlParams.code) {
      const exchangeRes = await client.auth.exchangeCodeForSession(urlParams.code);
      cleanAuthParamsFromUrl();
      if (exchangeRes.error) {
        const formatted = formatSupabaseAuthError(
          exchangeRes.error,
          'Could not complete email or OAuth sign-in link.'
        );
        return {
          user: null,
          authError: formatted.message,
          authNotice: null,
          isPasswordRecovery: false,
        };
      }
      sessionData = { session: exchangeRes.data.session };
      sessionError = null;
    } else if (urlParams.code || urlParams.type) {
      cleanAuthParamsFromUrl();
    }

    if (sessionError) {
      const lower = sessionError.message.toLowerCase();
      if (lower.includes('refresh token') || lower.includes('invalid') || lower.includes('expired')) {
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
        return {
          user: null,
          authError: null,
          authNotice: 'Your previous session expired. Please sign in again.',
          isPasswordRecovery: false,
        };
      }
      return {
        user: null,
        authError: formatSupabaseAuthError(sessionError).message,
        authNotice: null,
        isPasswordRecovery: false,
      };
    }

    const session = sessionData.session;
    if (!session?.user?.id) {
      return { user: null, authError: null, authNotice: null, isPasswordRecovery: false };
    }

    // Validate restored session token with Supabase Auth (auto-clears revoked/corrupt localStorage tokens)
    const { data: userCheck, error: userCheckError } = await client.auth.getUser();
    if (userCheckError) {
      const status = (userCheckError as { status?: number }).status;
      const lower = userCheckError.message.toLowerCase();
      const isAuthInvalid =
        status === 401 ||
        status === 403 ||
        lower.includes('jwt') ||
        lower.includes('session') ||
        lower.includes('user from sub claim') ||
        lower.includes('not found') ||
        lower.includes('refresh token');
      if (isAuthInvalid) {
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
        return {
          user: null,
          authError: null,
          authNotice: 'Your previous session expired. Please sign in again.',
          isPasswordRecovery: false,
        };
      }
      // If it was only a transient offline/network error, keep the cached session usable
      return {
        user: toAuthProfile(session),
        authError: null,
        authNotice: null,
        isPasswordRecovery,
      };
    }

    const verifiedUser: AuthUserProfile = {
      id: userCheck.user?.id || session.user.id,
      email: userCheck.user?.email || session.user.email || '',
    };

    return {
      user: verifiedUser,
      authError: null,
      authNotice: null,
      isPasswordRecovery,
    };
  } catch (err) {
    return {
      user: null,
      authError: formatSupabaseAuthError(err, 'Failed to restore authentication session.').message,
      authNotice: null,
      isPasswordRecovery: false,
    };
  }
}

export async function getCurrentAuthUser(config: SupabaseConfig): Promise<AuthUserProfile | null> {
  const resolved = await resolveInitialAuthSession(config);
  return resolved.user;
}

export function subscribeToAuthChanges(
  config: SupabaseConfig,
  onChange: (user: AuthUserProfile | null, event: AuthChangeEvent) => void
): () => void {
  const client = getSupabaseClient(config);
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((event, session) => {
    onChange(toAuthProfile(session), event);
  });
  return () => {
    data.subscription.unsubscribe();
  };
}

export async function signInWithEmailPassword(
  config: SupabaseConfig,
  email: string,
  password: string
): Promise<
  | { ok: true; user: AuthUserProfile }
  | { ok: false; error: string; errorCode?: StructuredAuthErrorCode }
> {
  const client = getSupabaseClient(config);
  if (!client) {
    return {
      ok: false,
      error: 'Authentication service is not configured. Please contact support or check server settings.',
      errorCode: 'not_configured',
    };
  }
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const { data, error } = await client.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });
    if (error) {
      const formatted = formatSupabaseAuthError(error, 'Sign-in failed.');
      return { ok: false, error: formatted.message, errorCode: formatted.code };
    }
    const profile = toAuthProfile(data.session);
    if (!profile) {
      return {
        ok: false,
        error: 'Signed in, but no active session token was returned. Please retry or check your email confirmation status.',
        errorCode: 'unknown',
      };
    }
    return { ok: true, user: profile };
  } catch (err) {
    const formatted = formatSupabaseAuthError(err, 'Sign-in failed.');
    return { ok: false, error: formatted.message, errorCode: formatted.code };
  }
}

export async function signUpWithEmailPassword(
  config: SupabaseConfig,
  email: string,
  password: string
): Promise<
  | { ok: true; user: AuthUserProfile | null; needsEmailConfirmation: boolean }
  | { ok: false; error: string; errorCode?: StructuredAuthErrorCode }
> {
  const client = getSupabaseClient(config);
  if (!client) {
    return {
      ok: false,
      error: 'Authentication service is not configured. Please contact support or check server settings.',
      errorCode: 'not_configured',
    };
  }
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const redirectTo = getAuthRedirectUrl();
    const { data, error } = await client.auth.signUp({
      email: normalizedEmail,
      password,
      options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
    });
    if (error) {
      const formatted = formatSupabaseAuthError(error, 'Sign-up failed.');
      return { ok: false, error: formatted.message, errorCode: formatted.code };
    }

    // Supabase returns a fake-success user with identities: [] when an account already exists and email confirm is ON
    if (
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0 &&
      !data.session
    ) {
      return {
        ok: false,
        error:
          'An account with this email already exists (user_already_exists). Please sign in or use Forgot Password.',
        errorCode: 'user_already_exists',
      };
    }

    const profile = toAuthProfile(data.session);
    return {
      ok: true,
      user: profile,
      needsEmailConfirmation: !profile,
    };
  } catch (err) {
    const formatted = formatSupabaseAuthError(err, 'Sign-up failed.');
    return { ok: false, error: formatted.message, errorCode: formatted.code };
  }
}

export async function resendConfirmationEmail(
  config: SupabaseConfig,
  email: string
): Promise<{ ok: true } | { ok: false; error: string; errorCode?: StructuredAuthErrorCode }> {
  const client = getSupabaseClient(config);
  if (!client) {
    return {
      ok: false,
      error: 'Authentication service is not configured.',
      errorCode: 'not_configured',
    };
  }
  try {
    const redirectTo = getAuthRedirectUrl();
    const { error } = await client.auth.resend({
      type: 'signup',
      email: email.trim().toLowerCase(),
      options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
    });
    if (error) {
      const formatted = formatSupabaseAuthError(error, 'Could not resend confirmation email.');
      return { ok: false, error: formatted.message, errorCode: formatted.code };
    }
    return { ok: true };
  } catch (err) {
    const formatted = formatSupabaseAuthError(err, 'Could not resend confirmation email.');
    return { ok: false, error: formatted.message, errorCode: formatted.code };
  }
}

export async function sendPasswordResetEmail(
  config: SupabaseConfig,
  email: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const redirectTo = getAuthRedirectUrl();
    const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo,
    });
    if (error) return { ok: false, error: formatSupabaseAuthError(error).message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: formatSupabaseAuthError(err, 'Could not send reset email.').message,
    };
  }
}

export async function updateUserPassword(
  config: SupabaseConfig,
  newPassword: string
): Promise<{ ok: true; user: AuthUserProfile | null } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.auth.updateUser({ password: newPassword });
    if (error) {
      return { ok: false, error: formatSupabaseAuthError(error, 'Could not update password.').message };
    }
    const profile: AuthUserProfile | null = data.user?.id
      ? { id: data.user.id, email: data.user.email || '' }
      : null;
    return { ok: true, user: profile };
  } catch (err) {
    return {
      ok: false,
      error: formatSupabaseAuthError(err, 'Could not update password.').message,
    };
  }
}

export async function signOutFromSupabase(config: SupabaseConfig): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;
  try {
    await client.auth.signOut();
  } catch {
    try {
      await client.auth.signOut({ scope: 'local' });
    } catch {
      // Ignore sign-out errors
    }
  }
}

/**
 * Waits briefly for the Supabase Auth session JWT to finish propagating into the client
 * immediately after signUp / signIn before running RLS-protected database queries.
 */
async function waitForActiveSession(client: SupabaseClient, expectedUserId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const { data } = await client.auth.getSession();
      if (data.session?.access_token && data.session.user?.id === expectedUserId) {
        return true;
      }
    } catch {
      // Retry shortly
    }
    await new Promise((r) => setTimeout(r, 180));
  }
  return false;
}

// ============================================================
// Multi-User Cloud Pull & Push (RLS + user_id scoped)
// ============================================================

export function normalizeCloudLicense(
  raw: unknown,
  fallbackBackendUrl = DEFAULT_LICENSE_STATE.backendUrl
): LicenseState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<LicenseState> & {
    receipt?: LicenseReceiptRecord | null;
  };
  const hasExplicitUnlockedFlag = typeof obj.unlocked === 'boolean';
  const rawLicenseId = typeof obj.licenseId === 'string' ? obj.licenseId.trim() : '';
  const unlocked = Boolean(obj.unlocked && rawLicenseId);
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
      ? obj.updatedAt
      : typeof obj.unlockedAt === 'number' && Number.isFinite(obj.unlockedAt)
        ? obj.unlockedAt
        : undefined;

  if (!unlocked && !hasExplicitUnlockedFlag) {
    return null;
  }

  const rawReceipt =
    obj.activeReceipt && typeof obj.activeReceipt === 'object'
      ? obj.activeReceipt
      : obj.receipt && typeof obj.receipt === 'object'
        ? obj.receipt
        : null;
  const attempts = Array.isArray(obj.attempts)
    ? obj.attempts.filter((a) => Boolean(a && typeof a === 'object'))
    : rawReceipt && unlocked
      ? [rawReceipt]
      : [];
  const unlockedAt =
    unlocked && typeof obj.unlockedAt === 'number' && Number.isFinite(obj.unlockedAt)
      ? obj.unlockedAt
      : unlocked && rawReceipt && typeof rawReceipt.createdAt === 'number'
        ? rawReceipt.createdAt
        : null;

  return {
    unlocked,
    licenseId: unlocked ? rawLicenseId : null,
    unlockedAt,
    activeReceipt: unlocked ? rawReceipt : null,
    attempts,
    paymentMode: obj.paymentMode === 'demo' ? 'demo' : 'live',
    backendUrl:
      typeof obj.backendUrl === 'string' && obj.backendUrl.trim()
        ? obj.backendUrl.trim()
        : fallbackBackendUrl,
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
}

export function mergeCloudLicenses(
  primary: LicenseState | null,
  secondary: LicenseState | null
): LicenseState | null {
  if (!primary && !secondary) return null;
  if (!primary) return secondary;
  if (!secondary) return primary;

  const primaryTs = primary.updatedAt ?? primary.unlockedAt ?? 0;
  const secondaryTs = secondary.updatedAt ?? secondary.unlockedAt ?? 0;

  let winner = primary;
  let loser = secondary;
  if (secondaryTs > primaryTs) {
    winner = secondary;
    loser = primary;
  } else if (secondaryTs === primaryTs && !primary.unlocked && secondary.unlocked) {
    winner = secondary;
    loser = primary;
  }

  const mergedAttempts = winner.attempts.length > 0 ? winner.attempts : loser.attempts;
  return {
    ...winner,
    attempts: mergedAttempts,
  };
}

function compactLicenseForMetadata(license: LicenseState) {
  const updatedAt = license.updatedAt ?? license.unlockedAt ?? Date.now();
  return {
    unlocked: Boolean(license.unlocked && license.licenseId),
    licenseId: license.unlocked ? license.licenseId : null,
    unlockedAt: license.unlocked ? license.unlockedAt : null,
    activeReceipt: license.unlocked ? license.activeReceipt : null,
    updatedAt,
  };
}

export interface CloudPullPayload {
  endpoints?: CustomEndpoint[];
  folders?: ChatFolder[];
  chats?: ChatSession[];
  memories?: MemoryItem[];
  personas?: PersonaProfile[];
  slashCommands?: SlashCommand[];
  agentSettings?: AgentModeSettings;
  appearance?: AppearanceSettings;
  toolSettings?: ToolSettings;
  securitySettings?: SecuritySettings;
  license?: LicenseState;
  onboardingCompleted: boolean;
  hasRemoteSettings: boolean;
  usageStats?: UsageStats;
  partialErrors?: string[];
}

export async function pullAllFromSupabase(
  config: SupabaseConfig,
  userId: string
): Promise<{ ok: true; data: CloudPullPayload } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Not authenticated.' };

  try {
    // Eliminate post-signup / post-signin race where RLS queries run before JWT is attached
    const sessionReady = await waitForActiveSession(client, userId);
    if (!sessionReady) {
      await client.auth.refreshSession().catch(() => {});
    }

    const [
      epRes,
      folderRes,
      chatRes,
      msgRes,
      memRes,
      personaRes,
      globalPersonaRes,
      cmdRes,
      settingsRes,
      usageRes,
      authUserRes,
    ] = await Promise.all([
      client.from('endpoints').select('*').eq('user_id', userId).limit(50),
      client
        .from('folders')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .limit(50),
      client
        .from('chats')
        .select('*')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(100),
      client
        .from('messages')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .limit(1500),
      client
        .from('memories')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(200),
      client.from('personas').select('*').eq('user_id', userId).limit(50),
      client
        .from('global_personas')
        .select('id, name, description, system_prompt, temperature, is_builtin')
        .limit(20),
      client.from('slash_commands').select('*').eq('user_id', userId).limit(50),
      client.from('user_settings').select('*').eq('user_id', userId).maybeSingle(),
      client.from('usage_stats').select('*').eq('user_id', userId).maybeSingle(),
      client.auth.getUser().catch(() => ({ data: { user: null }, error: null })),
    ]);

    // Collect per-table errors without crashing brand-new user initialization when one table has an issue
    const tableResults = [
      { name: 'endpoints', err: epRes.error },
      { name: 'folders', err: folderRes.error },
      { name: 'chats', err: chatRes.error },
      { name: 'messages', err: msgRes.error },
      { name: 'memories', err: memRes.error },
      { name: 'personas', err: personaRes.error },
      { name: 'slash_commands', err: cmdRes.error },
      { name: 'user_settings', err: settingsRes.error },
    ];
    const failedTables = tableResults.filter((t) => Boolean(t.err));

    // Only fail the entire pull if EVERY core table errored (e.g., JWT rejected or network down)
    if (failedTables.length === tableResults.length) {
      const firstErr = failedTables[0].err;
      return { ok: false, error: firstErr?.message || 'Failed to sync workspace from Supabase.' };
    }
    const partialErrors = failedTables.map((t) => `${t.name}: ${t.err?.message || 'error'}`);

    const VALID_IMAGE_SIZES = new Set<string>(['1024x1024', '768x1344', '1344x768', '512x512']);
    const endpoints: CustomEndpoint[] | undefined =
      epRes.data && epRes.data.length > 0
        ? epRes.data.map((row) => {
            const apiMode = (row.api_mode || 'chat-completions') as CustomEndpoint['apiMode'];
            const rawCtx = String(row.context_length || 'Auto');
            const defaultImageSize: ImageSizeOption | undefined =
              apiMode === 'image-generation' && VALID_IMAGE_SIZES.has(rawCtx)
                ? (rawCtx as ImageSizeOption)
                : apiMode === 'image-generation'
                  ? '1024x1024'
                  : undefined;
            return {
              id: String(row.id),
              name: String(row.name),
              providerId: String(row.provider_id),
              url: String(row.url),
              apiMode,
              defaultModel: String(row.default_model || ''),
              discoveredModels: Array.isArray(row.discovered_models) ? row.discovered_models : [],
              contextLength: apiMode === 'image-generation' ? 'Auto' : rawCtx,
              defaultImageSize,
              apiKey: String(row.api_key || ''),
              useForNewChats: Boolean(row.use_for_new_chats),
              isFallback: Boolean(row.is_fallback),
              discoverModels: row.discover_models !== false,
              status: (row.status || 'untested') as CustomEndpoint['status'],
              lastError: row.last_error || undefined,
              lastTestedAt: row.last_tested_at ? Number(row.last_tested_at) : undefined,
            };
          })
        : undefined;

    const folders: ChatFolder[] | undefined =
      folderRes.data && folderRes.data.length > 0
        ? folderRes.data.map((row) => ({
            id: String(row.id),
            name: String(row.name),
            createdAt: Number(row.created_at || Date.now()),
          }))
        : undefined;

    const messagesByChat = new Map<string, ChatMessage[]>();
    for (const row of msgRes.data || []) {
      const chatId = String(row.chat_id);
      const list = messagesByChat.get(chatId) || [];
      const contentStr = String(row.content || '');
      const markerPrompt = parseGeneratedImageMarker(contentStr);
      list.push({
        id: String(row.id),
        role: row.role === 'user' ? 'user' : 'assistant',
        content: contentStr,
        reasoning: row.reasoning || undefined,
        originalPrompt: row.original_prompt || undefined,
        optimizedPrompt: row.optimized_prompt || undefined,
        promptUsed: row.prompt_used || undefined,
        attachments: Array.isArray(row.attachments) ? row.attachments : undefined,
        toolCalls: Array.isArray(row.tool_calls) ? row.tool_calls : undefined,
        autonomousSteps: Array.isArray(row.autonomous_steps) ? row.autonomous_steps : undefined,
        generatedImage: markerPrompt
          ? { prompt: markerPrompt, storedLocally: true }
          : undefined,
        endpointName: row.endpoint_name || undefined,
        modelId: row.model_id || undefined,
        error: row.error || undefined,
        createdAt: Number(row.created_at || Date.now()),
      });
      messagesByChat.set(chatId, list);
    }

    const chats: ChatSession[] | undefined =
      chatRes.data && chatRes.data.length > 0
        ? chatRes.data.map((row) => ({
            id: String(row.id),
            title: String(row.title || 'New Chat'),
            endpointId: String(row.endpoint_id || ''),
            modelId: String(row.model_id || ''),
            folderId: row.folder_id || null,
            pinned: Boolean(row.pinned),
            personaId: row.persona_id || undefined,
            compactedSummary: row.compacted_summary || undefined,
            isPublic: Boolean(row.is_public),
            shareId: row.share_id ? String(row.share_id) : null,
            createdAt: Number(row.created_at || Date.now()),
            updatedAt: Number(row.updated_at || Date.now()),
            messages: messagesByChat.get(String(row.id)) || [],
          }))
        : undefined;

    const memories: MemoryItem[] | undefined =
      memRes.data && memRes.data.length > 0
        ? memRes.data.map((row) => ({
            id: String(row.id),
            content: String(row.content || ''),
            category: String(row.category || 'general'),
            enabled: row.enabled !== false,
            createdAt: Number(row.created_at || Date.now()),
            updatedAt: Number(row.updated_at || Date.now()),
          }))
        : undefined;

    // Combine user personas + shared read-only global_personas (e.g. Machiavelli)
    const userPersonas: PersonaProfile[] = (personaRes.data || [])
      .filter((row) => String(row.id) !== MACHIAVELLI_PERSONA_ID)
      .map((row) => ({
        id: String(row.id),
        name: String(row.name),
        description: String(row.description || ''),
        systemPrompt: String(row.system_prompt || ''),
        temperature: Number(row.temperature ?? 0.7),
        isBuiltin: Boolean(row.is_builtin),
      }));

    const globalPersonas: PersonaProfile[] =
      !globalPersonaRes.error && Array.isArray(globalPersonaRes.data)
        ? globalPersonaRes.data.map((row) => ({
            id: String(row.id),
            name: String(row.name),
            description: String(row.description || ''),
            systemPrompt: String(row.system_prompt || ''),
            temperature: Number(row.temperature ?? 0.7),
            isBuiltin: true,
          }))
        : [];

    const combinedPersonas = [...userPersonas, ...globalPersonas];
    const personas = combinedPersonas.length > 0 ? combinedPersonas : undefined;

    const slashCommands: SlashCommand[] | undefined =
      cmdRes.data && cmdRes.data.length > 0
        ? cmdRes.data.map((row) => ({
            id: String(row.id),
            trigger: String(row.trigger),
            label: String(row.label),
            description: String(row.description || ''),
            template: String(row.template || ''),
            isBuiltin: Boolean(row.is_builtin),
          }))
        : undefined;

    const sRow = !settingsRes.error ? settingsRes.data : null;
    const hasRemoteSettings = Boolean(sRow);
    const agentSettings = sRow?.agent_settings
      ? normalizeAgentSettings(sRow.agent_settings)
      : undefined;
    const appearance = sRow?.appearance
      ? { ...DEFAULT_APPEARANCE, ...sRow.appearance }
      : undefined;
    const toolSettings = sRow?.tool_settings
      ? {
          ...DEFAULT_TOOL_SETTINGS,
          ...sRow.tool_settings,
          enabledTools: {
            ...DEFAULT_TOOL_SETTINGS.enabledTools,
            ...(sRow.tool_settings.enabledTools || {}),
          },
        }
      : undefined;
    const securitySettings = sRow?.security_settings
      ? { ...DEFAULT_SECURITY_SETTINGS, ...sRow.security_settings }
      : undefined;
    const settingsLicense = normalizeCloudLicense(sRow?.license);
    const metadataLicense = normalizeCloudLicense(
      authUserRes?.data?.user?.user_metadata?.lumina_license
    );
    const license = mergeCloudLicenses(settingsLicense, metadataLicense) ?? undefined;
    const onboardingCompleted = Boolean(sRow?.onboarding_completed);

    const uRow = !usageRes.error ? usageRes.data : null;
    const usageStats: UsageStats | undefined = uRow
      ? {
          totalMessages: Number(uRow.total_messages || 0),
          totalTokens: Number(uRow.total_tokens || 0),
          speedSamplesCount: Number(uRow.speed_samples_count || 0),
          speedTpsSum: Number(uRow.speed_tps_sum || 0),
          modelCounts:
            uRow.model_counts && typeof uRow.model_counts === 'object' ? uRow.model_counts : {},
          personaCounts:
            uRow.persona_counts && typeof uRow.persona_counts === 'object'
              ? uRow.persona_counts
              : {},
          updatedAt: uRow.updated_at ? Date.parse(String(uRow.updated_at)) || Date.now() : Date.now(),
        }
      : { ...EMPTY_USAGE_STATS };

    return {
      ok: true,
      data: {
        endpoints,
        folders,
        chats,
        memories,
        personas,
        slashCommands,
        agentSettings,
        appearance,
        toolSettings,
        securitySettings,
        license,
        onboardingCompleted,
        hasRemoteSettings,
        usageStats,
        partialErrors: partialErrors.length > 0 ? partialErrors : undefined,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to pull from Supabase.',
    };
  }
}

export async function pushEndpointsToSupabase(
  config: SupabaseConfig,
  userId: string,
  endpoints: CustomEndpoint[],
  options?: { preferredEndpointId?: string | null; deleteObsoleteIds?: string[] }
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || (endpoints.length === 0 && !options?.deleteObsoleteIds?.length)) return;

  const deduped = dedupeEndpoints(endpoints, {
    preferredEndpointId: options?.preferredEndpointId,
  });

  // Final belt-and-suspenders guard guaranteeing unique id & provider_id conflict keys
  const seenIds = new Set<string>();
  const seenProviderIds = new Set<string>();
  const uniqueEndpoints: CustomEndpoint[] = [];
  for (const ep of deduped.endpoints) {
    const idKey = String(ep.id || '').trim().toLowerCase();
    const providerKey = String(ep.providerId || '').trim().toLowerCase();
    if (!idKey || seenIds.has(idKey) || (providerKey && seenProviderIds.has(providerKey))) {
      continue;
    }
    seenIds.add(idKey);
    if (providerKey) seenProviderIds.add(providerKey);
    uniqueEndpoints.push(ep);
  }

  const obsoleteIds = Array.from(
    new Set([...(options?.deleteObsoleteIds || []), ...deduped.removedIds])
  ).filter((id) => id && !seenIds.has(String(id).trim().toLowerCase()));

  // Remove duplicate/obsolete rows for this user before upsert so unique(user_id, provider_id) cannot collide
  if (obsoleteIds.length > 0) {
    await client
      .from('endpoints')
      .delete()
      .eq('user_id', userId)
      .in('id', obsoleteIds);
  }

  if (uniqueEndpoints.length === 0) return;

  const rows = uniqueEndpoints.map((ep) => ({
    id: ep.id,
    user_id: userId,
    name: ep.name,
    provider_id: ep.providerId,
    url: ep.url,
    api_mode: ep.apiMode,
    default_model: ep.defaultModel,
    discovered_models: ep.discoveredModels,
    context_length:
      ep.apiMode === 'image-generation'
        ? ep.defaultImageSize || '1024x1024'
        : ep.contextLength,
    api_key: ep.apiKey,
    use_for_new_chats: ep.useForNewChats,
    is_fallback: Boolean(ep.isFallback),
    discover_models: ep.discoverModels,
    status: ep.status,
    last_error: ep.lastError ?? null,
    last_tested_at: ep.lastTestedAt ?? null,
    updated_at: new Date().toISOString(),
  }));
  const { error } = await client.from('endpoints').upsert(rows, { onConflict: 'user_id,id' });
  if (error) {
    throw new Error(error.message || 'Failed to save endpoints to cloud.');
  }
}

export async function deleteEndpointFromSupabase(
  config: SupabaseConfig,
  userId: string,
  endpointId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('endpoints').delete().eq('user_id', userId).eq('id', endpointId);
}

export async function pushFoldersToSupabase(
  config: SupabaseConfig,
  userId: string,
  folders: ChatFolder[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || folders.length === 0) return;
  const rows = folders.map((f) => ({
    id: f.id,
    user_id: userId,
    name: f.name,
    created_at: f.createdAt,
    updated_at: new Date().toISOString(),
  }));
  await client.from('folders').upsert(rows, { onConflict: 'user_id,id' });
}

export async function deleteFolderFromSupabase(
  config: SupabaseConfig,
  userId: string,
  folderId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('folders').delete().eq('user_id', userId).eq('id', folderId);
}

export async function pushChatToSupabase(
  config: SupabaseConfig,
  userId: string,
  chat: ChatSession
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;

  await client.from('chats').upsert(
    {
      id: chat.id,
      user_id: userId,
      title: chat.title,
      endpoint_id: chat.endpointId,
      model_id: chat.modelId,
      folder_id: chat.folderId ?? null,
      pinned: Boolean(chat.pinned),
      persona_id: chat.personaId ?? null,
      compacted_summary: chat.compactedSummary ?? null,
      is_public: Boolean(chat.isPublic),
      share_id: chat.shareId ?? null,
      created_at: chat.createdAt,
      updated_at: chat.updatedAt,
    },
    { onConflict: 'id' }
  );

  if (chat.messages.length > 0) {
    const msgRows = chat.messages.map((m) => {
      // Never write raw base64 PNG strings into Supabase free-tier database rows
      const isRawImageData = m.content.trim().startsWith('data:image/');
      const safeContent =
        m.generatedImage && !m.error
          ? formatGeneratedImageMarker(m.generatedImage.prompt || m.promptUsed || 'Generated image')
          : isRawImageData
            ? formatGeneratedImageMarker(m.promptUsed || 'Generated image')
            : m.content;

      return {
        id: m.id,
        user_id: userId,
        chat_id: chat.id,
        role: m.role,
        content: safeContent,
        reasoning: m.reasoning ?? null,
        original_prompt: m.originalPrompt ?? null,
        optimized_prompt: m.optimizedPrompt ?? null,
        prompt_used: m.promptUsed ?? null,
        attachments: m.attachments ?? null,
        tool_calls: m.toolCalls ?? null,
        autonomous_steps: m.autonomousSteps ?? null,
        endpoint_name: m.endpointName ?? null,
        model_id: m.modelId ?? null,
        error: m.error ?? null,
        created_at: m.createdAt,
      };
    });
    await client.from('messages').upsert(msgRows, { onConflict: 'id' });
  }
}

export async function deleteChatFromSupabase(
  config: SupabaseConfig,
  userId: string,
  chatId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('chats').delete().eq('user_id', userId).eq('id', chatId);
}

export async function updateChatSharingInSupabase(
  config: SupabaseConfig,
  userId: string,
  chat: ChatSession,
  isPublic: boolean,
  shareId: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Sign in to share chats.' };
  try {
    // Ensure chat & messages exist in DB before exposing public link
    await pushChatToSupabase(config, userId, {
      ...chat,
      isPublic,
      shareId,
    });
    const { error } = await client
      .from('chats')
      .update({
        is_public: isPublic,
        share_id: shareId,
        updated_at: Date.now(),
      })
      .eq('id', chat.id)
      .eq('user_id', userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to update chat sharing.',
    };
  }
}

export async function fetchPublicSharedChat(
  config: SupabaseConfig,
  shareId: string
): Promise<{ ok: true; chat: PublicSharedChat } | { ok: false; error: string }> {
  if (!isValidUuid(shareId)) {
    return { ok: false, error: 'Invalid share link.' };
  }
  const client = getSupabaseClient(config);
  if (!client) {
    return { ok: false, error: 'Shared chat service is not configured.' };
  }
  try {
    const { data: chatRow, error: chatErr } = await client
      .from('chats')
      .select('id, title, model_id, share_id, is_public, created_at, updated_at')
      .eq('share_id', shareId)
      .eq('is_public', true)
      .single();

    if (chatErr) {
      if (chatErr.code === 'PGRST116') {
        return { ok: false, error: 'This shared chat link does not exist or sharing was revoked.' };
      }
      return { ok: false, error: chatErr.message };
    }
    if (!chatRow) {
      return { ok: false, error: 'This shared chat link does not exist or sharing was revoked.' };
    }

    const { data: msgRows, error: msgErr } = await client
      .from('messages')
      .select(
        'id, chat_id, role, content, reasoning, original_prompt, optimized_prompt, endpoint_name, model_id, created_at'
      )
      .eq('chat_id', chatRow.id)
      .order('created_at', { ascending: true })
      .limit(200);

    if (msgErr) return { ok: false, error: msgErr.message };

    const messages: ChatMessage[] = (msgRows || []).map((row) => ({
      id: String(row.id),
      role: row.role === 'user' ? 'user' : 'assistant',
      content: String(row.content || ''),
      reasoning: row.reasoning || undefined,
      originalPrompt: row.original_prompt || undefined,
      optimizedPrompt: row.optimized_prompt || undefined,
      endpointName: row.endpoint_name || undefined,
      modelId: row.model_id || undefined,
      createdAt: Number(row.created_at || Date.now()),
    }));

    return {
      ok: true,
      chat: {
        id: String(chatRow.id),
        title: String(chatRow.title || 'Shared Chat'),
        modelId: String(chatRow.model_id || ''),
        shareId: String(chatRow.share_id),
        createdAt: Number(chatRow.created_at || Date.now()),
        updatedAt: Number(chatRow.updated_at || Date.now()),
        messages,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to load shared chat.',
    };
  }
}

export async function pushMemoriesToSupabase(
  config: SupabaseConfig,
  userId: string,
  memories: MemoryItem[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || memories.length === 0) return;
  const rows = memories.map((m) => ({
    id: m.id,
    user_id: userId,
    content: m.content,
    category: m.category,
    enabled: m.enabled,
    created_at: m.createdAt,
    updated_at: m.updatedAt,
  }));
  await client.from('memories').upsert(rows, { onConflict: 'user_id,id' });
}

export async function deleteMemoryFromSupabase(
  config: SupabaseConfig,
  userId: string,
  memoryId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('memories').delete().eq('user_id', userId).eq('id', memoryId);
}

export async function deleteMemoriesFromSupabase(
  config: SupabaseConfig,
  userId: string,
  memoryIds: string[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || memoryIds.length === 0) return;
  await client.from('memories').delete().eq('user_id', userId).in('id', memoryIds);
}

export async function pushPersonasToSupabase(
  config: SupabaseConfig,
  userId: string,
  personas: PersonaProfile[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  // Never write global Machiavelli into a user's personal personas table
  const userOwned = personas.filter((p) => p.id !== MACHIAVELLI_PERSONA_ID);
  if (userOwned.length === 0) return;
  const rows = userOwned.map((p) => ({
    id: p.id,
    user_id: userId,
    name: p.name,
    description: p.description,
    system_prompt: p.systemPrompt,
    temperature: p.temperature,
    is_builtin: Boolean(p.isBuiltin),
    updated_at: new Date().toISOString(),
  }));
  await client.from('personas').upsert(rows, { onConflict: 'user_id,id' });
}

export async function deletePersonaFromSupabase(
  config: SupabaseConfig,
  userId: string,
  personaId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || personaId === MACHIAVELLI_PERSONA_ID) return;
  await client.from('personas').delete().eq('user_id', userId).eq('id', personaId);
}

/**
 * Loads a shared built-in persona's system_prompt dynamically from `global_personas`
 * (read-only for all authenticated users via RLS). Never logs or persists the prompt.
 */
export async function fetchPersonaPromptFromSupabase(
  config: SupabaseConfig,
  personaId: string,
  userId?: string | null
): Promise<{ ok: true; systemPrompt: string; found: boolean } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const { data: globalRow, error: globalErr } = await client
      .from('global_personas')
      .select('id, system_prompt')
      .eq('id', personaId)
      .maybeSingle();

    if (!globalErr && globalRow) {
      return {
        ok: true,
        systemPrompt: typeof globalRow.system_prompt === 'string' ? globalRow.system_prompt : '',
        found: true,
      };
    }

    // Fallback to personal personas table strictly scoped to the signed-in user
    if (!userId) {
      return { ok: true, systemPrompt: '', found: false };
    }
    const { data, error } = await client
      .from('personas')
      .select('id, system_prompt')
      .eq('user_id', userId)
      .eq('id', personaId)
      .maybeSingle();
    if (error) {
      return { ok: false, error: error.message };
    }
    return {
      ok: true,
      systemPrompt: typeof data?.system_prompt === 'string' ? data.system_prompt : '',
      found: Boolean(data),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to load persona prompt from Supabase.',
    };
  }
}

export async function pushSlashCommandsToSupabase(
  config: SupabaseConfig,
  userId: string,
  commands: SlashCommand[]
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId || commands.length === 0) return;
  const rows = commands.map((c) => ({
    id: c.id,
    user_id: userId,
    trigger: c.trigger,
    label: c.label,
    description: c.description,
    template: c.template,
    is_builtin: Boolean(c.isBuiltin),
    updated_at: new Date().toISOString(),
  }));
  await client.from('slash_commands').upsert(rows, { onConflict: 'user_id,id' });
}

export async function deleteSlashCommandFromSupabase(
  config: SupabaseConfig,
  userId: string,
  commandId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('slash_commands').delete().eq('user_id', userId).eq('id', commandId);
}

function isMissingColumnError(
  error: { code?: string; message?: string } | null | undefined,
  columnName: string
): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  const col = columnName.toLowerCase();
  return (
    (error.code === '42703' || error.code === 'PGRST204' || msg.includes('schema cache')) &&
    (msg.includes(`'${col}'`) || msg.includes(`"${col}"`) || msg.includes(`.${col}`))
  );
}

export async function pushLicenseToSupabase(
  config: SupabaseConfig,
  userId: string,
  license: LicenseState
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Not authenticated.' };

  const normalizedSnapshot: LicenseState = {
    ...license,
    attempts: license.attempts.slice(0, 25),
    updatedAt: license.updatedAt ?? license.unlockedAt ?? Date.now(),
  };

  // Persist compact snapshot in Supabase Auth user_metadata (works with zero DB schema changes)
  const metaPromise = client.auth
    .updateUser({
      data: {
        lumina_license: compactLicenseForMetadata(normalizedSnapshot),
      },
    })
    .then(({ error }) => (error ? error.message : null))
    .catch((err) => (err instanceof Error ? err.message : 'Metadata sync failed.'));

  // Also persist full license + receipt history into user_settings.license if that column exists
  const dbPromise = (async (): Promise<string | null> => {
    const basePayload = {
      user_id: userId,
      license: normalizedSnapshot,
      updated_at: new Date().toISOString(),
    };
    let { error } = await client
      .from('user_settings')
      .upsert({ id: userId, ...basePayload }, { onConflict: 'user_id' });
    if (isMissingColumnError(error, 'id')) {
      const retry = await client
        .from('user_settings')
        .upsert(basePayload, { onConflict: 'user_id' });
      error = retry.error;
    }
    if (isMissingColumnError(error, 'license')) {
      return null;
    }
    return error ? error.message : null;
  })().catch((err) => (err instanceof Error ? err.message : 'Database sync failed.'));

  const [metaErr, dbErr] = await Promise.all([metaPromise, dbPromise]);
  if (metaErr && dbErr) {
    return { ok: false, error: `${metaErr} (${dbErr})` };
  }
  return { ok: true };
}

export async function pushUserSettingsToSupabase(
  config: SupabaseConfig,
  userId: string,
  settings: {
    agentSettings: AgentModeSettings;
    appearance: AppearanceSettings;
    toolSettings: ToolSettings;
    securitySettings: SecuritySettings;
    onboardingCompleted: boolean;
    license?: LicenseState;
  }
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  const basePayload: Record<string, unknown> = {
    user_id: userId,
    agent_settings: settings.agentSettings,
    appearance: settings.appearance,
    tool_settings: settings.toolSettings,
    security_settings: settings.securitySettings,
    onboarding_completed: Boolean(settings.onboardingCompleted),
    updated_at: new Date().toISOString(),
  };
  if (settings.license) {
    basePayload.license = {
      ...settings.license,
      attempts: settings.license.attempts.slice(0, 25),
      updatedAt: settings.license.updatedAt ?? settings.license.unlockedAt ?? Date.now(),
    };
  }

  let payloadWithId: Record<string, unknown> = { id: userId, ...basePayload };
  let { error } = await client
    .from('user_settings')
    .upsert(payloadWithId, { onConflict: 'user_id' });

  if (isMissingColumnError(error, 'license')) {
    const { license: _omit, ...withoutLicense } = basePayload;
    payloadWithId = { id: userId, ...withoutLicense };
    const retryNoLic = await client
      .from('user_settings')
      .upsert(payloadWithId, { onConflict: 'user_id' });
    error = retryNoLic.error;
    if (isMissingColumnError(error, 'id')) {
      await client.from('user_settings').upsert(withoutLicense, { onConflict: 'user_id' });
    }
    return;
  }

  if (isMissingColumnError(error, 'id')) {
    const retryNoId = await client
      .from('user_settings')
      .upsert(basePayload, { onConflict: 'user_id' });
    if (isMissingColumnError(retryNoId.error, 'license')) {
      const { license: _omit, ...withoutLicense } = basePayload;
      await client.from('user_settings').upsert(withoutLicense, { onConflict: 'user_id' });
    }
  }
}

export async function pushUsageStatsToSupabase(
  config: SupabaseConfig,
  userId: string,
  stats: UsageStats
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return;
  await client.from('usage_stats').upsert(
    {
      user_id: userId,
      total_messages: stats.totalMessages,
      total_tokens: stats.totalTokens,
      speed_samples_count: stats.speedSamplesCount,
      speed_tps_sum: stats.speedTpsSum,
      model_counts: stats.modelCounts,
      persona_counts: stats.personaCounts,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
}

// ============================================================
// Persona Marketplace (Free-Tier Optimized, Paginated 20/page)
// ============================================================

export async function fetchMarketplacePersonas(
  config: SupabaseConfig,
  params: {
    page: number;
    pageSize?: number;
    category: MarketplaceCategory;
    search: string;
    userId?: string | null;
  }
): Promise<
  | { ok: true; items: MarketplacePersona[]; totalCount: number; userPublishedCount: number }
  | { ok: false; error: string }
> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  const pageSize = params.pageSize ?? MARKETPLACE_LIMITS.PAGE_SIZE;
  const from = Math.max(0, (params.page - 1) * pageSize);
  const to = from + pageSize - 1;

  try {
    let query = client
      .from('marketplace_personas')
      .select(
        'id, user_id, name, short_description, category, system_prompt, author_name, imports_count, created_at',
        { count: 'exact' }
      )
      .order('imports_count', { ascending: false })
      .order('created_at', { ascending: false });

    if (params.category && params.category !== 'All') {
      query = query.eq('category', params.category);
    }
    const q = params.search.trim().replace(/[%_,().]/g, '');
    if (q) {
      query = query.or(`name.ilike.%${q}%,short_description.ilike.%${q}%`);
    }

    const [listRes, ownCountRes] = await Promise.all([
      query.range(from, to),
      params.userId
        ? client
            .from('marketplace_personas')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', params.userId)
        : Promise.resolve({ count: 0, error: null }),
    ]);

    if (listRes.error) return { ok: false, error: listRes.error.message };

    const items: MarketplacePersona[] = (listRes.data || []).map((row) => ({
      id: String(row.id),
      // Never expose other users' raw user_id values to client state or UI
      userId:
        row.user_id && params.userId && String(row.user_id) === params.userId
          ? String(row.user_id)
          : null,
      name: String(row.name),
      shortDescription: String(row.short_description || ''),
      category: (row.category || 'General') as MarketplacePersona['category'],
      systemPrompt: String(row.system_prompt || ''),
      authorName: String(row.author_name || 'Community'),
      importsCount: Number(row.imports_count || 0),
      createdAt: String(row.created_at || new Date().toISOString()),
    }));

    return {
      ok: true,
      items,
      totalCount: listRes.count ?? items.length,
      userPublishedCount: ownCountRes.count ?? 0,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to load marketplace personas.',
    };
  }
}

export async function publishMarketplacePersona(
  config: SupabaseConfig,
  userId: string,
  payload: {
    name: string;
    shortDescription: string;
    category: MarketplacePersona['category'];
    systemPrompt: string;
    authorName: string;
    currentUserPublishedCount: number;
  }
): Promise<{ ok: true; item: MarketplacePersona } | { ok: false; error: string }> {
  const check = validateMarketplacePersonaInput(payload);
  if (!check.ok) return check;

  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Sign in to publish personas.' };

  try {
    const { data, error } = await client
      .from('marketplace_personas')
      .insert({
        user_id: userId,
        name: payload.name.trim(),
        short_description: payload.shortDescription.trim(),
        category: payload.category,
        system_prompt: payload.systemPrompt.trim(),
        author_name: (payload.authorName.trim() || 'Anonymous').slice(0, 40),
      })
      .select(
        'id, user_id, name, short_description, category, system_prompt, author_name, imports_count, created_at'
      )
      .single();

    if (error) return { ok: false, error: error.message };
    return {
      ok: true,
      item: {
        id: String(data.id),
        userId: data.user_id ? String(data.user_id) : userId,
        name: String(data.name),
        shortDescription: String(data.short_description),
        category: (data.category || 'General') as MarketplacePersona['category'],
        systemPrompt: String(data.system_prompt),
        authorName: String(data.author_name || 'Community'),
        importsCount: Number(data.imports_count || 0),
        createdAt: String(data.created_at || new Date().toISOString()),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to publish persona.',
    };
  }
}

export async function deleteMarketplacePersona(
  config: SupabaseConfig,
  userId: string,
  personaId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Sign in required.' };
  try {
    const { error } = await client
      .from('marketplace_personas')
      .delete()
      .eq('id', personaId)
      .eq('user_id', userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete persona.',
    };
  }
}

export async function incrementMarketplacePersonaImports(
  config: SupabaseConfig,
  personaId: string
): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client || !isValidUuid(personaId)) return;
  try {
    await client.rpc('increment_marketplace_imports', { target_persona_id: personaId });
  } catch {
    // Non-critical counter update
  }
}

// ============================================================
// Feedback & Bug Reports
// ============================================================

export async function submitFeedbackToSupabase(
  config: SupabaseConfig,
  userId: string,
  category: FeedbackCategory,
  message: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const check = validateFeedbackInput({ category, message });
  if (!check.ok) return check;

  const client = getSupabaseClient(config);
  if (!client || !userId) return { ok: false, error: 'Sign in to submit feedback.' };

  try {
    const { error } = await client.from('feedback').insert({
      user_id: userId,
      category,
      message: message.trim(),
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to submit feedback.',
    };
  }
}
