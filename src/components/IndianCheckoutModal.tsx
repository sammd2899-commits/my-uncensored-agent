import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Cpu,
  CreditCard,
  Download,
  IndianRupee,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AuthUserProfile,
  IndianPaymentMethod,
  LicenseReceiptRecord,
  PaymentMode,
} from '../types';
import {
  BACKEND_URL,
  buildUpiDeepLink,
  buildUpiQrMatrix,
  calculateLifetimeOrderSummary,
  createDemoOrderRef,
  createDemoPaymentRef,
  detectIndianCardNetwork,
  downloadLicenseReceiptFile,
  executeLiveRazorpayLifetimePayment,
  formatCardNumberInput,
  formatInr,
  generateInvoiceNumber,
  generateLicenseId,
  INDIAN_UPI_APPS,
  INDIAN_WALLETS,
  LUMINA_LIFETIME_PLAN,
  OTHER_INDIAN_BANKS,
  POPULAR_INDIAN_BANKS,
  RAZORPAY_MERCHANT_NAME,
  redeemFreeReferral,
  validateCardExpiry,
  validateReferralCode,
  validateUpiId,
} from '../services/paymentService';
import type { LivePaymentStage } from '../services/paymentService';

type CheckoutPhase = 'idle' | 'processing' | 'success' | 'failed';

interface IndianCheckoutModalProps {
  open: boolean;
  paymentMode: PaymentMode;
  backendUrl: string;
  authUser: AuthUserProfile | null;
  onClose: () => void;
  onBackToPlan: () => void;
  onTogglePaymentMode: (mode: PaymentMode) => void;
  onPaymentSuccess: (record: LicenseReceiptRecord) => void;
  onPaymentFailed: (record: LicenseReceiptRecord) => void;
  onLaunchKaggleWizard: () => void;
}

const PAYMENT_TABS: Array<{
  id: IndianPaymentMethod;
  label: string;
  icon: typeof Smartphone;
}> = [
  { id: 'upi', label: 'UPI', icon: Smartphone },
  { id: 'card', label: 'Cards', icon: CreditCard },
  { id: 'netbanking', label: 'NetBanking', icon: Building2 },
  { id: 'wallet', label: 'Wallets', icon: Wallet },
];

const CONFETTI_PIECES = [
  { x: -110, y: -70, color: '#4285F4', rotate: -35 },
  { x: -75, y: -95, color: '#34A853', rotate: 40 },
  { x: -35, y: -110, color: '#FBBC04', rotate: -20 },
  { x: 15, y: -112, color: '#EA4335', rotate: 28 },
  { x: 65, y: -92, color: '#9B72CB', rotate: -48 },
  { x: 108, y: -68, color: '#4285F4', rotate: 52 },
  { x: -90, y: -25, color: '#34A853', rotate: 18 },
  { x: 92, y: -28, color: '#FBBC04', rotate: -30 },
  { x: -50, y: -55, color: '#EA4335', rotate: 64 },
  { x: 48, y: -58, color: '#9B72CB', rotate: -62 },
];

function UpiBrandIcon({ appId }: { appId: 'gpay' | 'phonepe' | 'paytm' | 'bhim' }) {
  if (appId === 'gpay') {
    return (
      <svg
        viewBox="0 0 24 24"
        className="w-5 h-5 shrink-0 rounded-md bg-white p-0.5 shadow-2xs"
        aria-hidden="true"
      >
        <path
          fill="#4285F4"
          d="M21.35 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.26a4.5 4.5 0 0 1-1.95 2.95v2.45h3.16c1.85-1.7 2.88-4.21 2.88-7.26z"
        />
        <path
          fill="#34A853"
          d="M12 21.75c2.63 0 4.84-.87 6.46-2.36l-3.16-2.45c-.88.59-2 .94-3.3.94-2.54 0-4.69-1.72-5.46-4.02H3.28v2.53A9.75 9.75 0 0 0 12 21.75z"
        />
        <path
          fill="#FBBC05"
          d="M6.54 13.86a5.86 5.86 0 0 1 0-3.72V7.61H3.28a9.75 9.75 0 0 0 0 8.78l3.26-2.53z"
        />
        <path
          fill="#EA4335"
          d="M12 6.12c1.43 0 2.72.49 3.73 1.46l2.8-2.8C16.83 3.2 14.63 2.25 12 2.25A9.75 9.75 0 0 0 3.28 7.61l3.26 2.53C7.31 7.84 9.46 6.12 12 6.12z"
        />
      </svg>
    );
  }
  if (appId === 'phonepe') {
    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
        <rect width="24" height="24" rx="6" fill="#5F259F" />
        <path
          fill="#FFFFFF"
          d="M7.2 8.2h9.6v1.6h-1.8v6.9h-1.8v-2.2c-.5.2-1.1.3-1.7.3-2 0-3.2-1.1-3.2-3.1V9.8H7.2V8.2zm2.9 1.6v1.8c0 1.1.6 1.6 1.6 1.6.6 0 1.1-.1 1.5-.4V9.8h-3.1zm1.8-4.1 2.7 2h-2l-1.9-1.4 1.2-.6z"
        />
      </svg>
    );
  }
  if (appId === 'paytm') {
    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
        <rect width="24" height="24" rx="6" fill="#FFFFFF" />
        <rect x="0.75" y="0.75" width="22.5" height="22.5" rx="5.25" fill="none" stroke="#E2E8F0" />
        <path
          fill="#002970"
          d="M4.2 15.6V8.4h3.5c1.7 0 2.8.9 2.8 2.4s-1.1 2.4-2.8 2.4H6.1v2.4H4.2zm1.9-4h1.4c.7 0 1.1-.3 1.1-.8s-.4-.8-1.1-.8H6.1v1.6z"
        />
        <path
          fill="#00BAF2"
          d="M11.6 15.6V8.4h3.6c1.6 0 2.7.9 2.7 2.3 0 .9-.4 1.6-1.2 2l1.6 2.9h-2.1l-1.4-2.5h-1.3v2.5h-1.9zm1.9-4h1.5c.6 0 1-.3 1-.8s-.4-.8-1-.8h-1.5v1.6z"
        />
        <rect x="18.6" y="13.5" width="1.8" height="2.1" rx="0.4" fill="#00BAF2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
      <rect width="24" height="24" rx="6" fill="#FFFFFF" />
      <rect x="0.75" y="0.75" width="22.5" height="22.5" rx="5.25" fill="none" stroke="#E2E8F0" />
      <path fill="#FF8C00" d="M7.2 5.2 14 12l-6.8 6.8 2.3-6.8-2.3-6.8z" />
      <path fill="#138808" d="M11.4 5.2 18.2 12l-6.8 6.8 2.3-6.8-2.3-6.8z" />
    </svg>
  );
}

