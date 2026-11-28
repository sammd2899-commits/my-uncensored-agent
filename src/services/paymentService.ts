import type {
  IndianCardNetwork,
  IndianPaymentMethod,
  LicenseReceiptRecord,
  LifetimeLicensePlan,
} from '../types';

export const BACKEND_URL = 'https://lumina-payment-backend.onrender.com';
export const RAZORPAY_KEY_ID =
  typeof import.meta !== 'undefined' && import.meta.env
    ? String(import.meta.env.VITE_RAZORPAY_KEY_ID || '').trim()
    : '';
export const RAZORPAY_MERCHANT_NAME = 'Taryxon Ventures';
export const RAZORPAY_MERCHANT_DESCRIPTION = 'Lumina AI — Lifetime Access (One-Time)';

export type LivePaymentStage =
  | 'creating-order'
  | 'waking-server'
  | 'awaiting-checkout'
  | 'verifying'
  | 'redeeming-free';

export const LUMINA_LIFETIME_PLAN: LifetimeLicensePlan = {
  id: 'lumina-lifetime-inr',
  name: 'Lumina Lifetime Access',
  tagline: 'Pay Once, Use Unlimited Forever — Bring Your Own Free Kaggle GPU',
  priceInr: 159,
  gstRate: 0.0236,
  platformFeeInr: 0,
  benefits: [
    'Unlimited custom Kaggle Ngrok & OpenAI-compatible endpoints',
    'Unlimited Agent Mode prompt optimization & autonomous loops',
    'Guided Kaggle Free T4 x2 GPU setup wizard (zero monthly API bills)',
    'Full Gemini-style chat, Image Generation, Personas & encrypted backup',
    'One-time INR fee — zero subscriptions, zero credit limits, ever',
  ],
};

export interface IndianBankOption {
  code: string;
  shortName: string;
  fullName: string;
  accent: string;
}

export const POPULAR_INDIAN_BANKS: IndianBankOption[] = [
  { code: 'SBIN', shortName: 'SBI', fullName: 'State Bank of India', accent: '#1D4ED8' },
  { code: 'HDFC', shortName: 'HDFC', fullName: 'HDFC Bank', accent: '#B91C1C' },
  { code: 'ICIC', shortName: 'ICICI', fullName: 'ICICI Bank', accent: '#C2410C' },
  { code: 'UTIB', shortName: 'Axis', fullName: 'Axis Bank', accent: '#9D174D' },
  { code: 'KKBK', shortName: 'Kotak', fullName: 'Kotak Mahindra Bank', accent: '#DC2626' },
];

export const OTHER_INDIAN_BANKS: Array<{ code: string; name: string }> = [
  { code: 'BARB', name: 'Bank of Baroda' },
  { code: 'PUNB', name: 'Punjab National Bank (PNB)' },
  { code: 'CNRB', name: 'Canara Bank' },
  { code: 'UBIN', name: 'Union Bank of India' },
  { code: 'IDFB', name: 'IDFC FIRST Bank' },
  { code: 'YESB', name: 'YES Bank' },
  { code: 'INDB', name: 'IndusInd Bank' },
  { code: 'FDRL', name: 'Federal Bank' },
  { code: 'IDIB', name: 'Indian Bank' },
  { code: 'MAHB', name: 'Bank of Maharashtra' },
  { code: 'BKID', name: 'Bank of India' },
  { code: 'IOBA', name: 'Indian Overseas Bank' },
  { code: 'CITI', name: 'Citibank India' },
  { code: 'HSBC', name: 'HSBC India' },
  { code: 'SCBL', name: 'Standard Chartered India' },
];

export interface IndianUpiApp {
  id: 'gpay' | 'phonepe' | 'paytm' | 'bhim';
  name: string;
  handle: string;
  accent: string;
}

