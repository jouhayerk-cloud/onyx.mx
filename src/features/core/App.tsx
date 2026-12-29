import React, { useEffect, useState, useMemo, Suspense } from 'react';
import { useAtom, useAtomValue } from 'jotai/react';
import { themeAtom, appStyleAtom, userAtom, performanceModeAtom, languageAtom, universalViewAtom, tagIdAtom, sharedToastAtom, glassTransparencyAtom } from '../../lib/atoms';
import { applyGlassTransparency } from '../../lib/glassTransparency';
import { setNativeTheme } from '../../lib/companionHardware';
import { resolveUserRole, scriptBody } from '../../lib/utils';
import type { UserRole } from '../../lib/atoms';
import { Login } from '../auth/Login';
import { SetNewPassword } from '../auth/SetNewPassword';
import { MainAppView } from './MainAppView';
import { SCRIPT_URL } from '../../lib/consts';
import { WelcomePage } from '../auth/WelcomePage';
import { DataSyncProvider } from '../../components/DataSyncProvider';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import { sentTruckIdAtom } from '../../lib/atoms';
import { useSyncEngine } from '../../lib/syncEngine';
import { setI18nLang, tr } from '../../lib/i18n';
import { GeminiKeyDialog } from '../../components/GeminiKeyDialog';
import { NoteDialog } from '../../components/NoteDialog';
import { CheckCircle, AlertCircle, AlertTriangle, Info, Loader2 } from 'lucide-react';
import toast from '../onyxIsland/notify/toast';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ViewSkeleton } from '../../components/ui/ViewSkeleton';
import { getNotificationSnapshot } from '../onyxIsland/notify/store';

// Lazy-load deep-link views — only needed for URL-based tag/truck entry flows
const TagView         = lazyWithRetry(() => import('../public/TagPublicView').then(m => ({ default: m.TagPublicView })));
const SentTruckViewer = lazyWithRetry(() => import('../logistics/SentTruckViewer'));
const CrateLiveView   = lazyWithRetry(() => import('../logistics/CrateLiveView').then(m => ({ default: m.CrateLiveView })));
const ViewerView      = lazyWithRetry(() => import('../viewer/ViewerView').then(m => ({ default: m.ViewerView })));

