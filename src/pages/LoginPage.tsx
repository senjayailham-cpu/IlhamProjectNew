import React, { useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useUIStore } from '../store';
import { Lock, User, KeyRound, Eye, EyeOff, Loader2, AlertTriangle, X, Sun, Moon, Contrast } from 'lucide-react';
import BrandLogo from '../components/common/BrandLogo';

export function LoginPage() {
  const {
    loginId,
    setLoginId,
    loginPass,
    setLoginPass,
    loginError,
    handleLoginSubmit
  } = useAuth();

  const isDark = useUIStore((s) => s.isDark);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const highContrast = useUIStore((s) => s.highContrast);
  const toggleHighContrast = useUIStore((s) => s.toggleHighContrast);

  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await handleLoginSubmit(e);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCapsLockCheck = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  return (
    <div className="fixed inset-0 flex items-center justify-center p-4 overflow-y-auto z-50 animate-fade-in bg-base-bg">
      {/* Top-Right Display Utilities */}
      <div className="fixed top-4 right-4 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={toggleHighContrast}
          aria-pressed={highContrast}
          title={highContrast ? 'Disable High-Contrast Mode' : 'Enable High-Contrast Shop Floor Mode'}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
            highContrast
              ? 'bg-base-accent text-base-accent-fg border-base-accent'
              : 'bg-base-surface hover:bg-base-surface2 border-base-border text-base-muted hover:text-base-text'
          }`}
        >
          <Contrast className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">High Contrast</span>
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          className="p-2 rounded-xl bg-base-surface hover:bg-base-surface2 border border-base-border text-base-muted hover:text-base-text transition-colors cursor-pointer"
        >
          {isDark ? <Sun className="h-4 w-4 text-base-accent" /> : <Moon className="h-4 w-4 text-base-accent" />}
        </button>
      </div>

      <div className="bg-base-surface border border-base-border2 shadow-modal p-7 sm:p-8 rounded-2xl w-full max-w-md flex flex-col space-y-6 animate-in zoom-in-95 ease-out duration-150 relative z-10">
        {/* Top Accent Structural Bar */}
        <div className="h-1 w-16 mx-auto rounded bg-base-accent" />

        {/* Logo & Identity banner */}
        <BrandLogo variant="login" />

        {/* Thin Divider */}
        <div className="border-t border-base-border" />

        {/* Universal Error display */}
        {loginError && (
          <div role="alert" className="p-3 text-xs bg-base-red-dim border border-base-red/25 rounded-lg text-base-red text-center font-semibold select-none animate-in fade-in duration-150">
            {loginError}
          </div>
        )}

        {/* Core Interactive Portal Login Form */}
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="login-user-id" className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted2 block">
              User ID
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-base-muted">
                <User className="h-3.5 w-3.5" />
              </span>
              <input
                id="login-user-id"
                type="text"
                autoComplete="username"
                autoFocus
                disabled={isSubmitting}
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="Enter User ID..."
                className="w-full pl-9 pr-8 py-2.5 bg-base-bg border border-base-border rounded-lg text-xs select-text focus:border-base-accent focus:ring-2 focus:ring-base-accent/15 outline-none text-base-text font-medium transition-all disabled:opacity-60"
              />
              {loginId && !isSubmitting && (
                <button
                  type="button"
                  onClick={() => setLoginId('')}
                  tabIndex={-1}
                  aria-label="Clear User ID"
                  className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-base-muted hover:text-base-text cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted2">
                Password
              </label>
              {capsLockOn && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-500">
                  <AlertTriangle className="h-3 w-3" />
                  Caps Lock is on
                </span>
              )}
            </div>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-base-muted">
                <KeyRound className="h-3.5 w-3.5" />
              </span>
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                disabled={isSubmitting}
                value={loginPass}
                onChange={(e) => setLoginPass(e.target.value)}
                onKeyUp={handleCapsLockCheck}
                onKeyDown={handleCapsLockCheck}
                placeholder="Enter password..."
                className="w-full pl-9 pr-10 py-2.5 bg-base-bg border border-base-border rounded-lg text-xs select-text focus:border-base-accent focus:ring-2 focus:ring-base-accent/15 outline-none text-base-text font-medium transition-all disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-base-muted hover:text-base-text transition-colors cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <button
            id="login-submit-btn"
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2.5 bg-base-accent hover:bg-base-accent2 disabled:opacity-70 disabled:cursor-not-allowed text-base-accent-fg font-condensed font-bold text-sm tracking-wider uppercase rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 mt-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" />
                <span>Log in to portal</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

export default LoginPage;
