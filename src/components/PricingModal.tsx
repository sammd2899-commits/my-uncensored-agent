import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Cpu,
  IndianRupee,
  Infinity as InfinityIcon,
  Receipt,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { LicenseState, PaymentMode } from '../types';
import {
  calculateLifetimeOrderSummary,
  formatInr,
  LUMINA_LIFETIME_PLAN,
} from '../services/paymentService';

interface PricingModalProps {
  open: boolean;
  license: LicenseState;
  onClose: () => void;
  onProceedToCheckout: () => void;
  onTogglePaymentMode: (mode: PaymentMode) => void;
  onOpenLicenseReceipt: () => void;
  onOpenKaggleWizard: () => void;
}

export function PricingModal({
  open,
  license,
  onClose,
  onProceedToCheckout,
  onTogglePaymentMode,
  onOpenLicenseReceipt,
  onOpenKaggleWizard,
}: PricingModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const summary = calculateLifetimeOrderSummary(LUMINA_LIFETIME_PLAN);

  const modalNode = (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lifetime-pricing-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-[#131314]/95 backdrop-blur-xl border border-[#DDE3EA] dark:border-[#333537] shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 sm:px-7 py-5 border-b border-[#DDE3EA] dark:border-[#333537] flex items-start justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                  <span className="font-medium text-[#1A73E8] dark:text-[#8AB4F8]">
                    India (INR ₹)
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>One-Time Fee · No Subscriptions</span>
                  <span aria-hidden="true">·</span>
                  <span>No Credit Limits</span>
                </div>
                <h2
                  id="lifetime-pricing-title"
                  className="text-xl sm:text-2xl font-semibold tracking-tight text-[#1F1F1F] dark:text-[#E3E3E3] mt-1"
                >
                  {license.unlocked
                    ? 'Lifetime Pro Active'
                    : 'Unlock Lumina Lifetime Access'}
                </h2>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close lifetime license modal"
                className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-6 space-y-5">
              {/* Demo / Live Gateway Preview Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DDE3EA] dark:border-[#333537]">
                <div className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                  {license.unlocked ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Lifetime Pro ✓ · Unlimited ({license.licenseId})
                      </span>
                    </span>
                  ) : (
                    <span>
                      Current status:{' '}
                      <strong className="text-[#1F1F1F] dark:text-[#E3E3E3]">
                        Free Preview
                      </strong>{' '}
                      — Unlock once to connect unlimited Kaggle GPU endpoints.
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div
                    role="group"
                    aria-label="Payment gateway mode"
                    className="inline-flex items-center p-1 rounded-xl bg-[#F0F4F9] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537]"
                  >
                    <button
                      type="button"
                      onClick={() => onTogglePaymentMode('demo')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        license.paymentMode === 'demo'
                          ? 'bg-white dark:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3] shadow-xs'
                          : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                      }`}
                    >
                      Demo / Sandbox
                    </button>
                    <button
                      type="button"
                      onClick={() => onTogglePaymentMode('live')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        license.paymentMode === 'live'
                          ? 'bg-white dark:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3] shadow-xs'
                          : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                      }`}
                    >
                      Live / Test Gateway
                    </button>
                  </div>
                </div>
              </div>

              {/* Single Clear One-Time Lifetime Plan Card */}
              <div className="rounded-2xl p-6 sm:p-7 bg-[#F8FAFD] dark:bg-[#1E1F20]/95 border border-[#4285F4]/60 dark:border-[#4285F4]/55 shadow-lg shadow-[#4285F4]/10 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 max-w-md">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#1A73E8] dark:text-[#8AB4F8]">
                      <InfinityIcon className="w-4 h-4 shrink-0" />
                      <span>One-Time Lifetime License</span>
                    </div>
                    <h3 className="text-xl sm:text-2xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] tracking-tight">
                      {LUMINA_LIFETIME_PLAN.name}
                    </h3>
                    <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                      Pay once, use unlimited forever. Connect your own free Kaggle T4 x2 GPU
                      notebook via Ngrok—no recurring subscriptions and no token or credit meters.
                    </p>
                  </div>

                  <div className="text-left sm:text-right shrink-0">
                    <div className="flex items-baseline sm:justify-end gap-1">
                      <span className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#1F1F1F] dark:text-[#E3E3E3] font-mono tabular-nums">
                        {formatInr(LUMINA_LIFETIME_PLAN.priceInr, false)}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                      One-Time Fee (+{formatInr(summary.gstInr, false)} GST &amp; Gateway Charge · Total{' '}
                      <span className="font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                        {formatInr(summary.totalInr, false)}
                      </span>
                      )
                    </div>
                    <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium mt-1">
                      ₹0/month forever · Zero recurring charges
                    </div>
                  </div>
                </div>

                <div className="h-px bg-[#DDE3EA] dark:bg-[#333537]" />

                {/* Clear Benefits */}
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {LUMINA_LIFETIME_PLAN.benefits.map((benefit) => (
                    <li
                      key={benefit}
                      className="flex items-start gap-2.5 text-[0.875rem] text-[#1F1F1F] dark:text-[#E3E3E3] leading-snug"
                    >
                      <Check className="w-4 h-4 text-[#4285F4] shrink-0 mt-0.5" />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>

                {/* Primary Action */}
                <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  {license.unlocked ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenKaggleWizard();
                        }}
                        className="flex-1 h-12 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Cpu className="w-4 h-4 shrink-0" />
                        <span>Open Kaggle Free GPU Setup Wizard</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenLicenseReceipt();
                        }}
                        className="h-12 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-[0.9375rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Receipt className="w-4 h-4 text-[#4285F4]" />
                        <span>View License &amp; Receipt</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={onProceedToCheckout}
                        className="flex-1 h-12 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <IndianRupee className="w-4 h-4 shrink-0" />
                        <span>
                          Unlock Lifetime Access — {formatInr(LUMINA_LIFETIME_PLAN.priceInr, false)}
                        </span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenLicenseReceipt();
                        }}
                        className="h-12 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Award className="w-4 h-4 text-[#4285F4]" />
                        <span>License &amp; Receipt</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Trust Footer */}
              <div className="pt-1 flex flex-wrap items-center justify-between gap-3 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>
                    INR (₹) Only · UPI, RuPay/Visa/Mastercard, Indian NetBanking &amp; Wallets ·
                    Secured by Razorpay
                  </span>
                </div>
                <span className="font-mono text-[11px]">
                  {license.paymentMode === 'demo'
                    ? 'Sandbox Preview Mode'
                    : 'Razorpay Gateway Mode'}
                </span>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalNode, document.body);
}