export default function App() {
  // a password-reset link signed the user in: ask for the new password before anything else
  const [recovering, setRecovering] = useState(false);
  const [user, setUser] = useAtom(userAtom);
  const theme = useAtomValue(themeAtom);
  const appStyle = useAtomValue(appStyleAtom);
  const performanceMode = useAtomValue(performanceModeAtom);
  const [language, setLanguage] = useAtom(languageAtom);
  const glassTransparency = useAtomValue(glassTransparencyAtom);
  const [showWelcome, setShowWelcome] = useState(false);
  const [tagId, setTagId] = useAtom(tagIdAtom);
  const [sentTruckId, setSentTruckId] = useAtom(sentTruckIdAtom);
  const [view, setView] = useAtom(universalViewAtom);
  // Crate QR (?crateid=): public live crate catalog page, no sign-in.
  const [crateLiveId, setCrateLiveId] = useState(() => new URLSearchParams(window.location.search).get('crateid'));

  // Initialize sync engine — handles online/offline transitions and change queue
  useSyncEngine();

  // Multi-window toast synchronization
  const sharedToast = useAtomValue(sharedToastAtom);
  const lastToastId = React.useRef<string | null>(null);

  useEffect(() => {
    // Not replayed: loading toasts (they have no timeout) and toasts this window already has (it raised them, or saw them before a reload).
    if (!sharedToast || sharedToast.type === 'loading' || getNotificationSnapshot().history.some(n => n.id === sharedToast.id)) return;
    if (sharedToast.id !== lastToastId.current) {
      // Check if the toast is fresh (e.g., within the last 10 seconds)
      if (Date.now() - sharedToast.timestamp < 10000) {
        lastToastId.current = sharedToast.id;
        
        // Trigger local toast based on type
        const { message, type, id } = sharedToast;
        const options = { id };
        
        switch (type) {
          case 'success': toast.success(message, options); break;
          case 'error': toast.error(message, options); break;
          default: toast(message, options); break;
        }
      }
    }
  }, [sharedToast]);

  /**
   * UNIVERSAL ID DETECTION
   * Detects tagid from local URL or hash fragments
   */
  useEffect(() => {
    const findTagInString = (str: string) => {
      if (!str) return null;
      try {
        const decoded = decodeURIComponent(decodeURIComponent(str));
        // Priority 1: Named tagid
        const namedMatch = decoded.match(/tagid[=\-:_ ]*([A-Z0-9\-]{4,20})/i);
        if (namedMatch) return namedMatch[1];
        
        // Priority 2: Direct SU Pattern Hunt
        const suMatch = decoded.match(/(SU[0-9]{3,}[A-Z]{0,2})/i);
        if (suMatch) return suMatch[1];
        
        return null;
      } catch (e) { return null; }
    };

    const attemptSync = () => {
      const params = new URLSearchParams(window.location.search);
      
      // 1. Hash Fragment
      let id = findTagInString(window.location.hash);
      
      // 2. Search params
      if (!id) {
        id = params.get('tagid') || params.get('tagID');
      }

      // 3. Referrer (Fallback)
      if (!id) id = findTagInString(document.referrer);

      if (id && id !== tagId) {
        setTagId(id);
        setView('tag');
        return true;
      }

      // 4. Truck detection
      let tId = params.get('truckid') || params.get('manifestid');
      if (tId && tId !== sentTruckId) {
        setSentTruckId(tId);
        setView('truck');
        return true;
      }

      // 5. Viewer detection
      if (params.get('viewer') === 'true' || window.location.hash.includes('viewer')) {
        if (view !== 'viewer' && view !== 'tag' && view !== 'truck') {
            setView('viewer');
            return true;
        }
      }

      return false;
    };

    attemptSync();
    
    // Check one more time after a short delay for slow-loading iframes
    const timeout = setTimeout(attemptSync, 1000);
    return () => clearTimeout(timeout);
  }, [tagId, sentTruckId, setTagId, setSentTruckId, setView, view]);

  useEffect(() => {
    // Detect Supabase Confirmation/Recovery links
    const hash = window.location.hash;
    if (hash.includes('type=signup') || hash.includes('type=recovery')) {
      console.log('✅ Activation detected from URL hash.');
      // a recovery link gets the new-password screen (PASSWORD_RECOVERY), not the activation page
      if (hash.includes('type=signup')) setShowWelcome(true);
      // Clean up hash after a short delay to keep URL clean but allow processing
      setTimeout(() => {
        window.history.replaceState(window.history.state, '', window.location.pathname);
      }, 500);
    }
  }, []);

  useEffect(() => {
    import('../../lib/supabase').then(({ supabase }) => {

      const resolveAuthorizedUser = async (session: any) => {
        const email = session.user.email || '';

        const { data: appUser, error } = await supabase
          .from('app_users')
          .select('role, display_name, is_active')
          .eq('email', email.toLowerCase())
          .single();



        if (error && error.code !== 'PGRST116') {
          console.warn('app_users table unavailable, falling back to resolveUserRole.', error.message);
          setUser({
            id: session.user.id,
            email,
            name: session.user.user_metadata?.name || email.split('@')[0] || 'User',
            role: resolveUserRole(email),
          });
          return;
        }

        if (!appUser || !appUser.is_active) {
          console.warn('Access denied: email not registered in app_users or is inactive.', email);
          await supabase.auth.signOut();
          setUser({
            id: 'DENIED',
            email,
            name: 'Access Denied',
            role: 'Client',
            __denied: true
          } as any);
          return;
        }

        const KNOWN_ROLES: UserRole[] = ['Developer', 'Admin', 'ClientBoss', 'ClientAccounting', 'ClientViewer', 'Vendor', 'Client'];
        const role = KNOWN_ROLES.find(r => r === appUser.role);
        if (!role) {
          console.error('Access denied: app_users.role holds an unrecognised value.', appUser.role, email);
          await supabase.auth.signOut();
          setUser({ id: 'DENIED', email, name: email.split('@')[0] || 'User', role: 'ClientViewer' });
          return;
        }

        setUser({
          id: session.user.id,
          email,
          name: appUser.display_name || session.user.user_metadata?.name || email.split('@')[0] || 'User',
          role,
        });

        // Role picks the INITIAL language, once. Without the guard this ran on
        // every auth resolution and overwrote whatever the user had chosen, so
        // the language switch in Settings could not stick: a non-Vendor could
        // never keep Spanish, and a Vendor could never choose English.
        // `languageAtom` is atomWithStorage, which only writes on set, so an
        // absent key genuinely means "this user has never chosen".
        let hasChosenLanguage = false;
        try {
          hasChosenLanguage = localStorage.getItem('appLanguage') !== null;
        } catch {
          // Storage unavailable (private mode) — fall back to the role default.
        }
        if (!hasChosenLanguage) {
          setLanguage(appUser.role === 'Vendor' ? 'es' : 'en');
        }

        supabase.from('app_users')
          .update({ last_submit_at: new Date().toISOString() })
          .eq('email', email.toLowerCase())
          .then();
      };

      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session) resolveAuthorizedUser(session);
      });

      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        if (_event === 'PASSWORD_RECOVERY') setRecovering(true);
        // ask Chrome to keep this site's storage (the saved login) instead of evicting it under storage pressure
        if (_event === 'SIGNED_IN') navigator.storage?.persist?.().catch(() => {});
        if (session) {
          resolveAuthorizedUser(session);
        } else {
          setUser(null);
        }
      });

      return () => subscription.unsubscribe();
    });
  }, [setUser]);


  useEffect(() => {
    // Robustly remove any existing theme classes
    const classes = Array.from(document.documentElement.classList);
    classes.forEach(c => {
      if (c.startsWith('theme-') || c.startsWith('style-')) document.documentElement.classList.remove(c);
    });
    
    // Apply new theme and style
    document.documentElement.classList.add(`theme-${theme}`);
    document.documentElement.classList.add(`style-${appStyle}`);
    // the `dark` class below stays on in Aqua too, so libraries that follow the theme (thinking-orbs) read this first
    document.documentElement.dataset.theme = theme === 'aqua' ? 'light' : 'dark';

    // PAPER (the one style that forced light mode) was retired along with its
    // stylesheet. ROCK (glassmorphic) and SLAB (neumorphic) both keep the dark
    // class unconditionally and let the theme's own palette decide the ground —
    // slab.css defines a light slab for Aqua and a dark slab for Talan.
    document.documentElement.classList.add('dark');

    // SVG refraction is an opt-in Liquid Glass test effect, not a default: localStorage lqRefraction = '1' turns it on.
    applyGlassTransparency(glassTransparency);

    let refraction = false;
    try { refraction = localStorage.getItem('lqRefraction') === '1'; } catch { /* storage blocked */ }
    document.documentElement.classList.toggle('lq-refraction', refraction);

    // Companion: remake the system glass in the new light or dark look, and give the native controls the same one.
    setNativeTheme(theme === 'aqua' ? 'light' : 'dark');
    document.documentElement.dataset.reglass = '';
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => { delete document.documentElement.dataset.reglass; });
    });
    return () => cancelAnimationFrame(frame);
  }, [theme, appStyle]);

  useEffect(() => {
    if (performanceMode) {
      document.documentElement.classList.add('performance-mode-active');
    } else {
      document.documentElement.classList.remove('performance-mode-active');
    }
  }, [performanceMode]);

  useEffect(() => {
    // Only run heartbeat when user is authenticated
    if (!user) return;
    const intervalId = setInterval(async () => {
      fetch(SCRIPT_URL, {
        method: 'POST',
        mode: 'cors',
        cache: 'no-cache',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: await scriptBody({ action: 'heartbeat' }),
      }).catch(err => console.warn("Heartbeat failed:", err));
    }, 5 * 60 * 1000); // every 5 minutes

      return () => clearInterval(intervalId);
  }, [user]);

  // `t()` in lib/i18n reads a module-level language rather than subscribing to
  // this atom, so it has to be pushed on every render that can change it.
  // Assigning during render is safe here: it is idempotent and the value is
  // read during the same commit, below.
  setI18nLang(language);

  return (
    // Keying the tree on the language remounts it on switch. `t()` is not
    // reactive by design (see lib/i18n), so a remount is what makes a language
    // change reach components that do not read languageAtom themselves.
    // Switching is rare, and drafts survive via useFormDraft.
    <React.Fragment key={language}>
      <ErrorBoundary fallbackTitle={tr("Application Error")}>
      <PullToRefresh />
      {crateLiveId ? (
         <Suspense fallback={<ViewSkeleton />}>
           <CrateLiveView crateId={crateLiveId} onClose={() => {
             const params = new URLSearchParams(window.location.search);
             params.delete('crateid');
             window.history.replaceState(window.history.state, '', window.location.pathname + (params.toString() ? '?' + params.toString() : ''));
             setCrateLiveId(null);
           }} />
         </Suspense>
      ) : view === 'tag' && tagId ? (
         <Suspense fallback={<ViewSkeleton />}>
           <TagView tagId={tagId} onBack={() => { setView('viewer'); setTagId(null); }} />
         </Suspense>
      ) : view === 'truck' && sentTruckId ? (
         <div className="fixed inset-0 z-[10000] bg-white flex flex-col">
            {/* not ViewSkeleton: its white blocks do not show on this white page */}
            <Suspense fallback={
              <div className="flex-1 flex items-center justify-center" role="status" aria-label={tr("Loading")}>
                <Loader2 className="w-10 h-10 animate-spin text-emerald-500" aria-hidden="true" />
              </div>
            }><SentTruckViewer /></Suspense>
            <button 
              onClick={() => { setView('app'); setSentTruckId(null); }}
              className="absolute top-8 right-8 p-4 rounded-full bg-black/5 hover:bg-black/10 transition-all text-black/40 hover:text-black z-[10001] group"
              title={tr("Close 3D Viewer")}
            >
              <svg className="w-8 h-8 group-hover:scale-110 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
         </div>
      ) : view === 'viewer' ? (
         <Suspense fallback={<ViewSkeleton />}>
           <ViewerView onOpenArtifact={(id) => { setTagId(id); setView('tag'); }} />
         </Suspense>
      ) : (
        <>
          <DataSyncProvider />
          {recovering && <SetNewPassword onDone={() => setRecovering(false)} />}
          {showWelcome && <WelcomePage onComplete={() => setShowWelcome(false)} />}
          {(user as any)?.__denied ? (
            <div className="w-full h-full flex items-center justify-center">
              <div className="text-center p-8 max-w-sm">
                <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center">
                  <svg className="w-8 h-8 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M12 3a9 9 0 100 18A9 9 0 0012 3z" /></svg>
                </div>
                <h2 className="text-xl font-bold text-white mb-2">{tr("Access Denied")}</h2>
                <p className="text-sm text-(--text-color-secondary) mb-6">
                  {tr("Your email is not registered for Onyx-mx access. Contact your system administrator.")}
                </p>
                <button
                  onClick={async () => {
                    const { supabase } = await import('../../lib/supabase');
                    await supabase.auth.signOut();
                    setUser(null);
                  }}
                  className="button w-full py-3! text-sm"
                >
                  {tr("Return to Login")}
                </button>
              </div>
            </div>
          ) : user ? <MainAppView /> : <Login />}
          <GeminiKeyDialog />
          <NoteDialog />
        </>
      )}
      </ErrorBoundary>
    </React.Fragment>
  );
}