export const INDIAN_UPI_APPS: IndianUpiApp[] = [
  { id: 'gpay', name: 'Google Pay', handle: '@okaxis', accent: '#4285F4' },
  { id: 'phonepe', name: 'PhonePe', handle: '@ybl', accent: '#7C3AED' },
  { id: 'paytm', name: 'Paytm', handle: '@ptyes', accent: '#00BAF2' },
  { id: 'bhim', name: 'BHIM', handle: '@upi', accent: '#16A34A' },
];

export interface IndianWalletOption {
  id: 'paytm' | 'phonepe' | 'amazonpay';
  name: string;
  subtitle: string;
  accent: string;
}

export const INDIAN_WALLETS: IndianWalletOption[] = [
  { id: 'paytm', name: 'Paytm Wallet', subtitle: 'Instant OTP verify', accent: '#00BAF2' },
  { id: 'phonepe', name: 'PhonePe Wallet', subtitle: 'Fast 1-tap wallet pay', accent: '#5F259F' },
  { id: 'amazonpay', name: 'Amazon Pay', subtitle: 'Pay with Amazon Pay balance', accent: '#D97706' },
];

export interface InrOrderSummary {
  originalBaseInr: number;
  discountPercent: number;
  discountInr: number;
  subtotalInr: number;
  gstInr: number;
  platformFeeInr: number;
  totalInr: number;
  amountPaise: number;
  currency: 'INR';
}

export function calculateLifetimeOrderSummary(
  plan: LifetimeLicensePlan = LUMINA_LIFETIME_PLAN,
  discountPercent = 0
): InrOrderSummary {
  const originalBaseInr = Math.max(0, Math.round(plan.priceInr));
  const clampedDiscount = Math.min(100, Math.max(0, Number.isFinite(discountPercent) ? discountPercent : 0));

  if (clampedDiscount >= 100) {
    return {
      originalBaseInr,
      discountPercent: 100,
      discountInr: originalBaseInr,
      subtotalInr: 0,
      gstInr: 0,
      platformFeeInr: 0,
      totalInr: 0,
      amountPaise: 0,
      currency: 'INR',
    };
  }

  const subtotalInr =
    clampedDiscount > 0
      ? Math.round(originalBaseInr * (1 - clampedDiscount / 100))
      : originalBaseInr;
  const discountInr = Math.max(0, originalBaseInr - subtotalInr);
  const gstInr = subtotalInr > 0 ? Math.ceil(subtotalInr * plan.gstRate) : 0;
  const platformFeeInr = Number((plan.platformFeeInr || 0).toFixed(2));
  const totalInr = Number((subtotalInr + gstInr + platformFeeInr).toFixed(2));
  const amountPaise = Math.round(totalInr * 100);

  return {
    originalBaseInr,
    discountPercent: clampedDiscount,
    discountInr,
    subtotalInr,
    gstInr,
    platformFeeInr,
    totalInr,
    amountPaise,
    currency: 'INR',
  };
}

export function formatInr(amount: number, showDecimals = true): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(safe);
}

export function validateUpiId(raw: string): boolean {
  const trimmed = raw.trim();
  return /^[a-zA-Z0-9._-]{2,128}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(trimmed);
}

export function detectIndianCardNetwork(rawCardNumber: string): IndianCardNetwork {
  const digits = rawCardNumber.replace(/\D/g, '');
  if (!digits) return 'Unknown';
  // RuPay BIN ranges: 60, 65, 81, 82, 508, 353, 356
  if (/^(60|65|81|82|508|353|356)/.test(digits)) {
    return 'RuPay';
  }
  if (/^4/.test(digits)) {
    return 'Visa';
  }
  if (/^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d{2}|27[01]\d|2720)/.test(digits)) {
    return 'Mastercard';
  }
  return 'Unknown';
}

export function formatCardNumberInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function validateCardExpiry(raw: string): boolean {
  const match = raw.trim().match(/^(\d{2})\/(\d{2})$/);
  if (!match) return false;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return false;
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  return year > currentYear || (year === currentYear && month >= currentMonth);
}

