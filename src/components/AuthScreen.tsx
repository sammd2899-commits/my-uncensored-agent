import { useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react';
import type { AuthUserProfile, SupabaseConfig } from '../types';
import {
  sendPasswordResetEmail,
  signInWithEmailPassword,
  signUpWithEmailPassword,
} from '../services/supabaseClient';
import { SparkleIcon } from './SparkleIcon';

type AuthMode = 'signin' | 'signup' | 'forgot';

interface AuthScreenProps {
  supabaseConfig: SupabaseConfig;
  onAuthenticated: (user: AuthUserProfile) => void;
}

export function AuthScreen({ supabaseConfig, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Enter a valid email address.');
      return;
    }

    if (mode === 'forgot') {
      setLoading(true);
      const res = await sendPasswordResetEmail(supabaseConfig, trimmedEmail);
      setLoading(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setNotice('Password reset link sent. Check your inbox and spam folder.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    if (mode === 'signin') {
      const res = await signInWithEmailPassword(supabaseConfig, trimmedEmail, password);
      setLoading(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onAuthenticated(res.user);
      return;
    }

    const res = await signUpWithEmailPassword(supabaseConfig, trimmedEmail, password);
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    if (res.user) {
      onAuthenticated(res.user);
      return;
    }
    setNotice('Account created! Check your email to confirm your address, then sign in.');
    setMode('signin');
    setPassword('');
    setConfirmPassword('');
  };

  return (
    <div className="min-h-dvh w-full bg-[#131314] text-[#E3E3E3] flex flex-col items-center justify-center px-4 py-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[400px] space-y-6"
      >
        {/* Brand Header */}
        <div className="text-center space-y-2.5">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#1E1F20] border border-[#333537] mx-auto">
            <SparkleIcon className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#E3E3E3]">
            {mode === 'signin'
              ? 'Sign in to Lumina'
              : mode === 'signup'
                ? 'Create your Lumina account'
                : 'Reset your password'}
          </h1>
          <p className="text-xs sm:text-sm text-[#9AA0A6]">
            {mode === 'signin'
              ? 'Your private workspace for custom endpoints, personas, and chats.'
              : mode === 'signup'
                ? 'Private, isolated cloud sync for your endpoints and conversations.'
                : 'Enter your email and we will send you a password reset link.'}
          </p>
        </div>

        {/* Auth Card */}
        <div className="rounded-3xl bg-[#1E1F20] border border-[#333537] p-6 space-y-5 shadow-2xl">
          {mode !== 'forgot' && (
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#131314] border border-[#333537]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                onClick={() => switchMode('signin')}
                className={`h-9 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  mode === 'signin'
                    ? 'bg-[#282A2C] text-[#E3E3E3]'
                    : 'text-[#9AA0A6] hover:text-[#E3E3E3]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                className={`h-9 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-[#282A2C] text-[#E3E3E3]'
                    : 'text-[#9AA0A6] hover:text-[#E3E3E3]'
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          {mode === 'forgot' && (
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8AB4F8] hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Sign In</span>
            </button>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#9AA0A6]">
                Email
              </label>
              <div className="relative">
                <Mail
                  aria-hidden="true"
                  className="w-4 h-4 text-[#9AA0A6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#131314] border border-[#333537] text-sm text-[#E3E3E3] placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-[#9AA0A6]">
                    Password
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-medium text-[#8AB4F8] hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock
                    aria-hidden="true"
                    className="w-4 h-4 text-[#9AA0A6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full h-11 pl-10 pr-11 rounded-xl bg-[#131314] border border-[#333537] text-sm text-[#E3E3E3] placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-[#9AA0A6] hover:text-[#E3E3E3] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-medium text-[#9AA0A6]"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock
                    aria-hidden="true"
                    className="w-4 h-4 text-[#9AA0A6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#131314] border border-[#333537] text-sm text-[#E3E3E3] placeholder:text-[#9AA0A6]/55 focus:outline-none focus:border-[#4285F4]"
                  />
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div
                role="status"
                className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-xs text-emerald-300"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{notice}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {mode === 'signin'
                  ? 'Sign In'
                  : mode === 'signup'
                    ? 'Create Account'
                    : 'Send Reset Link'}
              </span>
            </button>
          </form>
        </div>

        <p className="text-center text-[0.6875rem] text-[#9AA0A6]">
          Bring your own Kaggle GPU, OpenRouter, Groq, or OpenAI-compatible endpoint.
        </p>
      </motion.div>
    </div>
  );
}
