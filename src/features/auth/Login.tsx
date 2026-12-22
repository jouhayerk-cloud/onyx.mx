import React, { useState } from 'react';
import { Mail, Lock, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { BorderBeam } from 'border-beam';
import { ThinkingOrb } from 'thinking-orbs';
import { useTranslation } from '../../lib/hooks';
import { OnyxLogo } from '../../components/OnyxLogo';
import { LiquidOnyxBackground } from '../../components/LiquidOnyxBackground';
import { LiquidOnyxFilters } from '../../components/LiquidOnyxFilters';
import { tr } from '../../lib/i18n';

const field = 'block w-full h-12 rounded-xl bg-white/5 border border-white/15 pl-11 pr-4 text-base text-white placeholder:text-white/30 outline-none transition-colors focus:border-(--main-color) focus:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-(--main-color)/40';
const icon = 'absolute left-4 top-1/2 -translate-y-1/2 text-white/40 pointer-events-none';

/** Sign-in screen: email and password, reset link, timeout message when the connection stalls. */
export function Login() {
  const t = useTranslation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Sends Supabase's reset email; its link opens the app, where App shows the new-password step
  const handleForgot = async () => {
    setError('');
    setNotice('');
    if (!email) { setError(tr('Type your email first, then tap Forgot password.')); return; }
    try {
      const { supabase } = await import('../../lib/supabase');
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
      if (error) throw error;
      setNotice(tr('Check your email for the reset link.'));
    } catch (err: any) {
      setError(err.message || tr('Could not send the reset email'));
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setNotice('');

    // A local flag, not `loading`: the timer's closure would only ever see the old state.
    let settled = false;
    const loginTimeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      setLoading(false);
      setError(tr('Connection timed out. Check your internet or configuration.'));
    }, 10000);

    try {
      const { supabase } = await import('../../lib/supabase');
      if (!supabase || (supabase as any).supabaseUrl.includes('placeholder')) {
        throw new Error('Supabase client not initialized. Check environment variables.');
      }
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (settled) return;
      settled = true;
      clearTimeout(loginTimeout);
      // On success App swaps this screen out via the auth listener, so loading stays on until then.
      if (error) { setError(error.message); setLoading(false); }
    } catch (err: any) {
      if (settled) return;
      settled = true;
      clearTimeout(loginTimeout);
      setError(err.message || tr('Failed to connect to authentication server'));
      setLoading(false);
    }
  };

  // Self-registration was removed deliberately. It let anyone create an account,
  // and it passed `role` into user metadata — a value the caller controls, which
  // an RLS policy on onyxchan_devices was trusting for admin access.
  // Accounts are provisioned by an admin: create the auth user, then the matching
  // app_users row. Without that row every RLS policy denies, by design.
  // Removing this UI does not close the /auth/v1/signup endpoint — disable
  // signups in the Supabase dashboard as well.

  const onPasswordKey = (e: React.KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState?.('CapsLock') ?? false);

  return (
    <main className="relative w-full min-h-dvh flex items-center justify-center overflow-hidden px-5 py-10">
      <LiquidOnyxFilters />
      <LiquidOnyxBackground live />
      <style>{`
        @keyframes onyxLoginIn { from { transform: translateY(12px) scale(.98); opacity: 0 } to { transform: none; opacity: 1 } }
        .onyx-login { animation: onyxLoginIn .6s cubic-bezier(.16,1,.3,1) both }
        @media (prefers-reduced-motion: reduce) { .onyx-login { animation: none } }
      `}</style>

      <div className="onyx-login w-full max-w-[400px] z-10">
        <div className="glass-panel rounded-[28px]! p-8 sm:p-10 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_24px_60px_rgba(0,0,0,0.45)]!">
          <header className="flex flex-col items-center text-center mb-8">
            <OnyxLogo className="w-20 h-20 object-contain drop-shadow-[0_10px_28px_rgba(0,0,0,0.55)]" />
            <h1 className="mt-5 text-[26px] font-semibold tracking-tight text-white">{t.welcome}</h1>
            <p className="mt-1.5 text-sm text-white/50">{tr('Sign in to Onyx-mx')}</p>
          </header>

          <form onSubmit={handleLogin} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-email" className="text-[13px] font-medium text-white/60">{tr('Email')}</label>
              <div className="relative">
                <Mail size={18} className={icon} aria-hidden />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder={tr('name@company.com')}
                  className={field}
                  required
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between">
                <label htmlFor="login-password" className="text-[13px] font-medium text-white/60">{tr('Password')}</label>
                <button type="button" onClick={handleForgot} className="text-[13px] text-white/50 hover:text-white focus-visible:text-white underline-offset-4 hover:underline outline-none">
                  {tr('Forgot password?')}
                </button>
              </div>
              <div className="relative">
                <Lock size={18} className={icon} aria-hidden />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  onKeyUp={onPasswordKey}
                  onKeyDown={onPasswordKey}
                  onBlur={() => setCapsLock(false)}
                  className={`${field} pr-12`}
                  aria-describedby={capsLock ? 'login-caps' : undefined}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  aria-label={showPassword ? tr('Hide password') : tr('Show password')}
                  aria-pressed={showPassword}
                  className="absolute right-0 top-0 h-12 w-12 flex items-center justify-center text-white/40 hover:text-white focus-visible:text-white outline-none rounded-xl"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {capsLock && <p id="login-caps" className="text-[12px] text-amber-300/90">{tr('Caps Lock is on')}</p>}
            </div>

            {error && (
              <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-500/20 px-3 py-2.5 text-[13px] text-red-300 animate-shake">
                <AlertCircle size={16} className="shrink-0 mt-px" aria-hidden />
                <span>{error}</span>
              </p>
            )}
            {notice && <p role="status" className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3 py-2.5 text-[13px] text-emerald-300">{notice}</p>}

            {/* border-beam (Libraries.dev): breathes around the button while the sign-in is in flight. */}
            <BorderBeam size="pulse-inner" colorVariant="mono" active={loading} className="mt-2">
              <button
                type="submit"
                disabled={loading}
                aria-busy={loading}
                className="button w-full h-12 py-0! rounded-xl! text-[15px] font-semibold flex items-center justify-center gap-2.5 disabled:opacity-90"
              >
                {loading && <ThinkingOrb state="connecting" size={20} aria-hidden />}
                {loading ? tr('Signing in…') : tr('Sign in')}
              </button>
            </BorderBeam>
          </form>
        </div>

        <p className="mt-6 text-center text-[13px] text-white/40">{tr('Need access? Contact your administrator.')}</p>
      </div>
    </main>
  );
}