export function buildUpiDeepLink(
  orderRef: string,
  plan: LifetimeLicensePlan = LUMINA_LIFETIME_PLAN,
  discountPercent = 0
): string {
  const summary = calculateLifetimeOrderSummary(plan, discountPercent);
  const params = new URLSearchParams({
    pa: 'lumina.lifetime@okhdfcbank',
    pn: 'Lumina AI India',
    tr: orderRef,
    tn: `${plan.name} (One-Time License)`,
    am: summary.totalInr.toFixed(2),
    cu: 'INR',
  });
  return `upi://pay?${params.toString()}`;
}

/**
 * Generates a deterministic 21x21 QR-style visual matrix (with authentic finder
 * patterns and timing lines) seeded from the live UPI payment URI so the QR preview
 * updates dynamically for every order reference.
 */
export function buildUpiQrMatrix(seedText: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const drawFinder = (top: number, left: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[top + r][left + c] = isBorder || isCore;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  // Deterministic PRNG seeded from UPI string
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const nextBit = () => {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    return ((hash >>> 0) & 1) === 1;
  };

  const inReserved = (r: number, c: number) => {
    const topLeft = r < 8 && c < 8;
    const topRight = r < 8 && c >= size - 8;
    const bottomLeft = r >= size - 8 && c < 8;
    const timing = r === 6 || c === 6;
    return topLeft || topRight || bottomLeft || timing;
  };

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!inReserved(r, c)) {
        grid[r][c] = nextBit();
      }
    }
  }

  return grid;
}

export function generateLicenseId(): string {
  const year = new Date().getFullYear();
  const blockA = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, 'X');
  const blockB = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, 'Y');
  return `LUM-LIFE-${year}-${blockA}-${blockB}`;
}

export function generateInvoiceNumber(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const suffix = Math.floor(10000 + Math.random() * 90000);
  return `LUM-INR-${y}${m}-${suffix}`;
}

export function createDemoOrderRef(): string {
  return `order_demo_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function createDemoPaymentRef(): string {
  return `pay_demo_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// -----------------------------------------------------------------------------
// Razorpay Checkout.js Dynamic Loader + Real Backend Integration Hooks
// -----------------------------------------------------------------------------

interface RazorpayHandlerResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayFailedEvent {
  error?: {
    code?: string;
    description?: string;
    reason?: string;
  };
}

interface RazorpayCheckoutInstance {
  open: () => void;
  on: (event: 'payment.failed', handler: (evt: RazorpayFailedEvent) => void) => void;
}

interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: 'INR';
  name: string;
  description: string;
  order_id: string;
  prefill?: {
    email?: string;
    contact?: string;
    method?: IndianPaymentMethod;
    vpa?: string;
  };
  theme?: { color?: string };
  config?: {
    display?: {
      blocks?: Record<
        string,
        {
          name: string;
          instruments: Array<{
            method: IndianPaymentMethod;
            issuers?: string[];
            wallets?: string[];
          }>;
        }
      >;
      sequence?: string[];
      preferences?: { show_default_blocks?: boolean };
    };
  };
  handler: (response: RazorpayHandlerResponse) => void;
  modal?: {
    ondismiss?: () => void;
  };
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayCheckoutInstance;
  }
}

const RAZORPAY_SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

export function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay Checkout requires a browser environment.'));
  }
  if (window.Razorpay) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_SCRIPT_SRC}"]`
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Failed to load Razorpay Checkout SDK.')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Razorpay Checkout SDK.'));
    document.head.appendChild(script);
  });
}

function normalizeBackendBaseUrl(raw?: string): string {
  const candidate = (raw || '').trim() || BACKEND_URL;
  const trimmed = candidate.replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Payment backend URL must be a valid https:// (or http://localhost) URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Payment backend URL must use http:// or https://.');
  }
  return trimmed;
}

export interface ReferralValidationResult {
  valid: boolean;
  code: string;
  discountPercent: number;
  message?: string;
}

