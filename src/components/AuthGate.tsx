import React, { useEffect, useMemo, useState } from 'react';
import { getRedirectResult, signInWithPopup, signInWithRedirect } from 'firebase/auth';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Copy,
  ExternalLink,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  applyAuthPersistence,
  auth,
  buildGoogleProvider,
  firebaseConfig,
} from '../lib/firebase';
import type {
  AuthSessionUser,
  Pozisyon,
  Proje,
  QuickAuthSession,
  SystemListsConfig,
  UserProfile,
} from '../types';
import { findQuickEmailSession, registerUserProfile } from '../services/firestoreService';
import { PWAInstallButton } from './PWAInstallButton';

const REMEMBER_ME_STORAGE_KEY = 'asam_remember_me';
const REMEMBERED_EMAIL_STORAGE_KEY = 'asam_last_login_email';

interface AuthGateProps {
  activeAuthUser: AuthSessionUser | null;
  userProfile: UserProfile | null;
  authLoading: boolean;
  systemLists: SystemListsConfig;
  externalError?: string;
  profileLoadError?: string;
  onRetryProfile?: () => void;
  onRegistered: (profile: UserProfile) => void;
  onQuickLogin: (session: QuickAuthSession) => void;
  onSignOut: () => Promise<void> | void;
}

function getAuthErrorDetails(err: unknown): { code: string; message: string } {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  let rawMessage = err instanceof Error ? err.message : String(err || '');

  try {
    const parsed = JSON.parse(rawMessage) as { error?: string };
    if (parsed && typeof parsed.error === 'string') {
      rawMessage = parsed.error;
    }
  } catch {
    // Plain error string
  }

  if (code === 'auth/unauthorized-domain' || rawMessage.includes('auth/unauthorized-domain')) {
    return {
      code: 'auth/unauthorized-domain',
      message:
        'Yetkisiz alan adı (auth/unauthorized-domain). Firebase Console → Authentication → Settings → Authorized domains listesine aşağıdaki adresi ekleyin.',
    };
  }

  if (code === 'auth/popup-closed-by-user') {
    return {
      code,
      message:
        'Giriş penceresi kapatıldı veya iframe kısıtlaması tarafından engellendi. Yönlendirme (Redirect) yöntemini deneyebilirsiniz.',
    };
  }

  if (code === 'permission-denied' || rawMessage.toLowerCase().includes('insufficient permissions')) {
    return {
      code: 'permission-denied',
      message:
        'Firestore erişim izni reddedildi (Missing or insufficient permissions). Firebase Console → Firestore Database → Rules kurallarının yayınlandığından emin olun.',
    };
  }

  return {
    code,
    message: rawMessage || 'Giriş yapılamadı.',
  };
}

function shouldFallbackToRedirect(code: string, message: string): boolean {
  const redirectCodes = new Set([
    'auth/popup-blocked',
    'auth/operation-not-supported-in-this-environment',
    'auth/cancelled-popup-request',
    'auth/web-storage-unsupported',
    'auth/internal-error',
  ]);
  if (redirectCodes.has(code)) return true;

  const lower = message.toLowerCase();
  return (
    (lower.includes('popup') && !lower.includes('closed-by-user')) ||
    lower.includes('iframe') ||
    lower.includes('cross-origin') ||
    lower.includes('third-party')
  );
}