export function IndianCheckoutModal({
  open,
  paymentMode,
  backendUrl,
  authUser,
  onClose,
  onBackToPlan,
  onTogglePaymentMode,
  onPaymentSuccess,
  onPaymentFailed,
  onLaunchKaggleWizard,
}: IndianCheckoutModalProps) {
  const [method, setMethod] = useState<IndianPaymentMethod>('upi');
  const [phase, setPhase] = useState<CheckoutPhase>('idle');
  const [liveStage, setLiveStage] = useState<LivePaymentStage>('creating-order');
  const [serverWaitSeconds, setServerWaitSeconds] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(300); // 5-minute UPI approval countdown
  const [orderRef, setOrderRef] = useState(() => createDemoOrderRef());
  const [validationError, setValidationError] = useState<string | null>(null);
  const [failureMessage, setFailureMessage] = useState<string>('');
  const [completedRecord, setCompletedRecord] = useState<LicenseReceiptRecord | null>(null);
  const [autoLaunchCanceled, setAutoLaunchCanceled] = useState(false);

  // UPI state
  const [upiId, setUpiId] = useState('');
  const [selectedUpiApp, setSelectedUpiApp] = useState<string>('gpay');

  // Card state (ephemeral only — NEVER persisted to localStorage or history)
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [cardName, setCardName] = useState('');

  // NetBanking state
  const [selectedBankCode, setSelectedBankCode] = useState<string>('HDFC');
  const [otherBankCode, setOtherBankCode] = useState<string>('');

  // Wallet state
  const [selectedWallet, setSelectedWallet] = useState<'paytm' | 'phonepe' | 'amazonpay'>('paytm');

  // Referral / Promo code state
  const [referralInput, setReferralInput] = useState('');
  const [appliedReferral, setAppliedReferral] = useState<{
    code: string;
    discountPercent: number;
  } | null>(null);
  const [validatingReferral, setValidatingReferral] = useState(false);
  const [referralWakingServer, setReferralWakingServer] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);

  const autoApproveTimerRef = useRef<number | null>(null);
  const upiInputRef = useRef<HTMLInputElement | null>(null);
  const clearSensitiveFields = () => {
    setCardNumber('');
    setCardExpiry('');
    setCardCvv('');
    setCardName('');
  };

  // Reset modal state whenever opened
  useEffect(() => {
    if (!open) {
      clearSensitiveFields();
      if (autoApproveTimerRef.current) {
        window.clearTimeout(autoApproveTimerRef.current);
        autoApproveTimerRef.current = null;
      }
      return;
    }
    setMethod('upi');
    setSelectedUpiApp('gpay');
    setPhase('idle');
    setLiveStage('creating-order');
    setServerWaitSeconds(0);
    setSecondsLeft(300);
    setOrderRef(createDemoOrderRef());
    setValidationError(null);
    setFailureMessage('');
    setCompletedRecord(null);
    setAutoLaunchCanceled(false);
    setReferralInput('');
    setAppliedReferral(null);
    setValidatingReferral(false);
    setReferralWakingServer(false);
    setReferralError(null);
    clearSensitiveFields();
  }, [open]);

  // Automatically launch Post-Payment Kaggle Free GPU Setup Wizard shortly after payment verifies
  useEffect(() => {
    if (!open || phase !== 'success' || autoLaunchCanceled) return;
    const id = window.setTimeout(() => {
      onLaunchKaggleWizard();
    }, 2400);
    return () => window.clearTimeout(id);
  }, [open, phase, autoLaunchCanceled, onLaunchKaggleWizard]);

  // Escape key handler
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && phase !== 'processing') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, phase, onClose]);

  // 5-minute countdown timer + Render cold-start elapsed seconds during processing
  useEffect(() => {
    if (phase !== 'processing') return;
    const id = window.setInterval(() => {
      setServerWaitSeconds((prev) => prev + 1);
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          handleRecordFailure(
            'UPI / gateway confirmation timed out after 5 minutes. No amount was deducted.'
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const summary = useMemo(
    () =>
      calculateLifetimeOrderSummary(
        LUMINA_LIFETIME_PLAN,
        appliedReferral?.discountPercent ?? 0
      ),
    [appliedReferral]
  );

  const isFreeUnlock = Boolean(appliedReferral && summary.totalInr === 0);

  const upiDeepLink = useMemo(
    () =>
      buildUpiDeepLink(
        orderRef,
        LUMINA_LIFETIME_PLAN,
        appliedReferral?.discountPercent ?? 0
      ),
    [orderRef, appliedReferral]
  );

  const qrMatrix = useMemo(() => buildUpiQrMatrix(upiDeepLink), [upiDeepLink]);

  const detectedCardNetwork = useMemo(
    () => detectIndianCardNetwork(cardNumber),
    [cardNumber]
  );

  const formattedTimer = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(
    secondsLeft % 60
  ).padStart(2, '0')}`;

  const resolveMethodLabel = (): string => {
    if (method === 'upi') {
      const appName =
        selectedUpiApp === 'other'
          ? 'Other UPI Apps'
          : INDIAN_UPI_APPS.find((a) => a.id === selectedUpiApp)?.name || 'UPI';
      return upiId.trim() ? `UPI · ${upiId.trim()}` : `UPI QR · ${appName}`;
    }
    if (method === 'card') {
      const digits = cardNumber.replace(/\D/g, '');
      const last4 = digits.slice(-4) || '••••';
      const net = detectedCardNetwork === 'Unknown' ? 'Indian Card' : detectedCardNetwork;
      return `${net} •••• ${last4}`;
    }
    if (method === 'netbanking') {
      const code = otherBankCode || selectedBankCode;
      const popular = POPULAR_INDIAN_BANKS.find((b) => b.code === code);
      const other = OTHER_INDIAN_BANKS.find((b) => b.code === code);
      return `NetBanking · ${popular?.shortName || other?.name || code}`;
    }
    const walletName = INDIAN_WALLETS.find((w) => w.id === selectedWallet)?.name || 'Wallet';
    return walletName;
  };

  const handleUpiChipClick = (appId: string, handle: string) => {
    setSelectedUpiApp(appId);
    setValidationError(null);
    const trimmed = upiId.trim();
    if (!trimmed) {
      const defaultPrefix = authUser?.email
        ? authUser.email.split('@')[0].replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 20) || 'user'
        : 'lumina.user';
      setUpiId(`${defaultPrefix}${handle}`);
    } else if (trimmed.includes('@')) {
      setUpiId(`${trimmed.split('@')[0]}${handle}`);
    } else {
      setUpiId(`${trimmed}${handle}`);
    }
  };

  const handleOtherUpiClick = () => {
    setSelectedUpiApp('other');
    setValidationError(null);
    window.requestAnimationFrame(() => {
      upiInputRef.current?.focus();
    });
  };

  const handleApplyReferral = async () => {
    const trimmed = referralInput.trim();
    if (!trimmed) {
      setReferralError('Invalid referral code');
      setAppliedReferral(null);
      return;
    }
    setValidatingReferral(true);
    setReferralWakingServer(false);
    setReferralError(null);

    const res = await validateReferralCode(
      backendUrl || BACKEND_URL,
      trimmed,
      () => setReferralWakingServer(true)
    );

    setValidatingReferral(false);
    setReferralWakingServer(false);

    if (!res.valid) {
      setAppliedReferral(null);
      setReferralError(res.message || 'Invalid referral code');
      return;
    }

    setAppliedReferral({
      code: res.code,
      discountPercent: res.discountPercent,
    });
    setReferralInput(res.code);
    setReferralError(null);
    setValidationError(null);
  };

  const handleRemoveReferral = () => {
    setAppliedReferral(null);
    setReferralInput('');
    setReferralError(null);
    setReferralWakingServer(false);
  };

  const handleRecordSuccess = (
    finalOrderId: string,
    finalPaymentId: string,
    finalLicenseId: string
  ) => {
    if (autoApproveTimerRef.current) {
      window.clearTimeout(autoApproveTimerRef.current);
      autoApproveTimerRef.current = null;
    }

    const record: LicenseReceiptRecord = {
      id: `lic-rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      licenseId: finalLicenseId,
      invoiceNumber: generateInvoiceNumber(),
      orderId: finalOrderId,
      paymentId: finalPaymentId,
      planId: LUMINA_LIFETIME_PLAN.id,
      planName: LUMINA_LIFETIME_PLAN.name,
      subtotalInr: summary.subtotalInr,
      gstInr: summary.gstInr,
      platformFeeInr: summary.platformFeeInr,
      totalInr: summary.totalInr,
      currency: 'INR',
      method,
      methodLabel:
        isFreeUnlock && appliedReferral
          ? `Referral Code · ${appliedReferral.code}`
          : resolveMethodLabel(),
      referralCode: appliedReferral?.code,
      discountPercent: appliedReferral?.discountPercent,
      status: 'Paid',
      mode: isFreeUnlock ? 'live' : paymentMode,
      userEmail: authUser?.email,
      createdAt: Date.now(),
    };

    clearSensitiveFields();
    setCompletedRecord(record);
    setPhase('success');
    onPaymentSuccess(record);
  };

  const handleRecordFailure = (reason: string, finalOrderId?: string) => {
    if (autoApproveTimerRef.current) {
      window.clearTimeout(autoApproveTimerRef.current);
      autoApproveTimerRef.current = null;
    }

    const failedRecord: LicenseReceiptRecord = {
      id: `lic-rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      licenseId: 'NOT-ISSUED',
      invoiceNumber: generateInvoiceNumber(),
      orderId: finalOrderId || orderRef,
      paymentId: 'N/A',
      planId: LUMINA_LIFETIME_PLAN.id,
      planName: LUMINA_LIFETIME_PLAN.name,
      subtotalInr: summary.subtotalInr,
      gstInr: summary.gstInr,
      platformFeeInr: summary.platformFeeInr,
      totalInr: summary.totalInr,
      currency: 'INR',
      method,
      methodLabel: resolveMethodLabel(),
      status: 'Failed',
      mode: paymentMode,
      userEmail: authUser?.email,
      createdAt: Date.now(),
      failureReason: reason,
    };

    clearSensitiveFields();
    setFailureMessage(reason);
    setPhase('failed');
    onPaymentFailed(failedRecord);
  };

  const validateBeforePay = (): boolean => {
    setValidationError(null);
    if (isFreeUnlock) {
      return true;
    }
    if (paymentMode === 'live') {
      if (method === 'upi' && upiId.trim() && !validateUpiId(upiId)) {
        setValidationError('Enter a valid UPI ID (e.g., name@okaxis) or leave it blank to use QR in Razorpay.');
        return false;
      }
      return true;
    }

    if (method === 'upi') {
      if (upiId.trim() && !validateUpiId(upiId)) {
        setValidationError('Enter a valid Indian UPI ID such as name@okaxis, user@ybl, or phone@ptyes.');
        return false;
      }
      return true;
    }

    if (method === 'card') {
      const digits = cardNumber.replace(/\D/g, '');
      if (digits.length < 13 || digits.length > 16) {
        setValidationError('Enter a valid 16-digit Indian RuPay, Visa, or Mastercard number.');
        return false;
      }
      if (detectedCardNetwork === 'Unknown') {
        setValidationError('Only Indian RuPay, Visa, and Mastercard debit/credit cards are supported.');
        return false;
      }
      if (!validateCardExpiry(cardExpiry)) {
        setValidationError('Enter a valid future expiry date in MM/YY format.');
        return false;
      }
      if (!/^\d{3}$/.test(cardCvv.trim())) {
        setValidationError('Enter a valid 3-digit CVV.');
        return false;
      }
      if (!cardName.trim()) {
        setValidationError('Enter the cardholder name as printed on the card.');
        return false;
      }
      return true;
    }

    if (method === 'netbanking') {
      if (!otherBankCode && !selectedBankCode) {
        setValidationError('Select an Indian bank to continue with NetBanking.');
        return false;
      }
      return true;
    }

    return true;
  };

  const handlePayNow = async () => {
    if (!validateBeforePay()) return;

    const freshOrder = createDemoOrderRef();
    setSecondsLeft(300);
    setServerWaitSeconds(0);

    // 100% OFF referral code: bypass Razorpay completely and verify/redeem via backend /redeem-free
    if (isFreeUnlock && appliedReferral) {
      setOrderRef('');
      setLiveStage('redeeming-free');
      setPhase('processing');

      const result = await redeemFreeReferral(
        backendUrl || BACKEND_URL,
        {
          code: appliedReferral.code,
          planId: LUMINA_LIFETIME_PLAN.id,
          userId: authUser?.id,
          userEmail: authUser?.email,
        },
        undefined,
        (stage) => setLiveStage(stage)
      );

      if (result.ok) {
        handleRecordSuccess(result.orderId, result.paymentId, result.licenseId);
      } else {
        handleRecordFailure(result.error, result.orderId || freshOrder);
      }
      return;
    }

    setOrderRef(paymentMode === 'live' ? '' : freshOrder);
    setLiveStage('creating-order');
    setPhase('processing');

    if (paymentMode === 'live') {
      const result = await executeLiveRazorpayLifetimePayment({
        backendBaseUrl: backendUrl || BACKEND_URL,
        plan: LUMINA_LIFETIME_PLAN,
        method,
        upiId,
        referralCode: appliedReferral?.code || null,
        discountPercent: appliedReferral?.discountPercent ?? 0,
        userId: authUser?.id,
        userEmail: authUser?.email,
        onOrderCreated: (createdOrderId) => setOrderRef(createdOrderId),
        onStageChange: (stage) => setLiveStage(stage),
      });

      if (result.ok) {
        handleRecordSuccess(result.orderId, result.paymentId, result.licenseId);
      } else {
        handleRecordFailure(result.error, result.orderId || freshOrder);
      }
      return;
    }

    // Demo / Sandbox Preview Mode: keep the waiting screen active for realistic review
    // (user can click "Approve Payment Now" or "Simulate Failure", or let auto-confirm finish)
    autoApproveTimerRef.current = window.setTimeout(() => {
      handleRecordSuccess(freshOrder, createDemoPaymentRef(), generateLicenseId());
    }, 8000);
  };

  const handleRetry = () => {
    setPhase('idle');
    setValidationError(null);
    setFailureMessage('');
    setSecondsLeft(300);
    setOrderRef(createDemoOrderRef());
  };

  const modalNode = (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="indian-checkout-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (phase !== 'processing') onClose();
            }}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full sm:max-w-4xl max-h-[94dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-[#131314]/95 backdrop-blur-xl border border-[#DDE3EA] dark:border-[#333537] shadow-2xl overflow-hidden"
          >
            {/* Top Bar */}
            <div className="px-5 sm:px-6 py-4 border-b border-[#DDE3EA] dark:border-[#333537] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {phase === 'idle' && (
                  <button
                    type="button"
                    onClick={onBackToPlan}
                    aria-label="Back to lifetime plan"
                    className="min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] transition-colors cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                    <span className="font-medium text-[#1A73E8] dark:text-[#8AB4F8]">
                      INR (₹) One-Time Checkout
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">
                      {paymentMode === 'demo' ? 'Demo / Sandbox Preview' : 'Razorpay Gateway'}
                    </span>
                  </div>
                  <h2
                    id="indian-checkout-title"
                    className="text-base sm:text-lg font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] truncate"
                  >
                    {LUMINA_LIFETIME_PLAN.name} — Pay Once, Unlimited Forever
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {phase === 'idle' && (
                  <div
                    role="group"
                    aria-label="Checkout mode"
                    className="hidden sm:inline-flex items-center p-0.5 rounded-lg bg-[#F0F4F9] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537]"
                  >
                    <button
                      type="button"
                      onClick={() => onTogglePaymentMode('demo')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        paymentMode === 'demo'
                          ? 'bg-white dark:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3]'
                          : 'text-[#5F6368] dark:text-[#9AA0A6]'
                      }`}
                    >
                      Demo
                    </button>
                    <button
                      type="button"
                      onClick={() => onTogglePaymentMode('live')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        paymentMode === 'live'
                          ? 'bg-white dark:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3]'
                          : 'text-[#5F6368] dark:text-[#9AA0A6]'
                      }`}
                    >
                      Live
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  disabled={phase === 'processing'}
                  aria-label="Close checkout"
                  className="min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
              {/* IDLE STATE */}
              {phase === 'idle' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Left: Indian Payment Methods */}
                  <div className="lg:col-span-7 space-y-5">
                    {isFreeUnlock && appliedReferral && (
                      <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 flex items-start gap-3">
                        <Sparkles className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
                        <div className="space-y-0.5 text-xs sm:text-sm">
                          <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                            No payment required — 100% OFF referral ({appliedReferral.code}) applied
                          </div>
                          <p className="text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                            Your total payable is ₹0. Click{' '}
                            <strong className="text-[#1F1F1F] dark:text-[#E3E3E3]">
                              Activate Free Lifetime Access
                            </strong>{' '}
                            to verify your code and unlock Lifetime Pro immediately.
                          </p>
                        </div>
                      </div>
                    )}
                    {/* Method Tabs */}
                    <div
                      role="tablist"
                      aria-label="Indian payment methods"
                      className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl bg-[#F0F4F9] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537]"
                    >
                      {PAYMENT_TABS.map((tab) => {
                        const Icon = tab.icon;
                        const active = method === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => {
                              setMethod(tab.id);
                              setValidationError(null);
                            }}
                            className={`h-11 px-2 rounded-xl text-xs sm:text-[0.875rem] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-white dark:bg-[#282A2C] text-[#1A73E8] dark:text-[#8AB4F8] shadow-xs border border-[#DDE3EA]/70 dark:border-[#3A3C3F]'
                                : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span>{tab.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Method Content Surface */}
                    <div className="rounded-2xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-5 space-y-5">
                      {/* A) UPI (Default) */}
                      {method === 'upi' && (
                        <div className="space-y-5">
                          <div className="flex flex-col sm:flex-row gap-5 items-center sm:items-start">
                            {/* Dynamic UPI QR Code Preview */}
                            <div className="shrink-0 flex flex-col items-center">
                              <div className="p-3 rounded-2xl bg-white border border-[#DDE3EA] shadow-xs">
                                <svg
                                  viewBox="0 0 21 21"
                                  className="w-36 h-36"
                                  role="img"
                                  aria-label={`UPI QR Code for ${formatInr(summary.totalInr)}`}
                                >
                                  <rect width="21" height="21" fill="#FFFFFF" />
                                  {qrMatrix.map((row, rIdx) =>
                                    row.map((filled, cIdx) =>
                                      filled ? (
                                        <rect
                                          key={`${rIdx}-${cIdx}`}
                                          x={cIdx}
                                          y={rIdx}
                                          width={1}
                                          height={1}
                                          fill="#111827"
                                        />
                                      ) : null
                                    )
                                  )}
                                </svg>
                              </div>
                              <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                <QrCode className="w-3.5 h-3.5 text-[#4285F4]" />
                                <span>Scan with any Indian UPI App</span>
                              </div>
                            </div>

                            {/* UPI ID Input & Quick-Tap App Chips */}
                            <div className="flex-1 min-w-0 w-full space-y-4">
                              <div>
                                <div className="text-sm font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                                  Pay via UPI ID / QR (Instant)
                                </div>
                                <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 leading-relaxed">
                                  Zero convenience fee. Select your UPI app or enter your VPA
                                  below to receive a collect request.
                                </p>
                              </div>

                              {/* Quick-Tap Chips: Google Pay, PhonePe, Paytm, BHIM + Other UPI Apps */}
                              <div className="space-y-2">
                                <div className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                  Quick-Select Indian UPI App
                                </div>
                                <div className="grid grid-cols-2 gap-2.5">
                                  {INDIAN_UPI_APPS.map((app) => {
                                    const active = selectedUpiApp === app.id;
                                    return (
                                      <button
                                        key={app.id}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => handleUpiChipClick(app.id, app.handle)}
                                        className={`h-11 px-3 rounded-xl border text-xs sm:text-[0.8125rem] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                                          active
                                            ? 'bg-[#4285F4]/12 border-[#4285F4] text-[#1A73E8] dark:text-[#8AB4F8]'
                                            : 'bg-[#F8FAFD] dark:bg-[#131314] border-[#DDE3EA] dark:border-[#333537] text-[#1F1F1F] dark:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                                        }`}
                                      >
                                        <UpiBrandIcon appId={app.id} />
                                        <span className="whitespace-nowrap">{app.name}</span>
                                      </button>
                                    );
                                  })}

                                  <button
                                    type="button"
                                    aria-pressed={selectedUpiApp === 'other'}
                                    onClick={handleOtherUpiClick}
                                    className={`col-span-2 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer flex flex-col items-start justify-center gap-0.5 ${
                                      selectedUpiApp === 'other'
                                        ? 'bg-[#4285F4]/12 border-[#4285F4] text-[#1A73E8] dark:text-[#8AB4F8]'
                                        : 'bg-[#F8FAFD] dark:bg-[#131314] border-[#DDE3EA] dark:border-[#333537] text-[#1F1F1F] dark:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                                    }`}
                                  >
                                    <span className="text-xs sm:text-[0.8125rem] font-semibold leading-tight">
                                      Other UPI Apps
                                    </span>
                                    <span className="text-[11px] font-normal text-[#5F6368] dark:text-[#9AA0A6] leading-snug">
                                      Navi, Slice, CRED, Amazon Pay &amp; more
                                    </span>
                                  </button>
                                </div>
                              </div>

                              {/* UPI ID Textbox */}
                              <div>
                                <label
                                  htmlFor="checkout-upi-id"
                                  className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                                >
                                  Enter UPI ID
                                </label>
                                <input
                                  ref={upiInputRef}
                                  id="checkout-upi-id"
                                  type="text"
                                  value={upiId}
                                  onChange={(e) => {
                                    setUpiId(e.target.value);
                                    setValidationError(null);
                                  }}
                                  placeholder="Enter UPI ID (e.g., name@okaxis)"
                                  autoComplete="off"
                                  className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFD] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* B) Indian Debit / Credit Cards */}
                      {method === 'card' && (
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="text-[0.96875rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                                Indian Debit / Credit Card
                              </h3>
                              <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                                Supports RuPay, Visa &amp; Mastercard issued by Indian banks (RBI 3DS OTP).
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                              {(['RuPay', 'Visa', 'Mastercard'] as const).map((net) => {
                                const detected = detectedCardNetwork === net;
                                return (
                                  <span
                                    key={net}
                                    className={`px-2 py-1 rounded-md border transition-colors ${
                                      detected
                                        ? 'bg-[#1A73E8] border-[#1A73E8] text-white'
                                        : 'bg-[#F0F4F9] dark:bg-[#131314] border-[#DDE3EA] dark:border-[#333537] text-[#5F6368] dark:text-[#9AA0A6]'
                                    }`}
                                  >
                                    {net}
                                  </span>
                                );
                              })}
                            </div>
                          </div>

                          {paymentMode === 'live' ? (
                            <div className="p-4 rounded-xl bg-[#F8FAFD] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                              In <strong className="text-[#1F1F1F] dark:text-[#E3E3E3]">Live / Test Gateway</strong>{' '}
                              mode, card details are collected securely inside Razorpay&apos;s
                              PCI-DSS hosted checkout popup. Click Pay below to launch Razorpay.
                            </div>
                          ) : (
                            <div className="space-y-3.5">
                              <div>
                                <div className="flex items-center justify-between mb-1.5">
                                  <label
                                    htmlFor="checkout-card-number"
                                    className="text-[0.875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]"
                                  >
                                    Card Number
                                  </label>
                                  {detectedCardNetwork !== 'Unknown' && (
                                    <span className="text-xs font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
                                      Detected: {detectedCardNetwork}
                                    </span>
                                  )}
                                </div>
                                <input
                                  id="checkout-card-number"
                                  type="text"
                                  inputMode="numeric"
                                  value={cardNumber}
                                  onChange={(e) => {
                                    setCardNumber(formatCardNumberInput(e.target.value));
                                    setValidationError(null);
                                  }}
                                  placeholder="6074 8812 3456 7890"
                                  autoComplete="cc-number"
                                  className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFD] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/60 dark:placeholder:text-[#9AA0A6]/50 focus:outline-none focus:border-[#4285F4]"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor="checkout-card-name"
                                  className="block text-[0.875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                                >
                                  Name on Card
                                </label>
                                <input
                                  id="checkout-card-name"
                                  type="text"
                                  value={cardName}
                                  onChange={(e) => {
                                    setCardName(e.target.value);
                                    setValidationError(null);
                                  }}
                                  placeholder="Aarav Sharma"
                                  autoComplete="cc-name"
                                  className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFD] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:text-[#5F6368]/60 dark:placeholder:text-[#9AA0A6]/50 focus:outline-none focus:border-[#4285F4]"
                                />
                              </div>

                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label
                                    htmlFor="checkout-card-expiry"
                                    className="block text-[0.875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                                  >
                                    Expiry (MM/YY)
                                  </label>
                                  <input
                                    id="checkout-card-expiry"
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={5}
                                    value={cardExpiry}
                                    onChange={(e) => {
                                      const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                                      const formatted =
                                        digits.length > 2
                                          ? `${digits.slice(0, 2)}/${digits.slice(2)}`
                                          : digits;
                                      setCardExpiry(formatted);
                                      setValidationError(null);
                                    }}
                                    placeholder="08/29"
                                    autoComplete="cc-exp"
                                    className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFD] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                                  />
                                </div>

                                <div>
                                  <label
                                    htmlFor="checkout-card-cvv"
                                    className="block text-[0.875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                                  >
                                    CVV
                                  </label>
                                  <input
                                    id="checkout-card-cvv"
                                    type="password"
                                    inputMode="numeric"
                                    maxLength={3}
                                    value={cardCvv}
                                    onChange={(e) => {
                                      setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 3));
                                      setValidationError(null);
                                    }}
                                    placeholder="•••"
                                    autoComplete="cc-csc"
                                    className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFD] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                                  />
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* C) Indian NetBanking */}
                      {method === 'netbanking' && (
                        <div className="space-y-4">
                          <div>
                            <h3 className="text-[0.96875rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                              Indian NetBanking
                            </h3>
                            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                              Select your bank to authorize your one-time INR payment.
                            </p>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                            {POPULAR_INDIAN_BANKS.map((bank) => {
                              const active = !otherBankCode && selectedBankCode === bank.code;
                              return (
                                <button
                                  key={bank.code}
                                  type="button"
                                  onClick={() => {
                                    setSelectedBankCode(bank.code);
                                    setOtherBankCode('');
                                    setValidationError(null);
                                  }}
                                  className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 text-center transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#4285F4]/12 border-[#4285F4] text-[#1A73E8] dark:text-[#8AB4F8]'
                                      : 'bg-[#F8FAFD] dark:bg-[#131314] border-[#DDE3EA] dark:border-[#333537] text-[#1F1F1F] dark:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                                  }`}
                                >
                                  <span
                                    className="w-8 h-8 rounded-lg text-white text-[11px] font-bold flex items-center justify-center shrink-0"
                                    style={{ backgroundColor: bank.accent }}
                                  >
                                    {bank.shortName.slice(0, 3)}
                                  </span>
                                  <span className="text-xs font-medium">{bank.shortName}</span>
                                </button>
                              );
                            })}
                          </div>

                          <div>
                            <label
                              htmlFor="checkout-other-bank"
                              className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
                            >
                              Other Indian Banks
                            </label>
                            <select
                              id="checkout-other-bank"
                              value={otherBankCode}
                              onChange={(e) => {
                                setOtherBankCode(e.target.value);
                                setValidationError(null);
                              }}
                              className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFD] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
                            >
                              <option value="">Select another Indian bank...</option>
                              {OTHER_INDIAN_BANKS.map((bank) => (
                                <option key={bank.code} value={bank.code}>
                                  {bank.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}

                      {/* D) Indian Wallets */}
                      {method === 'wallet' && (
                        <div className="space-y-4">
                          <div>
                            <h3 className="text-[0.96875rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                              Indian Wallets
                            </h3>
                            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                              Pay instantly in INR with your linked mobile wallet.
                            </p>
                          </div>

                          <div className="space-y-2.5">
                            {INDIAN_WALLETS.map((wallet) => {
                              const active = selectedWallet === wallet.id;
                              return (
                                <button
                                  key={wallet.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedWallet(wallet.id);
                                    setValidationError(null);
                                  }}
                                  className={`w-full p-3.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#4285F4]/12 border-[#4285F4]'
                                      : 'bg-[#F8FAFD] dark:bg-[#131314] border-[#DDE3EA] dark:border-[#333537] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                                  }`}
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <span
                                      className="w-9 h-9 rounded-xl text-white text-xs font-bold flex items-center justify-center shrink-0"
                                      style={{ backgroundColor: wallet.accent }}
                                    >
                                      {wallet.name.slice(0, 2).toUpperCase()}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="text-sm font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                                        {wallet.name}
                                      </div>
                                      <div className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                                        {wallet.subtitle}
                                      </div>
                                    </div>
                                  </div>
                                  <span
                                    className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                      active
                                        ? 'border-[#1A73E8]'
                                        : 'border-[#9AA0A6]/60'
                                    }`}
                                  >
                                    {active && (
                                      <span className="w-2 h-2 rounded-full bg-[#1A73E8]" />
                                    )}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {validationError && (
                        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-400 flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{validationError}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right: Referral Code + Order Summary */}
                  <div className="lg:col-span-5 space-y-4">
                    {/* Referral / Promo Code Box (above Order Summary) */}
                    <div className="rounded-2xl bg-[#F8FAFD] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="checkout-referral-code"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]"
                        >
                          <Tag className="w-3.5 h-3.5 text-[#4285F4] shrink-0" />
                          <span>Have a Referral Code?</span>
                        </label>
                        {appliedReferral && (
                          <button
                            type="button"
                            onClick={handleRemoveReferral}
                            className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          id="checkout-referral-code"
                          type="text"
                          value={referralInput}
                          disabled={validatingReferral || Boolean(appliedReferral)}
                          onChange={(e) => {
                            setReferralInput(e.target.value);
                            if (referralError) setReferralError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !appliedReferral && !validatingReferral) {
                              e.preventDefault();
                              void handleApplyReferral();
                            }
                          }}
                          placeholder="Enter referral code"
                          autoComplete="off"
                          className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-sm font-mono text-[#1F1F1F] dark:text-[#E3E3E3] placeholder:font-sans placeholder:text-[#5F6368]/65 dark:placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4] disabled:opacity-65"
                        />
                        {appliedReferral ? (
                          <button
                            type="button"
                            onClick={handleRemoveReferral}
                            className="h-10 px-3.5 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-xs font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            Remove
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={validatingReferral || !referralInput.trim()}
                            onClick={() => void handleApplyReferral()}
                            className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            {validatingReferral ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Checking</span>
                              </>
                            ) : (
                              <span>Apply</span>
                            )}
                          </button>
                        )}
                      </div>

                      {validatingReferral && referralWakingServer && (
                        <div className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-[#4285F4] shrink-0" />
                          <span>Waking up payment server... (usually 15–45s on first request)</span>
                        </div>
                      )}

                      {referralError && (
                        <div
                          role="alert"
                          className="text-xs font-medium text-rose-600 dark:text-rose-400 flex items-center gap-1.5"
                        >
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{referralError}</span>
                        </div>
                      )}

                      {appliedReferral && (
                        <div
                          data-testid="referral-applied-badge"
                          className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                            appliedReferral.discountPercent >= 100
                              ? 'bg-gradient-to-r from-amber-500/15 via-emerald-500/15 to-emerald-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300'
                              : 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {appliedReferral.discountPercent >= 100 ? (
                            <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          )}
                          <span>
                            {appliedReferral.discountPercent >= 100
                              ? '100% OFF Applied — Free Lifetime Access!'
                              : `${appliedReferral.discountPercent}% OFF Applied`}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Order Summary Card */}
                    <div className="rounded-2xl bg-[#F8FAFD] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-5 space-y-4">
                      <div>
                        <div className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                          Order Summary (INR ₹)
                        </div>
                        <div className="text-base font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] mt-0.5">
                          {LUMINA_LIFETIME_PLAN.name}
                        </div>
                        <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium mt-0.5">
                          Pay once · Unlimited forever · No subscriptions
                        </div>
                      </div>

                      <div className="space-y-2.5 pt-3 border-t border-[#DDE3EA] dark:border-[#333537] text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#5F6368] dark:text-[#9AA0A6]">
                            One-Time License Fee
                          </span>
                          <span className="font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2">
                            {summary.discountPercent > 0 && (
                              <span className="text-xs line-through text-[#5F6368] dark:text-[#9AA0A6]">
                                {formatInr(summary.originalBaseInr, false)}
                              </span>
                            )}
                            <span>{formatInr(summary.subtotalInr, false)}</span>
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#5F6368] dark:text-[#9AA0A6]">
                            GST &amp; Gateway Charge
                          </span>
                          <span className="font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                            {formatInr(summary.gstInr, false)}
                          </span>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[#DDE3EA] dark:border-[#333537] flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                          Total Payable (INR)
                        </span>
                        <span className="text-xl font-bold font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                          {formatInr(summary.totalInr, false)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handlePayNow()}
                        className={`w-full h-12 px-4 rounded-xl text-white text-[0.9375rem] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                          isFreeUnlock
                            ? 'bg-emerald-600 hover:bg-emerald-700 shadow-lg shadow-emerald-600/20'
                            : 'bg-[#1A73E8] hover:bg-[#1765CC]'
                        }`}
                      >
                        {isFreeUnlock ? (
                          <>
                            <Sparkles className="w-4 h-4 shrink-0" />
                            <span>Activate Free Lifetime Access</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-4 h-4 shrink-0" />
                            <span>
                              Pay {formatInr(summary.totalInr, false)} &amp; Unlock Lifetime
                            </span>
                          </>
                        )}
                      </button>

                      {/* Razorpay RBI Trust Badge */}
                      <div className="pt-2 border-t border-[#DDE3EA] dark:border-[#333537] flex items-center gap-2.5 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                        <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0" />
                        <div>
                          <div className="font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                            {isFreeUnlock
                              ? 'Verified Referral Unlock · No Card Required'
                              : 'Secured by Razorpay · RBI Compliant'}
                          </div>
                          <div className="text-[11px]">
                            {isFreeUnlock
                              ? 'Server-verified 100% off code unlocks Lifetime Pro immediately'
                              : '256-bit TLS encrypted Indian Rupee (₹) one-time payment'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* PROCESSING / WAITING FOR SERVER OR GATEWAY CONFIRMATION */}
              {phase === 'processing' && (
                <div className="max-w-lg mx-auto py-8 px-4 text-center space-y-5">
                  <div className="mx-auto w-20 h-20 rounded-full bg-[#4285F4]/12 border border-[#4285F4]/30 flex items-center justify-center">
                    <Loader2 className="w-10 h-10 text-[#4285F4] animate-spin" />
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                      {liveStage === 'redeeming-free'
                        ? 'Activating Free Lifetime Access...'
                        : paymentMode === 'live' || isFreeUnlock
                          ? liveStage === 'waking-server'
                            ? 'Waking up payment server...'
                            : liveStage === 'creating-order'
                              ? 'Connecting to Payment Server...'
                              : liveStage === 'verifying'
                                ? 'Verifying Payment Signature...'
                                : 'Waiting for Razorpay Confirmation'
                          : method === 'upi'
                            ? 'Waiting for UPI Approval'
                            : 'Waiting for Gateway Confirmation'}
                    </h3>
                    <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                      {liveStage === 'redeeming-free'
                        ? 'Verifying your 100% off referral code with the backend and unlocking Lifetime Pro...'
                        : paymentMode === 'live' || isFreeUnlock
                          ? liveStage === 'waking-server'
                            ? isFreeUnlock
                              ? 'Our free-tier payment server is waking up from standby — this can take 15–45 seconds on the first request. Please keep this window open; your Free Lifetime Access will unlock automatically.'
                              : 'Our free-tier payment server is waking up from standby — this can take 15–45 seconds on the first request. Please keep this window open; Razorpay Checkout will open automatically.'
                            : liveStage === 'creating-order'
                              ? `Creating your secure INR order with ${RAZORPAY_MERCHANT_NAME}...`
                              : liveStage === 'verifying'
                                ? 'Confirming your payment signature with the backend and unlocking Lifetime Pro...'
                                : `Complete your ${formatInr(summary.totalInr, false)} payment in the Razorpay popup for ${RAZORPAY_MERCHANT_NAME}. Lifetime Pro unlocks automatically once verified.`
                          : `Approve the ${formatInr(summary.totalInr, false)} request for ${resolveMethodLabel()} in your app.`}
                    </p>
                  </div>

                  {(paymentMode === 'live' || isFreeUnlock) &&
                  (liveStage === 'creating-order' ||
                    liveStage === 'waking-server' ||
                    liveStage === 'redeeming-free') ? (
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F0F4F9] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-sm font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                      <Clock className="w-4 h-4 text-[#4285F4]" />
                      <span>
                        {liveStage === 'waking-server'
                          ? `${serverWaitSeconds}s elapsed · Usually 15–45s`
                          : `Connecting (${serverWaitSeconds}s)...`}
                      </span>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F0F4F9] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-sm font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                      <Clock className="w-4 h-4 text-[#4285F4]" />
                      <span>Expires in {formattedTimer}</span>
                    </div>
                  )}

                  <div className="text-xs font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                    {orderRef
                      ? `Order Ref: ${orderRef}`
                      : `Gateway: ${(backendUrl || BACKEND_URL).replace(/^https?:\/\//, '')}`}
                  </div>

                  {paymentMode === 'demo' && !isFreeUnlock && (
                    <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleRecordSuccess(
                            orderRef,
                            createDemoPaymentRef(),
                            generateLicenseId()
                          )
                        }
                        className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Approve Payment Now</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleRecordFailure(
                            'Payment declined by bank / UPI app (Demo simulation).'
                          )
                        }
                        className="h-11 px-4 rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-sm font-medium transition-colors cursor-pointer"
                      >
                        Simulate Failure
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* PAYMENT VERIFIED & LIFETIME UNLOCKED STATE */}
              {phase === 'success' && completedRecord && (
                <div className="relative max-w-lg mx-auto py-6 px-4 text-center space-y-5 overflow-hidden">
                  {/* Confetti Burst */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1/2 top-20 -translate-x-1/2"
                  >
                    {CONFETTI_PIECES.map((piece, idx) => (
                      <motion.span
                        key={idx}
                        initial={{ opacity: 1, x: 0, y: 0, scale: 0.4, rotate: 0 }}
                        animate={{
                          opacity: [1, 1, 0],
                          x: piece.x,
                          y: piece.y,
                          scale: [0.4, 1.1, 0.8],
                          rotate: piece.rotate,
                        }}
                        transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute w-2.5 h-2.5 rounded-xs"
                        style={{ backgroundColor: piece.color }}
                      />
                    ))}
                  </div>

                  <motion.div
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                    className="mx-auto w-20 h-20 rounded-full bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-500"
                  >
                    <CheckCircle2 className="w-11 h-11" />
                  </motion.div>

                  <div className="space-y-1.5">
                    <h3 className="text-xl sm:text-2xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                      {completedRecord.totalInr === 0
                        ? 'Referral Verified & Lifetime Access Unlocked!'
                        : 'Payment Verified & Lifetime Access Unlocked!'}
                    </h3>
                    <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6]">
                      Your permanent{' '}
                      <strong className="text-emerald-600 dark:text-emerald-400">
                        Lifetime Pro ✓
                      </strong>{' '}
                      license is active. Next, connect your free Kaggle T4 x2 GPU in 4 guided steps.
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#F8FAFD] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-4 text-left space-y-2 text-xs sm:text-[0.875rem]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#5F6368] dark:text-[#9AA0A6]">License ID</span>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        {completedRecord.licenseId}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#5F6368] dark:text-[#9AA0A6]">Amount Paid</span>
                      <span className="font-mono font-semibold tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                        {completedRecord.totalInr === 0
                          ? '₹0 (100% Off Referral)'
                          : `${formatInr(completedRecord.totalInr, false)} (One-Time)`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#5F6368] dark:text-[#9AA0A6]">Method</span>
                      <span className="text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
                        {completedRecord.methodLabel}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#5F6368] dark:text-[#9AA0A6]">Payment ID</span>
                      <span className="font-mono text-[#5F6368] dark:text-[#9AA0A6] truncate">
                        {completedRecord.paymentId}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAutoLaunchCanceled(true);
                        downloadLicenseReceiptFile(completedRecord);
                      }}
                      className="h-11 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-[#4285F4]" />
                      <span>Download Receipt</span>
                    </button>
                    <button
                      type="button"
                      onClick={onLaunchKaggleWizard}
                      className="h-11 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Cpu className="w-4 h-4" />
                      <span>Setup Your Own Kaggle GPU</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>

                  {!autoLaunchCanceled && (
                    <div className="text-xs text-[#5F6368] dark:text-[#9AA0A6] flex items-center justify-center gap-2">
                      <span>Opening Kaggle Free GPU Setup Wizard automatically...</span>
                      <button
                        type="button"
                        onClick={() => setAutoLaunchCanceled(true)}
                        className="text-[#1A73E8] dark:text-[#8AB4F8] hover:underline cursor-pointer"
                      >
                        Stay here
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* PAYMENT FAILED STATE */}
              {phase === 'failed' && (
                <div className="max-w-lg mx-auto py-8 px-4 text-center space-y-5">
                  <div className="mx-auto w-20 h-20 rounded-full bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-500">
                    <AlertCircle className="w-10 h-10" />
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                      Payment Failed
                    </h3>
                    <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                      {failureMessage || 'We could not verify your INR payment. No charges were captured.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleRetry}
                      className="h-11 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Retry Payment</span>
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="h-11 px-4 rounded-xl bg-[#F0F4F9] dark:bg-[#282A2C] text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Trust Bar */}
            <div className="px-5 sm:px-6 py-3 border-t border-[#DDE3EA] dark:border-[#333537] bg-[#F8FAFD] dark:bg-[#1E1F20]/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5F6368] dark:text-[#9AA0A6] shrink-0">
              <span>Secured by Razorpay · RBI Compliant · 256-bit TLS Encrypted INR Checkout</span>
              <span className="font-mono">Currency Locked: INR (₹)</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalNode, document.body);
}