export function prewarmPaymentServer(backendBaseUrl: string): void {
  try {
    const base = normalizeBackendBaseUrl(backendBaseUrl);
    void fetch(`${base}/`, { method: 'GET', mode: 'cors' }).catch(() => {
      // Best-effort silent pre-warm for Render free-tier cold start
    });
  } catch {
    // Ignore invalid URL during best-effort pre-warm
  }
}

export async function validateReferralCode(
  backendBaseUrl: string,
  rawCode: string,
  onWakingServer?: () => void
): Promise<ReferralValidationResult> {
  const code = rawCode.trim();
  if (!code) {
    return {
      valid: false,
      code: '',
      discountPercent: 0,
      message: 'Invalid referral code',
    };
  }

  const base = normalizeBackendBaseUrl(backendBaseUrl);
  const controller = new AbortController();
  const timeoutId =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 75000)
      : undefined;
  const coldStartTimer =
    typeof window !== 'undefined' && onWakingServer
      ? window.setTimeout(() => onWakingServer(), 3500)
      : undefined;

  const postValidate = () =>
    fetch(`${base}/api/payments/validate-referral`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code }),
    });

  try {
    let res: Response;
    try {
      res = await postValidate();
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        onWakingServer?.();
        await new Promise((r) => setTimeout(r, 2500));
        res = await postValidate();
      }
    } catch (firstErr) {
      if (firstErr instanceof Error && firstErr.name === 'AbortError') {
        throw firstErr;
      }
      // Retry once after a brief pause in case Render returned a cold-start connection reset
      onWakingServer?.();
      await new Promise((r) => setTimeout(r, 2500));
      res = await postValidate();
    }

    if (res.status === 404) {
      return {
        valid: false,
        code,
        discountPercent: 0,
        message: 'Referral endpoint not deployed on payment server yet. Push updated main.py to Render.',
      };
    }

    const data = (await res.json().catch(() => ({}))) as {
      valid?: boolean;
      discountPercent?: number;
      discount_percent?: number;
      discount?: number;
      percent_off?: number;
      free?: boolean;
      is_free?: boolean;
      isFree?: boolean;
      code?: string;
      message?: string;
      error?: string;
    };

    if (!res.ok || data.valid !== true) {
      return {
        valid: false,
        code,
        discountPercent: 0,
        message: 'Invalid referral code',
      };
    }

    const rawDiscount =
      typeof data.discountPercent === 'number'
        ? data.discountPercent
        : typeof data.discount_percent === 'number'
          ? data.discount_percent
          : typeof data.discount === 'number'
            ? data.discount
            : typeof data.percent_off === 'number'
              ? data.percent_off
              : data.free === true || data.is_free === true || data.isFree === true
                ? 100
                : 0;

    const discountPercent = Math.min(100, Math.max(0, Math.round(rawDiscount)));
    if (discountPercent <= 0) {
      return {
        valid: false,
        code,
        discountPercent: 0,
        message: 'Invalid referral code',
      };
    }

    return {
      valid: true,
      code: typeof data.code === 'string' && data.code.trim() ? data.code.trim() : code,
      discountPercent,
      message: typeof data.message === 'string' ? data.message : undefined,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        valid: false,
        code,
        discountPercent: 0,
        message: 'Payment server took too long to wake up. Please tap Apply again.',
      };
    }
    return {
      valid: false,
      code,
      discountPercent: 0,
      message: 'Could not reach payment server to validate referral code. Please retry.',
    };
  } finally {
    if (timeoutId !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
    if (coldStartTimer !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(coldStartTimer);
    }
  }
}

