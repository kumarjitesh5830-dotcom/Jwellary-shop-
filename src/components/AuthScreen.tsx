import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Gem,
  Lock,
  Mail,
  RefreshCw,
  User as UserIcon,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { useApp } from '../context/AppContext';

type AuthMode = 'login' | 'register' | 'forgot';

export const AuthScreen: React.FC = () => {
  const { user, refreshUserAndShop, notify } = useApp();
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Email verification gate if signed in via Email/Password and not yet verified
  if (user && !user.emailVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF8F4] dark:bg-[#0E0E0D] p-6">
        <div className="w-full max-w-md bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-8">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg bg-[#9E7430]/10 text-[#9E7430] dark:text-[#CFA75E] flex items-center justify-center">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-display font-semibold text-[#141311] dark:text-[#F5F1E8]">
                Verify Your Email
              </h1>
              <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
                Security requirement before accessing shop data
              </p>
            </div>
          </div>

          <p className="text-sm text-[#4A463F] dark:text-[#C5BEB3] leading-relaxed mb-6">
            A verification link has been sent to{' '}
            <span className="font-medium text-[#141311] dark:text-[#F5F1E8]">
              {user.email}
            </span>
            . Please confirm your email address, then click Continue below.
          </p>

          {errorMsg && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="mb-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErrorMsg('');
                try {
                  await refreshUserAndShop();
                  if (!auth.currentUser?.emailVerified) {
                    setErrorMsg(
                      'Verification is not detected yet. Please open the link in your inbox first.'
                    );
                  }
                } catch (e) {
                  setErrorMsg(e instanceof Error ? e.message : 'Refresh failed');
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full py-2.5 px-4 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-sm font-medium flex items-center justify-center gap-2 hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-4 h-4" />
              I&apos;ve Verified — Continue
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErrorMsg('');
                setInfoMsg('');
                try {
                  if (auth.currentUser) {
                    await sendEmailVerification(auth.currentUser);
                    setInfoMsg('Verification email re-sent. Check your inbox or spam folder.');
                  }
                } catch (e) {
                  setErrorMsg(e instanceof Error ? e.message : 'Unable to resend email');
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full py-2.5 px-4 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-sm font-medium text-[#141311] dark:text-[#F5F1E8] hover:bg-black/5 dark:hover:bg-white/5 transition cursor-pointer"
            >
              Resend Verification Email
            </button>

            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="w-full py-2 text-xs text-[#6F6A62] dark:text-[#A49D92] hover:underline cursor-pointer"
            >
              Sign out and use another account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      await signInWithPopup(auth, googleProvider);
      notify({ type: 'success', title: 'Signed in with Google' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');

    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else if (mode === 'register') {
        if (!fullName.trim()) {
          setErrorMsg('Please enter your full name.');
          setBusy(false);
          return;
        }
        const cred = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );
        await updateProfile(cred.user, { displayName: fullName.trim() });
        await sendEmailVerification(cred.user);
        setInfoMsg('Account created! Please check your email for verification.');
      } else {
        await sendPasswordResetEmail(auth, email.trim());
        setInfoMsg('Password reset instructions have been sent to your email.');
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw.includes('operation-not-allowed')) {
        setErrorMsg(
          'Email/Password provider is not enabled yet in your Firebase Console (Authentication → Sign-in method). Please enable it there or continue instantly with Google Sign-In.'
        );
      } else if (raw.includes('invalid-credential') || raw.includes('wrong-password')) {
        setErrorMsg('Invalid email or password. Please verify and try again.');
      } else {
        setErrorMsg(raw);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#FAF8F4] dark:bg-[#0E0E0D] text-[#141311] dark:text-[#F5F1E8]">
      {/* Left Luxury Editorial Showcase */}
      <div className="hidden lg:flex lg:col-span-7 relative overflow-hidden bg-[#141311]">
        <img
          src="/src/assets/images/hero_luxury_vault_1797343838027.jpg"
          alt="Handcrafted 22K gold jewellery and diamond ring in luxury atelier"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0E0E0D] via-[#0E0E0D]/45 to-transparent" />
        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg border border-[#CFA75E]/40 bg-[#141311]/80 backdrop-blur-sm flex items-center justify-center">
              <Gem className="w-5 h-5 text-[#CFA75E]" />
            </div>
            <span className="font-display text-2xl font-semibold tracking-tight text-[#F5F1E8]">
              Aurelia Atelier
            </span>
          </div>

          <div className="max-w-xl">
            <p className="text-xs tracking-[0.18em] uppercase text-[#CFA75E] mb-3 font-medium">
              Fine Jewellery Enterprise Suite
            </p>
            <h1 className="font-display text-5xl font-semibold text-[#F5F1E8] leading-[1.1] mb-4 [text-wrap:balance]">
              Precision control for every gram, hallmark, and ledger.
            </h1>
            <p className="text-sm text-[#D6CFC3] leading-relaxed mb-8">
              Unified GST billing, piece-level HUID inventory, live metal rate
              management, old gold assay records, karigar reconciliation, and
              boutique A4 PDF invoicing built for modern jewellers.
            </p>
            <div className="grid grid-cols-3 gap-6 pt-6 border-t border-white/15 text-[#F5F1E8]">
              <div>
                <p className="font-mono text-lg font-medium text-[#CFA75E]">0.001 g</p>
                <p className="text-xs text-[#C5BEB3] mt-0.5">Milligram Stock Precision</p>
              </div>
              <div>
                <p className="font-mono text-lg font-medium text-[#CFA75E]">4 Templates</p>
                <p className="text-xs text-[#C5BEB3] mt-0.5">A4 Boutique PDF Invoices</p>
              </div>
              <div>
                <p className="font-mono text-lg font-medium text-[#CFA75E]">5 Roles</p>
                <p className="text-xs text-[#C5BEB3] mt-0.5">Rule-Enforced RBAC</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Form */}
      <div className="lg:col-span-5 flex flex-col justify-between p-6 sm:p-12">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="flex items-center gap-2 lg:hidden">
            <Gem className="w-5 h-5 text-[#9E7430] dark:text-[#CFA75E]" />
            <span className="font-display text-xl font-semibold">Aurelia Atelier</span>
          </div>
          <span className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
            Secured by Firebase Auth
          </span>
        </div>

        <div className="w-full max-w-md mx-auto my-auto py-8">
          <h2 className="font-display text-3xl font-semibold mb-1.5">
            {mode === 'login'
              ? 'Sign in to your atelier'
              : mode === 'register'
                ? 'Create owner account'
                : 'Reset password'}
          </h2>
          <p className="text-sm text-[#6F6A62] dark:text-[#A49D92] mb-6">
            {mode === 'login'
              ? 'Access live metal rates, billing, inventory, and financial ledgers.'
              : mode === 'register'
                ? 'Register to launch your jewellery shop setup wizard.'
                : 'Enter your registered email to receive reset instructions.'}
          </p>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGoogleSignIn()}
            className="w-full py-2.5 px-4 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] hover:border-[#9E7430] text-sm font-medium flex items-center justify-center gap-3 transition cursor-pointer disabled:opacity-50"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <div className="my-6 flex items-center gap-3 text-xs text-[#8A8378]">
            <div className="h-px flex-1 bg-[#E7E1D6] dark:bg-[#2A2722]" />
            <span>or continue with email</span>
            <div className="h-px flex-1 bg-[#E7E1D6] dark:bg-[#2A2722]" />
          </div>

          {errorMsg && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="mb-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-[#57524A] dark:text-[#B4ADA2] mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#8A8378] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Rajesh Verma"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-sm focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#57524A] dark:text-[#B4ADA2] mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#8A8378] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@jeweller.com"
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-sm focus:outline-none focus:border-[#9E7430]"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div>
                <label className="block text-xs font-medium text-[#57524A] dark:text-[#B4ADA2] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#8A8378] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-sm focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-sm font-medium hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              {busy
                ? 'Authenticating...'
                : mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                    ? 'Create Account'
                    : 'Send Reset Link'}
            </button>
          </form>

          <div className="mt-5 flex items-center justify-between text-xs text-[#6F6A62] dark:text-[#A49D92]">
            {mode === 'login' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setErrorMsg('');
                    setInfoMsg('');
                  }}
                  className="hover:text-[#141311] dark:hover:text-[#F5F1E8] underline cursor-pointer"
                >
                  Create shop account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setErrorMsg('');
                    setInfoMsg('');
                  }}
                  className="hover:text-[#141311] dark:hover:text-[#F5F1E8] underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                  setInfoMsg('');
                }}
                className="hover:text-[#141311] dark:hover:text-[#F5F1E8] underline cursor-pointer"
              >
                Back to Sign In
              </button>
            )}
          </div>
        </div>

        <footer className="text-center text-xs text-[#8A8378] dark:text-[#787166]">
          Crafted by Jitesh Kumar
        </footer>
      </div>
    </div>
  );
};
