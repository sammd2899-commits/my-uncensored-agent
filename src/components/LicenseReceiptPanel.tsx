import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  CheckCircle2,
  Cpu,
  Download,
  FileText,
  IndianRupee,
  Lock,
  RotateCcw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type { LicenseReceiptRecord, LicenseState, PaymentMode } from '../types';
import {
  BACKEND_URL,
  downloadLicenseReceiptFile,
  formatInr,
  LUMINA_LIFETIME_PLAN,
} from '../services/paymentService';

interface LicenseReceiptPanelProps {
  license: LicenseState;
  onOpenPricing: () => void;
  onOpenKaggleWizard: () => void;
  onUpdateLicense: (updater: (prev: LicenseState) => LicenseState) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function LicenseReceiptPanel({
  license,
  onOpenPricing,
  onOpenKaggleWizard,
  onUpdateLicense,
  onToast,
}: LicenseReceiptPanelProps) {
  const [receiptPreview, setReceiptPreview] = useState<LicenseReceiptRecord | null>(null);
  const [backendDraft, setBackendDraft] = useState(license.backendUrl || BACKEND_URL);

  const handleSaveBackendUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = backendDraft.trim().replace(/\/+$/, '');
    if (cleaned) {
      try {
        const parsed = new URL(cleaned);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          onToast('error', 'Backend URL must begin with https:// or http://.');
          return;
        }
      } catch {
        onToast('error', 'Enter a valid backend base URL (e.g., https://lumina-payment-backend.onrender.com).');
        return;
      }
    }
    const finalUrl = cleaned || BACKEND_URL;
    setBackendDraft(finalUrl);
    onUpdateLicense((prev) => ({ ...prev, backendUrl: finalUrl }));
    onToast(
      'success',
      cleaned
        ? 'Saved Razorpay payment backend URL.'
        : 'Restored default Render payment backend URL.'
    );
  };

  const handleModeChange = (mode: PaymentMode) => {
    onUpdateLicense((prev) => ({ ...prev, paymentMode: mode }));
    onToast(
      'info',
      mode === 'demo'
        ? 'Switched checkout to Demo / Sandbox Preview mode.'
        : 'Switched checkout to Live / Test Razorpay Gateway mode.'
    );
  };

  const handleResetDemoLicense = () => {
    onUpdateLicense((prev) => ({
      ...prev,
      unlocked: false,
      licenseId: null,
      unlockedAt: null,
      activeReceipt: null,
    }));
    onToast('info', 'Reset to Free Preview mode so you can re-test the Lifetime Unlock flow.');
  };

  const activeReceipt = license.activeReceipt;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
            License &amp; Receipt
          </h3>
          <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
            One-Time Indian Rupee (INR ₹) Lifetime License status, payment receipt, and Razorpay
            gateway settings.
          </p>
        </div>

        {license.unlocked ? (
          <button
            type="button"
            onClick={onOpenKaggleWizard}
            className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Cpu className="w-4 h-4" />
            <span>Kaggle Setup Guide</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenPricing}
            className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <IndianRupee className="w-4 h-4" />
            <span>Unlock Lifetime — {formatInr(LUMINA_LIFETIME_PLAN.priceInr, false)}</span>
          </button>
        )}
      </div>

      {/* Active Lifetime License Card OR Free Preview Card */}
      {license.unlocked && activeReceipt ? (
        <div className="rounded-2xl p-5 sm:p-6 bg-[#F8FAFD] dark:bg-[#1E1F20] border border-emerald-500/40 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shrink-0">
                <Award className="w-6 h-6" />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Lifetime Active</span>
                </div>
                <h4 className="text-lg font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] mt-0.5">
                  {activeReceipt.planName}
                </h4>
                <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                  Unlimited custom Kaggle Ngrok endpoints &amp; Agent Mode — zero recurring fees.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setReceiptPreview(activeReceipt)}
                className="h-9 px-3.5 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#4285F4]" />
                <span>View Receipt</span>
              </button>
              <button
                type="button"
                onClick={() => downloadLicenseReceiptFile(activeReceipt)}
                className="h-9 px-3.5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download GST Receipt</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#DDE3EA] dark:border-[#333537]">
            <div>
              <div className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">License Status</div>
              <div className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                Lifetime Active
              </div>
            </div>
            <div>
              <div className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">Payment ID</div>
              <div className="text-sm font-mono text-[#1F1F1F] dark:text-[#E3E3E3] mt-0.5 truncate" title={activeReceipt.paymentId}>
                {activeReceipt.paymentId}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">Date</div>
              <div className="text-sm text-[#1F1F1F] dark:text-[#E3E3E3] mt-0.5">
                {new Date(activeReceipt.createdAt).toLocaleString('en-IN', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">Amount Paid (INR)</div>
              <div className="text-sm font-mono font-semibold tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3] mt-0.5">
                {formatInr(activeReceipt.totalInr)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DDE3EA] dark:border-[#333537] text-xs text-[#5F6368] dark:text-[#9AA0A6]">
            <div>
              License ID:{' '}
              <span className="font-mono font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                {activeReceipt.licenseId}
              </span>{' '}
              · {activeReceipt.methodLabel}
            </div>
            {activeReceipt.mode === 'demo' && (
              <button
                type="button"
                onClick={handleResetDemoLicense}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-rose-500 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Demo License</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl p-6 bg-[#F8FAFD] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#4285F4]/12 border border-[#4285F4]/25 flex items-center justify-center text-[#4285F4] shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                Free Preview Mode
              </div>
              <p className="text-xs sm:text-sm text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 leading-relaxed max-w-lg">
                Unlock Lumina Lifetime Access once for{' '}
                <strong className="text-[#1F1F1F] dark:text-[#E3E3E3]">
                  {formatInr(LUMINA_LIFETIME_PLAN.priceInr, false)} (+₹4 GST &amp; Gateway Charge · ₹163 total)
                </strong>{' '}
                to activate custom Kaggle Ngrok endpoints and run unlimited Agent Mode forever.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenPricing}
            className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <IndianRupee className="w-4 h-4" />
            <span>Unlock Lifetime</span>
          </button>
        </div>
      )}

      {/* Razorpay Gateway Configuration */}
      <div className="rounded-2xl p-5 bg-[#F8FAFD] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span>Razorpay INR Gateway Configuration</span>
            </div>
            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
              Use Demo / Sandbox Preview inside AI Studio, or connect your backend{' '}
              <code className="font-mono">/api/payments/create-order</code> &amp;{' '}
              <code className="font-mono">/api/payments/verify</code> routes for live Razorpay
              Checkout.
            </p>
          </div>

          <div
            role="group"
            aria-label="Gateway mode"
            className="inline-flex items-center p-1 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537]"
          >
            <button
              type="button"
              onClick={() => handleModeChange('demo')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                license.paymentMode === 'demo'
                  ? 'bg-[#1A73E8] text-white'
                  : 'text-[#5F6368] dark:text-[#9AA0A6]'
              }`}
            >
              Demo / Sandbox
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('live')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                license.paymentMode === 'live'
                  ? 'bg-[#1A73E8] text-white'
                  : 'text-[#5F6368] dark:text-[#9AA0A6]'
              }`}
            >
              Live / Test Gateway
            </button>
          </div>
        </div>

        <form onSubmit={handleSaveBackendUrl} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="url"
            value={backendDraft}
            onChange={(e) => setBackendDraft(e.target.value)}
            placeholder={BACKEND_URL}
            aria-label="Payment Backend Base URL"
            className="flex-1 h-10 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-xs sm:text-sm font-mono text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
          />
          <button
            type="submit"
            className="h-10 px-4 rounded-xl bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#3A3C3F] text-xs sm:text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3] cursor-pointer whitespace-nowrap"
          >
            Save Backend URL
          </button>
        </form>
      </div>

      {/* Payment Attempts History (if any) */}
      {license.attempts.length > 0 && (
        <div className="space-y-3">
          <div className="text-sm font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
            Payment History ({license.attempts.length})
          </div>
          <div className="divide-y divide-[#DDE3EA] dark:divide-[#333537] rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F8FAFD]/70 dark:bg-[#1E1F20]/70 overflow-hidden">
            {license.attempts.map((item) => (
              <div
                key={item.id}
                className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
                      {item.planName}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        item.status === 'Paid'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {item.status === 'Paid' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      <span>{item.status === 'Paid' ? 'Lifetime Active' : item.status}</span>
                    </span>
                  </div>
                  <div className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                    <span>{item.methodLabel}</span>
                    <span className="mx-1.5">·</span>
                    <span className="font-mono">{item.paymentId}</span>
                    <span className="mx-1.5">·</span>
                    <span>
                      {new Date(item.createdAt).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-mono font-semibold tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                    {formatInr(item.totalInr)}
                  </span>
                  {item.status === 'Paid' && (
                    <button
                      type="button"
                      onClick={() => setReceiptPreview(item)}
                      className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#3A3C3F] text-xs font-medium text-[#1F1F1F] dark:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] cursor-pointer"
                    >
                      Receipt
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Receipt Preview Portal Modal */}
      {receiptPreview &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Lifetime License GST Receipt Preview"
          >
            <div
              onClick={() => setReceiptPreview(null)}
              className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            />
            <div className="relative z-10 w-full max-w-lg rounded-3xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] p-6 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    Lifetime Active · INR (₹) Tax Invoice
                  </div>
                  <h4 className="text-lg font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] mt-0.5">
                    {receiptPreview.invoiceNumber}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setReceiptPreview(null)}
                  aria-label="Close receipt preview"
                  className="p-2 rounded-full text-[#5F6368] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="divide-y divide-[#DDE3EA] dark:divide-[#333537] text-xs sm:text-sm">
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5F6368] dark:text-[#9AA0A6]">License ID</span>
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                    {receiptPreview.licenseId}
                  </span>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5F6368] dark:text-[#9AA0A6]">Payment ID</span>
                  <span className="font-mono text-[#1F1F1F] dark:text-[#E3E3E3]">
                    {receiptPreview.paymentId}
                  </span>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5F6368] dark:text-[#9AA0A6]">Date (IST)</span>
                  <span className="text-[#1F1F1F] dark:text-[#E3E3E3]">
                    {new Date(receiptPreview.createdAt).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5F6368] dark:text-[#9AA0A6]">Method</span>
                  <span className="text-[#1F1F1F] dark:text-[#E3E3E3]">
                    {receiptPreview.methodLabel}
                  </span>
                </div>
                {receiptPreview.referralCode && (
                  <div className="py-2 flex justify-between gap-2">
                    <span className="text-[#5F6368] dark:text-[#9AA0A6]">Referral Code</span>
                    <span className="font-mono text-emerald-600 dark:text-emerald-400">
                      {receiptPreview.referralCode}
                      {receiptPreview.discountPercent
                        ? ` (${receiptPreview.discountPercent}% OFF)`
                        : ''}
                    </span>
                  </div>
                )}
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5F6368] dark:text-[#9AA0A6]">One-Time License Fee</span>
                  <span className="font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                    {formatInr(receiptPreview.subtotalInr, false)}
                  </span>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5F6368] dark:text-[#9AA0A6]">GST &amp; Gateway Charge</span>
                  <span className="font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                    {formatInr(receiptPreview.gstInr, false)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between gap-2 font-semibold text-base">
                  <span className="text-[#1F1F1F] dark:text-[#E3E3E3]">Total Paid (INR)</span>
                  <span className="font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
                    {formatInr(receiptPreview.totalInr, false)}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => downloadLicenseReceiptFile(receiptPreview)}
                  className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download HTML Invoice</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