export async function redeemFreeReferral(
  backendBaseUrl: string,
  payload: {
    code: string;
    planId?: LifetimeLicensePlan['id'];
    userId?: string;
    userEmail?: string;
  },
  authToken?: string,
  onStageChange?: (stage: LivePaymentStage) => void
): Promise<LiveRazorpayLifetimeSuccess | LiveRazorpayLifetimeError> {
  const code = payload.code.trim();
  if (!code) {
    return { ok: false, error: 'A valid 100% off referral code is required.' };
  }

  const base = normalizeBackendBaseUrl(backendBaseUrl);
  const controller = new AbortController();
  const timeoutId =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 75000)
      : undefined;
  let coldStartTimer: number | undefined;

  try {
    onStageChange?.('redeeming-free');
    if (typeof window !== 'undefined' && onStageChange) {
      coldStartTimer = window.setTimeout(() => {
        onStageChange('waking-server');
      }, 3500);
    }

    const res = await fetch(`${base}/api/payments/redeem-free`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        code,
        planId: payload.planId || LUMINA_LIFETIME_PLAN.id,
        userId: payload.userId,
        userEmail: payload.userEmail,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Free referral redemption failed (HTTP ${res.status})${text ? `: ${text.slice(0, 180)}` : ''}`,
      };
    }

    const data = (await res.json()) as {
      verified?: boolean;
      licenseId?: string;
      license_id?: string;
      orderId?: string;
      order_id?: string;
      paymentId?: string;
      payment_id?: string;
      message?: string;
    };

    if (data.verified !== true) {
      return {
        ok: false,
        error:
          data.message ||
          'Referral code could not be verified by backend. Lifetime License was not issued.',
      };
    }

    const resolvedLicense = (data.licenseId || data.license_id || '').trim() || generateLicenseId();
    const resolvedOrderId =
      (data.orderId || data.order_id || '').trim() || `order_ref_${Date.now().toString(36)}`;
    const resolvedPaymentId =
      (data.paymentId || data.payment_id || '').trim() || `ref_free_${Date.now().toString(36)}`;

    return {
      ok: true,
      orderId: resolvedOrderId,
      paymentId: resolvedPaymentId,
      licenseId: resolvedLicense,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        error:
          'Payment server took too long to wake up (timed out after 75s). Please tap Retry — it should respond immediately now.',
      };
    }
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Could not reach payment server: ${err.message}`
          : 'Could not reach payment server. Please retry.',
    };
  } finally {
    if (timeoutId !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
    if (coldStartTimer !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(coldStartTimer);
    }
  }
}

export interface CreateOrderResponse {
  order_id: string;
  amount: number; // in paise
  currency: 'INR';
  key_id?: string;
}

export async function createRazorpayOrder(
  backendBaseUrl: string,
  payload: {
    referralCode?: string | null;
    planId?: LifetimeLicensePlan['id'];
    method?: IndianPaymentMethod;
    userId?: string;
    userEmail?: string;
  },
  authToken?: string
): Promise<CreateOrderResponse> {
  const base = normalizeBackendBaseUrl(backendBaseUrl);
  const controller = new AbortController();
  const timeoutId =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 75000)
      : undefined;

  const appliedCode = payload.referralCode ? payload.referralCode.trim() : null;

  let res: Response;
  try {
    res = await fetch(`${base}/api/payments/create-order`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        referral_code: appliedCode || null,
      }),
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'Payment server took too long to wake up (timed out after 75s). Please tap Retry — it should respond immediately now.'
      );
    }
    throw new Error(
      err instanceof Error
        ? `Could not reach payment server: ${err.message}`
        : 'Could not reach payment server. Please retry.'
    );
  } finally {
    if (timeoutId !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `Create-order failed (HTTP ${res.status})${text ? `: ${text.slice(0, 180)}` : ''}`
    );
  }

  const rawData = (await res.json()) as {
    order_id?: string;
    id?: string;
    amount?: number | string;
    currency?: string;
    key_id?: string;
    key?: string;
    order?: { id?: string; amount?: number | string; currency?: string };
  };
  const resolvedOrderId = rawData.order_id || rawData.id || rawData.order?.id;
  if (!resolvedOrderId || typeof resolvedOrderId !== 'string') {
    throw new Error('Backend /api/payments/create-order did not return a valid order_id.');
  }

  const rawAmount = rawData.amount ?? rawData.order?.amount;
  const resolvedAmount = typeof rawAmount === 'string' ? Number(rawAmount) : rawAmount;
  if (typeof resolvedAmount !== 'number' || !Number.isFinite(resolvedAmount) || resolvedAmount <= 0) {
    throw new Error('Backend /api/payments/create-order did not return a valid order amount.');
  }

  return {
    order_id: resolvedOrderId,
    amount: Math.round(resolvedAmount),
    currency: 'INR',
    key_id:
      typeof rawData.key_id === 'string' && rawData.key_id.trim()
        ? rawData.key_id.trim()
        : typeof rawData.key === 'string' && rawData.key.trim()
          ? rawData.key.trim()
          : undefined,
  };
}