function loadRememberPref(): boolean {
  try {
    if (typeof window === 'undefined') return true;
    const raw = window.localStorage.getItem(REMEMBER_ME_STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

function loadLastRememberedEmail(): string {
  try {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem(REMEMBERED_EMAIL_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export const AuthGate: React.FC<AuthGateProps> = ({
  activeAuthUser,
  userProfile,
  authLoading,
  systemLists,
  externalError = '',
  profileLoadError = '',
  onRetryProfile,
  onRegistered,
  onQuickLogin,
  onSignOut,
}) => {
  const pozisyonOptions = useMemo(() => systemLists.pozisyonlar, [systemLists.pozisyonlar]);
  const projeOptions = useMemo(() => systemLists.projeler, [systemLists.projeler]);

  const [adSoyad, setAdSoyad] = useState(activeAuthUser?.displayName || '');
  const [pozisyon, setPozisyon] = useState<Pozisyon>(pozisyonOptions[0] || 'İlk Kayıt / Intake');
  const [proje, setProje] = useState<Proje>(projeOptions[0] || 'UNHCR');
  const [rememberMe, setRememberMe] = useState<boolean>(() => loadRememberPref());
  const [lastRememberedEmail, setLastRememberedEmail] = useState<string>(() =>
    loadLastRememberedEmail()
  );
  const [submitting, setSubmitting] = useState(false);
  const [redirectChecking, setRedirectChecking] = useState(true);
  const [redirectStatusMsg, setRedirectStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [copiedHostname, setCopiedHostname] = useState(false);

  const [quickEmail, setQuickEmail] = useState(() => loadLastRememberedEmail());
  const [quickSubmitting, setQuickSubmitting] = useState(false);

  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const displayedError = errorMsg || externalError;
  const firestoreRulesUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/rules`;

  useEffect(() => {
    if (pozisyonOptions.length > 0 && !pozisyonOptions.includes(pozisyon)) {
      setPozisyon(pozisyonOptions[0]);
    }
  }, [pozisyonOptions, pozisyon]);

  useEffect(() => {
    if (projeOptions.length > 0 && !projeOptions.includes(proje)) {
      setProje(projeOptions[0]);
    }
  }, [projeOptions, proje]);

  useEffect(() => {
    if (activeAuthUser?.displayName && !adSoyad) {
      setAdSoyad(activeAuthUser.displayName);
    }
  }, [activeAuthUser, adSoyad]);

  useEffect(() => {
    if (activeAuthUser?.email && rememberMe) {
      try {
        window.localStorage.setItem(REMEMBERED_EMAIL_STORAGE_KEY, activeAuthUser.email);
        setLastRememberedEmail(activeAuthUser.email);
      } catch {
        // ignore
      }
    }
  }, [activeAuthUser?.email, rememberMe]);

  useEffect(() => {
    try {
      window.localStorage.setItem(REMEMBER_ME_STORAGE_KEY, String(rememberMe));
    } catch {
      // ignore
    }
  }, [rememberMe]);

  // Complete any pending signInWithRedirect flow on mount
  useEffect(() => {
    let cancelled = false;
    const checkRedirect = async () => {
      try {
        await applyAuthPersistence(loadRememberPref());
        const result = await getRedirectResult(auth);
        if (!cancelled && result?.user) {
          setErrorMsg('');
          setErrorCode('');
        }
      } catch (err) {
        if (!cancelled) {
          const details = getAuthErrorDetails(err);
          setErrorCode(details.code);
          setErrorMsg(details.message);
        }
      } finally {
        if (!cancelled) {
          setRedirectChecking(false);
        }
      }
    };
    void checkRedirect();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCopyHostname = async () => {
    if (!currentHostname || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(currentHostname);
      setCopiedHostname(true);
      window.setTimeout(() => setCopiedHostname(false), 2000);
    } catch {
      // Clipboard may be restricted in some frames
    }
  };

  const handleRedirectFallback = async () => {
    setErrorMsg('');
    setErrorCode('');
    setRedirectStatusMsg('Yönlendirme sayfasına aktarılıyor...');
    setSubmitting(true);
    try {
      await applyAuthPersistence(rememberMe);
      await signInWithRedirect(auth, buildGoogleProvider(!rememberMe));
    } catch (redirectErr) {
      const details = getAuthErrorDetails(redirectErr);
      setErrorCode(details.code);
      setErrorMsg(details.message);
      setRedirectStatusMsg('');
      setSubmitting(false);
    }
  };

  const handleSignIn = async (forceAccountSelect = false) => {
    setErrorMsg('');
    setErrorCode('');
    setRedirectStatusMsg('');
    setSubmitting(true);

    try {
      await applyAuthPersistence(rememberMe);
      const provider = buildGoogleProvider(forceAccountSelect || !rememberMe);
      await signInWithPopup(auth, provider);
      setSubmitting(false);
    } catch (err) {
      const details = getAuthErrorDetails(err);

      if (details.code !== 'auth/unauthorized-domain' && shouldFallbackToRedirect(details.code, details.message)) {
        setRedirectStatusMsg('Popup engellendi veya iframe kısıtlı; yönlendirme (Redirect) yöntemine geçiliyor...');
        try {
          await signInWithRedirect(auth, buildGoogleProvider(forceAccountSelect || !rememberMe));
          return;
        } catch (redirectErr) {
          const redirectDetails = getAuthErrorDetails(redirectErr);
          setErrorCode(redirectDetails.code);
          setErrorMsg(redirectDetails.message);
          setRedirectStatusMsg('');
          setSubmitting(false);
          return;
        }
      }

      setErrorCode(details.code);
      setErrorMsg(details.message);
      setSubmitting(false);
    }
  };

  const handleQuickEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setErrorCode('invalid-email');
      setErrorMsg('Lütfen geçerli bir e-posta adresi giriniz.');
      return;
    }

    setErrorMsg('');
    setErrorCode('');
    setQuickSubmitting(true);
    try {
      if (rememberMe) {
        try {
          window.localStorage.setItem(REMEMBERED_EMAIL_STORAGE_KEY, trimmed);
          setLastRememberedEmail(trimmed);
        } catch {
          // ignore
        }
      }
      const session = await findQuickEmailSession(trimmed);
      onQuickLogin(session);
    } catch (err) {
      const details = getAuthErrorDetails(err);
      setErrorCode(details.code);
      setErrorMsg(details.message);
    } finally {
      setQuickSubmitting(false);
    }
  };

  const handleCompleteRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAuthUser) return;
    if (adSoyad.trim().length < 2) {
      setErrorMsg('Lütfen geçerli bir Ad Soyad giriniz.');
      return;
    }

    setErrorMsg('');
    setErrorCode('');
    setSubmitting(true);
    try {
      const profile = await registerUserProfile({
        uid: activeAuthUser.uid,
        email: activeAuthUser.email || '',
        adSoyad: adSoyad.trim(),
        pozisyon,
        proje,
      });
      onRegistered(profile);
    } catch (err) {
      const details = getAuthErrorDetails(err);
      setErrorCode(details.code);
      setErrorMsg(details.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading || redirectChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-slate-200 border-t-blue-700" />
          <p className="text-sm font-medium text-slate-600">
            {redirectChecking
              ? 'Yönlendirme oturumu kontrol ediliyor...'
              : 'Oturum ve yetki bilgileri kontrol ediliyor...'}
          </p>
        </div>
      </div>
    );
  }

  // 1. Not signed in -> Login screen
  if (!activeAuthUser) {
    return (
      <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-10">
        <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 sm:p-9 shadow-sm">
          <div className="flex items-center gap-3">
            <img
              src="/icon.svg"
              alt="ASAM Vaka Takip"
              className="h-11 w-11 rounded-xl shrink-0"
            />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                ASAM Vaka &amp; İç Yönlendirme
              </h1>
              <p className="text-xs text-slate-500">Kurum İçi Operasyon ve Vaka Akış Sistemi</p>
            </div>
          </div>

          <div className="mt-6 border-t border-slate-100 pt-6">
            <h2 className="text-base font-semibold text-slate-900">Personel Girişi</h2>

            {redirectStatusMsg && (
              <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-medium text-blue-900">
                {redirectStatusMsg}
              </div>
            )}

            {displayedError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-900 space-y-2">
                <div className="flex items-start gap-2 font-medium">
                  <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed break-words">{displayedError}</span>
                </div>

                {currentHostname && (
                  <div className="rounded-lg border border-rose-200/80 bg-white/90 p-2.5">
                    <p className="text-[11px] font-semibold text-rose-800">
                      Geçerli Hostname (Authorized Domains için):
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <code className="font-mono text-[11px] text-slate-900 break-all select-all">
                        {currentHostname}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyHostname()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        {copiedHostname ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600" />
                            <span>Kopyalandı</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Kopyala</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {errorCode === 'auth/popup-closed-by-user' && (
                  <button
                    type="button"
                    onClick={() => void handleRedirectFallback()}
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100/60 cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Yönlendirme (Redirect) ile Giriş Yap</span>
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>Beni Hatırla (Oturumu açık tut)</span>
              </label>

              {lastRememberedEmail && (
                <button
                  type="button"
                  onClick={() => void handleSignIn(true)}
                  disabled={submitting || quickSubmitting}
                  className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  Farklı hesap seç
                </button>
              )}
            </div>

            {lastRememberedEmail && (
              <div className="mt-2.5 rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-900">
                Anımsatıcı: Son giriş yapılan hesap <strong className="font-mono">{lastRememberedEmail}</strong>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleSignIn(false)}
              disabled={submitting || quickSubmitting}
              className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <LogIn className="h-4 w-4" />
              <span>{submitting ? 'Bağlanıyor...' : 'Giriş Yap'}</span>
            </button>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>İlk kayıt olan kullanıcı otomatik Süperadmin olarak yetkilendirilir.</span>
            </div>
            <PWAInstallButton />
          </div>

          {/* Quick Email Login for Dev / Testing without domain restriction */}
          <div className="mt-6 border-t border-slate-100 pt-5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Mail className="h-3.5 w-3.5 text-slate-500" />
                Test / Kurumsal E-posta ile Hızlı Giriş
              </span>
              <span className="text-[10px] font-medium text-slate-400">Domain kısıtsız</span>
            </div>
            <form onSubmit={(e) => void handleQuickEmailSignIn(e)} className="mt-2.5 flex gap-2">
              <input
                type="email"
                required
                value={quickEmail}
                onChange={(e) => setQuickEmail(e.target.value)}
                placeholder="ornek@sgdd-asam.org"
                disabled={submitting || quickSubmitting}
                className="min-w-0 flex-1 min-h-[40px] rounded-xl border border-slate-300 bg-slate-50/70 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
              <button
                type="submit"
                disabled={submitting || quickSubmitting}
                className="min-h-[40px] shrink-0 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
              >
                {quickSubmitting ? 'Açılıyor...' : 'Hızlı Giriş'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // 1b. Signed in, but Firestore rules deny reading users/{uid}
  if (profileLoadError) {
    return (
      <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-10">
        <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="flex items-center gap-3 text-rose-700">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">Firestore Erişim İzni Gerekli</h1>
              <p className="text-xs text-slate-500 truncate max-w-[260px]">{activeAuthUser.email}</p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-900 space-y-1.5">
            <p className="font-semibold">Kullanıcı profili okunamadı ({profileLoadError})</p>
            <p className="leading-relaxed">
              Oturumunuz açıldı ancak <strong>{firebaseConfig.projectId}</strong> projesindeki Firestore Güvenlik Kuralları şu anda{' '}
              <code className="font-mono bg-white/80 px-1 rounded">users/{activeAuthUser.uid}</code> belgesine erişimi engelliyor.
            </p>
          </div>

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 space-y-2">
            <p className="font-semibold text-slate-900">Nasıl Çözülür?</p>
            <ol className="list-decimal list-inside space-y-1 text-[11px] leading-relaxed">
              <li>Firebase Console&apos;da Firestore Database → Rules sekmesini açın.</li>
              <li>
                Proje kökündeki <code className="font-mono font-semibold">firestore.rules</code> dosyasının içeriğini yapıştırıp{' '}
                <strong>Publish</strong> butonuna basın.
              </li>
              <li>Ardından aşağıdan &ldquo;Tekrar Dene&rdquo; butonuna tıklayın.</li>
            </ol>
            <a
              href={firestoreRulesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 font-semibold text-blue-700 hover:underline"
            >
              <span>Firebase Console Kuralları Aç</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="mt-5 flex gap-2.5">
            {onRetryProfile && (
              <button
                type="button"
                onClick={onRetryProfile}
                className="flex-1 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                Tekrar Dene
              </button>
            )}
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              Çıkış
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. Signed in, no profile in users collection -> Kayıt Tamamlama
  if (!userProfile) {
    return (
      <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-10">
        <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <UserCheck className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-900">Kayıt Tamamlama</h1>
                <p className="text-xs text-slate-500 truncate max-w-[220px]">{activeAuthUser.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Çıkış
            </button>
          </div>

          <form onSubmit={(e) => void handleCompleteRegistration(e)} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Ad Soyad</label>
              <input
                type="text"
                required
                value={adSoyad}
                onChange={(e) => setAdSoyad(e.target.value)}
                placeholder="Örn: Aynur Yılmaz"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Pozisyon</label>
              <select
                value={pozisyon}
                onChange={(e) => setPozisyon(e.target.value as Pozisyon)}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                {pozisyonOptions.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Bağlı Olduğu Proje</label>
              <select
                value={proje}
                onChange={(e) => setProje(e.target.value as Proje)}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                {projeOptions.map((pr) => (
                  <option key={pr} value={pr}>
                    {pr}
                  </option>
                ))}
              </select>
            </div>

            {displayedError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 space-y-1.5">
                <p>{displayedError}</p>
                {currentHostname && (
                  <p className="font-mono text-[11px] text-rose-950 select-all">
                    Hostname: {currentHostname}
                  </p>
                )}
                {errorCode === 'permission-denied' && (
                  <a
                    href={firestoreRulesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                  >
                    <span>Firebase Console Kuralları Aç</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 flex min-h-[48px] w-full items-center justify-center rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Kaydediliyor...' : 'Kaydı Tamamla ve Devam Et'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // 3. Profile exists but aktif === false -> Suspended or Pending Admin Approval
  const isSuspended = userProfile.hesapDurumu === 'askida';

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-10">
      <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm text-center">
        {isSuspended ? (
          <>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-700 border border-rose-200">
              <Ban className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-slate-900">Hesabınız Askıya Alındı</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Hesabınız yönetici tarafından pasife alınmıştır. Bir admin hesabınızı tekrar aktif edene kadar sisteme giriş yapamazsınız.
            </p>
          </>
        ) : (
          <>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 border border-amber-200">
              <Clock className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-slate-900">Hesabınız Admin Onayı Bekliyor</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Kaydınız alınmıştır. Birim yöneticiniz veya sistem yöneticisi hesabınızı onayladığında sistem otomatik olarak açılacaktır.
            </p>
          </>
        )}

        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-xs text-slate-700 space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-500">Ad Soyad</span>
            <span className="font-semibold text-slate-900">{userProfile.adSoyad}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Pozisyon</span>
            <span className="font-medium">{userProfile.pozisyon}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Proje</span>
            <span className="font-semibold text-blue-700">{userProfile.proje}</span>
          </div>
          {isSuspended && (
            <div className="flex justify-between">
              <span className="text-slate-500">Durum</span>
              <span className="font-semibold text-rose-700">Askıya Alındı</span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void onSignOut()}
          className="mt-6 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          Farklı Hesapla Giriş Yap
        </button>
      </div>
    </div>
  );
};
