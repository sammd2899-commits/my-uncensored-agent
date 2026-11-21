import { useEffect, useState } from 'react';
import { Delete, Lock } from 'lucide-react';
import { verifyPin } from '../utils/cryptoUtils';
import { SparkleIcon } from './SparkleIcon';

interface PinLockScreenProps {
  pinHash: string;
  pinSalt: string;
  onUnlock: () => void;
}

export function PinLockScreen({ pinHash, pinSalt, onUnlock }: PinLockScreenProps) {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const attemptVerify = async (candidate: string) => {
    if (candidate.length < 4 || checking) return;
    setChecking(true);
    const ok = await verifyPin(candidate, pinSalt, pinHash);
    setChecking(false);
    if (ok) {
      setError('');
      onUnlock();
    } else {
      setError('Incorrect PIN. Try again.');
      setDigits('');
    }
  };

  const pushDigit = (d: string) => {
    if (digits.length >= 6) return;
    setError('');
    const next = digits + d;
    setDigits(next);
    if (next.length >= 4) {
      // Automatically check on 4 or 6 digits without forcing submit if exact match
      void (async () => {
        const ok = await verifyPin(next, pinSalt, pinHash);
        if (ok) {
          onUnlock();
        } else if (next.length === 6) {
          setError('Incorrect PIN. Try again.');
          setDigits('');
        }
      })();
    }
  };

  const popDigit = () => {
    setDigits((prev) => prev.slice(0, -1));
    setError('');
  };

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) {
        pushDigit(e.key);
      } else if (e.key === 'Backspace') {
        popDigit();
      } else if (e.key === 'Enter' && digits.length >= 4) {
        void attemptVerify(digits);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  const pad = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-white dark:bg-[#131314] text-[#1F1F1F] dark:text-[#E3E3E3] px-4">
      <div className="w-full max-w-xs flex flex-col items-center space-y-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#F0F4F9] dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] flex items-center justify-center">
            <SparkleIcon size={26} gradient />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Lumina Locked</h1>
          <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
            Enter your 4–6 digit passcode to unlock
          </p>
        </div>

        {/* Passcode dots */}
        <div className="flex items-center justify-center gap-3 h-8" aria-label="Entered PIN digits">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span
              key={i}
              className={`w-3 h-3 rounded-full transition-all ${
                i < digits.length
                  ? 'bg-[#4285F4] scale-110'
                  : i < 4
                    ? 'bg-[#DDE3EA] dark:bg-[#333537]'
                    : 'bg-[#DDE3EA]/40 dark:bg-[#333537]/40'
              }`}
            />
          ))}
        </div>

        {error && (
          <p role="alert" className="text-xs text-rose-500 font-medium -mt-2">
            {error}
          </p>
        )}

        {/* Numeric keypad */}
        <div className="grid grid-cols-3 gap-3 w-full max-w-[240px]">
          {pad.map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => pushDigit(num)}
              className="h-14 rounded-2xl bg-[#F0F4F9] dark:bg-[#1E1F20] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-lg font-medium transition-colors cursor-pointer"
            >
              {num}
            </button>
          ))}
          <button
            type="button"
            onClick={popDigit}
            aria-label="Backspace"
            className="h-14 rounded-2xl bg-[#F0F4F9]/60 dark:bg-[#1E1F20]/60 hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] cursor-pointer"
          >
            <Delete className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => pushDigit('0')}
            className="h-14 rounded-2xl bg-[#F0F4F9] dark:bg-[#1E1F20] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#333537] text-lg font-medium transition-colors cursor-pointer"
          >
            0
          </button>
          <button
            type="button"
            disabled={digits.length < 4 || checking}
            onClick={() => void attemptVerify(digits)}
            aria-label="Unlock"
            className="h-14 rounded-2xl bg-[#1A73E8] hover:bg-[#1765CC] disabled:opacity-40 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <Lock className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