export interface VerifyPaymentResponse {
  verified: boolean;
  licenseId?: string;
  message?: string;
}

export async function verifyRazorpayPayment(
  backendBaseUrl: string,
  payload: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
    planId: LifetimeLicensePlan['id'];
    userId?: string;
  },
  authToken?: string
): Promise<VerifyPaymentResponse> {
  const base = normalizeBackendBaseUrl(backendBaseUrl);
  const res = await fetch(`${base}/api/payments/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `Payment verification failed (HTTP ${res.status})${text ? `: ${text.slice(0, 180)}` : ''}`
    );
  }

  const data = (await res.json()) as Partial<VerifyPaymentResponse> & { license_id?: string };
  const rawLicense = data.licenseId || data.license_id;
  return {
    verified: data.verified === true,
    licenseId: typeof rawLicense === 'string' && rawLicense.trim() ? rawLicense.trim() : undefined,
    message: typeof data.message === 'string' ? data.message : undefined,
  };
}

export interface LiveRazorpayLifetimeSuccess {
  ok: true;
  orderId: string;
  paymentId: string;
  licenseId: string;
}

export interface LiveRazorpayLifetimeError {
  ok: false;
  orderId?: string;
  cancelled?: boolean;
  error: string;
}

/**
 * Full Live/Test Razorpay Checkout flow for the One-Time Lifetime Unlock:
 * 1. Dynamically loads https://checkout.razorpay.com/v1/checkout.js
 * 2. Calls POST {BACKEND_URL}/api/payments/create-order for the one-time INR amount
 * 3. Opens Razorpay Checkout restricted strictly to India (upi, card, netbanking, wallet)
 * 4. Calls POST {BACKEND_URL}/api/payments/verify to confirm signature & issue permanent License ID
 */
export async function executeLiveRazorpayLifetimePayment(params: {
  backendBaseUrl?: string;
  plan?: LifetimeLicensePlan;
  method: IndianPaymentMethod;
  upiId?: string;
  referralCode?: string | null;
  discountPercent?: number;
  userId?: string;
  userEmail?: string;
  authToken?: string;
  onOrderCreated?: (orderId: string) => void;
  onStageChange?: (stage: LivePaymentStage) => void;
}): Promise<LiveRazorpayLifetimeSuccess | LiveRazorpayLifetimeError> {
  const plan = params.plan ?? LUMINA_LIFETIME_PLAN;
  const effectiveBackendUrl = (params.backendBaseUrl || '').trim() || BACKEND_URL;

  let coldStartTimer: number | undefined;
  try {
    params.onStageChange?.('creating-order');
    if (typeof window !== 'undefined') {
      // Friendly cold-start indicator if Render free tier takes > 3.5s to wake up
      coldStartTimer = window.setTimeout(() => {
        params.onStageChange?.('waking-server');
      }, 3500);
    }

    const [, order] = await Promise.all([
      loadRazorpayCheckoutScript(),
      createRazorpayOrder(
        effectiveBackendUrl,
        {
          referralCode: params.referralCode || null,
        },
        params.authToken
      ),
    ]);

    if (coldStartTimer !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(coldStartTimer);
      coldStartTimer = undefined;
    }

    if (!window.Razorpay) {
      return { ok: false, error: 'Razorpay Checkout SDK failed to initialize.' };
    }

    params.onOrderCreated?.(order.order_id);
    params.onStageChange?.('awaiting-checkout');

    const envKeyId =
      typeof import.meta !== 'undefined' && import.meta.env
        ? String(import.meta.env.VITE_RAZORPAY_KEY_ID || '').trim()
        : '';
    const keyId = (order.key_id || envKeyId || RAZORPAY_KEY_ID).trim();

    if (!keyId || !/^rzp_(live|test)_[A-Za-z0-9]+$/.test(keyId)) {
      return {
        ok: false,
        orderId: order.order_id,
        error:
          'Razorpay Key ID is not configured yet. Set VITE_RAZORPAY_KEY_ID in Settings → Secrets (or return key_id from your Render backend), and keep RAZORPAY_KEY_SECRET strictly on your Render backend.',
      };
    }

    const checkoutResponse = await new Promise<
      | { ok: true; response: RazorpayHandlerResponse }
      | { ok: false; cancelled?: boolean; error: string }
    >((resolve) => {
      let settled = false;
      const RazorpayCtor = window.Razorpay!;
      const rzp = new RazorpayCtor({
        key: keyId,
        amount: order.amount,
        currency: 'INR',
        name: RAZORPAY_MERCHANT_NAME,
        description: RAZORPAY_MERCHANT_DESCRIPTION,
        order_id: order.order_id,
        prefill: {
          email: params.userEmail || undefined,
          method: params.method,
          ...(params.method === 'upi' && params.upiId && validateUpiId(params.upiId)
            ? { vpa: params.upiId.trim() }
            : {}),
        },
        theme: { color: '#1A73E8' },
        // Strictly restrict Razorpay popup to Indian payment methods only
        config: {
          display: {
            blocks: {
              indian_methods: {
                name: 'Pay in INR (₹) — Indian Methods',
                instruments: [
                  { method: 'upi' },
                  { method: 'card', issuers: ['RUPAY', 'VISA', 'MASTERCARD'] },
                  { method: 'netbanking' },
                  { method: 'wallet', wallets: ['paytm', 'phonepe', 'amazonpay'] },
                ],
              },
            },
            sequence: ['block.indian_methods'],
            preferences: { show_default_blocks: false },
          },
        },
        handler: (response) => {
          if (settled) return;
          settled = true;
          resolve({ ok: true, response });
        },
        modal: {
          ondismiss: () => {
            if (settled) return;
            settled = true;
            resolve({
              ok: false,
              cancelled: true,
              error: 'Checkout window closed before payment completion.',
            });
          },
        },
      });

      rzp.on('payment.failed', (evt) => {
        if (settled) return;
        settled = true;
        resolve({
          ok: false,
          error:
            evt?.error?.description ||
            evt?.error?.reason ||
            'Payment was declined by your bank or UPI app.',
        });
      });

      rzp.open();
    });

    if (!checkoutResponse.ok) {
      return {
        ok: false,
        orderId: order.order_id,
        cancelled: checkoutResponse.cancelled,
        error: checkoutResponse.error,
      };
    }

    params.onStageChange?.('verifying');

    const verification = await verifyRazorpayPayment(
      effectiveBackendUrl,
      {
        razorpay_order_id: checkoutResponse.response.razorpay_order_id,
        razorpay_payment_id: checkoutResponse.response.razorpay_payment_id,
        razorpay_signature: checkoutResponse.response.razorpay_signature,
        planId: plan.id,
        userId: params.userId,
      },
      params.authToken
    );

    if (!verification.verified) {
      return {
        ok: false,
        orderId: order.order_id,
        error:
          verification.message ||
          'Payment signature could not be verified by backend. Lifetime License was not issued.',
      };
    }

    return {
      ok: true,
      orderId: checkoutResponse.response.razorpay_order_id,
      paymentId: checkoutResponse.response.razorpay_payment_id,
      licenseId: verification.licenseId || generateLicenseId(),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unexpected payment gateway error.',
    };
  } finally {
    if (coldStartTimer !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(coldStartTimer);
    }
  }
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildLicenseReceiptHtml(record: LicenseReceiptRecord): string {
  const dateStr = new Date(record.createdAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return `<!DOCTYPE html>
<html lang="en-IN">
<head>
  <meta charset="UTF-8" />
  <title>Lumina Lifetime License Receipt — ${escapeHtml(record.invoiceNumber)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f1115; color: #e3e3e3; padding: 32px; margin: 0; }
    .card { max-width: 640px; margin: 0 auto; background: #1e1f20; border: 1px solid #333537; border-radius: 16px; padding: 28px; }
    .row { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; border-bottom: 1px solid #2d2f31; font-size: 14px; }
    .row:last-child { border-bottom: none; }
    .muted { color: #9aa0a6; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
    .total { font-size: 18px; font-weight: 700; color: #ffffff; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 600; background: #14532d; color: #86efac; }
  </style>
</head>
<body>
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px;">
      <div>
        <h1 style="margin:0;font-size:22px;">Lumina AI — Lifetime License Receipt</h1>
        <div class="muted" style="font-size:13px;margin-top:4px;">${escapeHtml(RAZORPAY_MERCHANT_NAME)} · One-Time INR (₹) Tax Invoice · RBI Compliant</div>
      </div>
      <span class="badge">${escapeHtml(record.status === 'Paid' ? 'Lifetime Active' : record.status)}</span>
    </div>
    <div class="row"><span class="muted">License ID</span><span class="mono">${escapeHtml(record.licenseId)}</span></div>
    <div class="row"><span class="muted">Invoice Number</span><span class="mono">${escapeHtml(record.invoiceNumber)}</span></div>
    <div class="row"><span class="muted">Date &amp; Time (IST)</span><span>${escapeHtml(dateStr)}</span></div>
    <div class="row"><span class="muted">Order ID</span><span class="mono">${escapeHtml(record.orderId)}</span></div>
    <div class="row"><span class="muted">Payment ID</span><span class="mono">${escapeHtml(record.paymentId)}</span></div>
    <div class="row"><span class="muted">Licensed Account</span><span>${escapeHtml(record.userEmail || 'Local Workspace User')}</span></div>
    <div class="row"><span class="muted">Plan</span><span>${escapeHtml(record.planName)} (Unlimited Forever)</span></div>
    <div class="row"><span class="muted">Payment Method</span><span>${escapeHtml(record.methodLabel)}</span></div>
    <div class="row"><span class="muted">Mode</span><span>${escapeHtml(record.mode === 'demo' ? 'Demo / Sandbox Preview' : 'Razorpay Gateway')}</span></div>
    ${record.referralCode ? `<div class="row"><span class="muted">Referral Code</span><span class="mono">${escapeHtml(record.referralCode)}${record.discountPercent ? ` (${escapeHtml(String(record.discountPercent))}% OFF)` : ''}</span></div>` : ''}
    <div class="row"><span class="muted">One-Time License Fee (INR)</span><span class="mono">${escapeHtml(formatInr(record.subtotalInr, false))}</span></div>
    <div class="row"><span class="muted">GST &amp; Gateway Charge</span><span class="mono">${escapeHtml(formatInr(record.gstInr, false))}</span></div>
    <div class="row total"><span>Total Paid (INR)</span><span class="mono">${escapeHtml(formatInr(record.totalInr, false))}</span></div>
  </div>
</body>
</html>`;
}

export function downloadLicenseReceiptFile(record: LicenseReceiptRecord): void {
  const html = buildLicenseReceiptHtml(record);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${record.invoiceNumber.toLowerCase()}.html`;
  a.click();
  URL.revokeObjectURL(url);
}
