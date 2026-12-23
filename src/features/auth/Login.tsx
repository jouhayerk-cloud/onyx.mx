import React, { useState } from 'react';
import { Mail, Lock, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { ThinkingOrb } from 'thinking-orbs';
import { useTranslation } from '../../lib/hooks';
import { LivingLogo } from '../../components/LivingLogo';
import { LiquidOnyxBackground } from '../../components/LiquidOnyxBackground';
import { tr } from '../../lib/i18n';
import './login.css';

/** Sign-in screen: email and password, reset link, timeout message when the connection stalls. */
export function Login() {
  const t = useTranslation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Sends Supabase's reset email; its link opens the app, where App shows the new-password step
  const handleForgot = async () => {
    setError('');
    setNotice('');
    if (!email) { setError(tr('Type your email first, then tap Forgot password.')); return; }
    // Its own flag: `loading` would put the sign-in button into "Signing in…".
    setSending(true);
    try {
      const { supabase } = await import('../../lib/supabase');
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
      if (error) throw error;
      setNotice(tr('Check your email for the reset link.'));
    } catch (err: any) {
      setError(err.message || tr('Could not send the reset email'));
    } finally {
      setSending(false);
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
      if (error) { setError(error.code === 'invalid_credentials' ? tr('Wrong email or password.') : error.message); setLoading(false); }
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
    <main className="lgn ui-root">
      <LiquidOnyxBackground live palette="aqua" />

      <div className="lgn-wrap">
        <div className="lgn-card">
          <header className="lgn-head">
            <LivingLogo className="lgn-logo" />
            <h1 className="lgn-title">{t.welcome}</h1>
            <p className="lgn-sub">{tr('Sign in to Onyx-mx')}</p>
          </header>

          <form onSubmit={handleLogin} className="lgn-form">
            <div className="lgn-field">
              <label htmlFor="login-email" className="lgn-label">{tr('Email')}</label>
              <div className="lgn-box">
                <Mail size={18} className="lgn-icon" aria-hidden />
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
                  className="lgn-input"
                  required
                />
              </div>
            </div>

            <div className="lgn-field">
              <div className="lgn-row">
                <label htmlFor="login-password" className="lgn-label">{tr('Password')}</label>
                <button type="button" onClick={handleForgot} disabled={sending} aria-busy={sending} className="lgn-link">{sending ? tr('Sending…') : tr('Forgot password?')}</button>
              </div>
              <div className="lgn-box">
                <Lock size={18} className="lgn-icon" aria-hidden />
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
                  className="lgn-input lgn-input--pw"
                  aria-describedby={capsLock ? 'login-caps' : undefined}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  aria-label={showPassword ? tr('Hide password') : tr('Show password')}
                  aria-pressed={showPassword}
                  className="lgn-eye"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {capsLock && <p id="login-caps" className="lgn-caps">{tr('Caps Lock is on')}</p>}
            </div>

            {error && (
              <p role="alert" className="lgn-msg lgn-msg--err animate-shake">
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden />
                <span>{error}</span>
              </p>
            )}
            {notice && <p role="status" className="lgn-msg lgn-msg--ok">{notice}</p>}

            <button type="submit" disabled={loading} aria-busy={loading} className="lgn-btn">
              {loading && <ThinkingOrb state="connecting" size={20} theme="light" aria-hidden />}
              {loading ? tr('Signing in…') : tr('Sign in')}
            </button>
          </form>
        </div>

        <p className="lgn-foot">{tr('Need access? Contact your administrator.')}</p>
      </div>
    </main>
  );
}
