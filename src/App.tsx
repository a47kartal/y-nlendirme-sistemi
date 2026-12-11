import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  registerFCMToken,
  showSystemNotification,
  testConnection,
} from './lib/firebase';
import { getTodayStr } from './lib/dateUtils';
import { playNotificationChime, unlockAudioContext } from './lib/sound';
import {
  saveUserFcmToken,
  syncImmutableSuperAdminDoc,
  updateUserPresence,
} from './services/firestoreService';
import {
  DEFAULT_DRIVE_FOLDER_ID,
  DEFAULT_DRIVE_WEBHOOK_URL,
  DEFAULT_SYSTEM_LISTS,
  enforceSuperAdminProfile,
  isImmutableSuperAdminEmail,
  ROLLER,
  type AppTab,
  type Appointment,
  type ArchiveConfig,
  type ArchiveSummary,
  type AuthSessionUser,
  type ConsentFolder,
  type ConsentForm,
  type DynamicEntry,
  type DynamicTable,
  type NotificationItem,
  type QuickAuthSession,
  type Referral,
  type SiraGItem,
  type StatusLog,
  type SystemListsConfig,
  type UserProfile,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { Header } from './components/Header';
import { Navigation } from './components/Navigation';
import { OfflineIndicator } from './components/PWAInstallButton';
import { WaitingDashboardView } from './components/WaitingDashboardView';
import { ReferralsView } from './components/ReferralsView';
import { AppointmentsView } from './components/AppointmentsView';
import { SiraGView } from './components/SiraGView';
import { ConsentFormsView } from './components/ConsentFormsView';
import { DynamicTrackingView } from './components/DynamicTrackingView';
import { DashboardView } from './components/DashboardView';
import { AdminArchiveView } from './components/AdminArchiveView';

interface ToastState {
  id: number;
  message: string;
  type: 'success' | 'error';
}

const QUICK_SESSION_STORAGE_KEY = 'asam_quick_auth_session';

function loadQuickSession(): QuickAuthSession | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(QUICK_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QuickAuthSession>;
    if (parsed && typeof parsed.uid === 'string' && typeof parsed.email === 'string') {
      return {
        uid: parsed.uid,
        email: parsed.email,
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeStringArray(arr: unknown, fallback: string[]): string[] {
  if (!Array.isArray(arr)) return [...fallback];
  const cleaned = arr.map((item) => String(item || '').trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : [...fallback];
}

function AppContent() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [quickSession, setQuickSession] = useState<QuickAuthSession | null>(() => loadQuickSession());
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authErrorBanner, setAuthErrorBanner] = useState('');
  const [profileLoadError, setProfileLoadError] = useState('');
  const [profileRetryTick, setProfileRetryTick] = useState(0);
  const [fatalSnapshotError, setFatalSnapshotError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('waiting_dashboard');

  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [statusLogs, setStatusLogs] = useState<StatusLog[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [consentFolders, setConsentFolders] = useState<ConsentFolder[]>([]);
  const [consentForms, setConsentForms] = useState<ConsentForm[]>([]);
  const [siraGItems, setSiraGItems] = useState<SiraGItem[]>([]);
  const [siraGPermissionError, setSiraGPermissionError] = useState(false);
  const [dynamicTables, setDynamicTables] = useState<DynamicTable[]>([]);
  const [dynamicEntries, setDynamicEntries] = useState<DynamicEntry[]>([]);
  const [rawNotifications, setRawNotifications] = useState<NotificationItem[]>([]);
  const [archiveSummaries, setArchiveSummaries] = useState<ArchiveSummary[]>([]);
  const [archiveConfig, setArchiveConfig] = useState<ArchiveConfig>({
    webhookUrl: DEFAULT_DRIVE_WEBHOOK_URL,
    folderId: DEFAULT_DRIVE_FOLDER_ID,
  });
  const [systemLists, setSystemLists] = useState<SystemListsConfig>(DEFAULT_SYSTEM_LISTS);

  const [isMuted, setIsMuted] = useState(false);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );
  const [toast, setToast] = useState<ToastState | null>(null);

  const knownNotifIdsRef = useRef<Set<string> | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, message, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4500);
  }, []);

  // Test Firestore connectivity on boot
  useEffect(() => {
    void testConnection();
  }, []);

  // Subscribe to settings/system_lists unconditionally so initial registration sees admin-added positions & projects
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'system_lists'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<SystemListsConfig>;
          setSystemLists({
            pozisyonlar: sanitizeStringArray(data.pozisyonlar, DEFAULT_SYSTEM_LISTS.pozisyonlar),
            projeler: sanitizeStringArray(data.projeler, DEFAULT_SYSTEM_LISTS.projeler),
            neredenYonSecenekleri: sanitizeStringArray(
              data.neredenYonSecenekleri,
              DEFAULT_SYSTEM_LISTS.neredenYonSecenekleri
            ),
            danismanlikTurleri: sanitizeStringArray(
              data.danismanlikTurleri,
              DEFAULT_SYSTEM_LISTS.danismanlikTurleri
            ),
            gorusmeTurleri: sanitizeStringArray(
              data.gorusmeTurleri,
              DEFAULT_SYSTEM_LISTS.gorusmeTurleri
            ),
            personelDurumlari: sanitizeStringArray(
              data.personelDurumlari,
              DEFAULT_SYSTEM_LISTS.personelDurumlari
            ),
            updatedByAd: data.updatedByAd,
            updatedAt: data.updatedAt,
          });
        } else {
          setSystemLists(DEFAULT_SYSTEM_LISTS);
        }
      },
      () => {
        // Fallback silently to DEFAULT_SYSTEM_LISTS if Firestore rules haven't been published yet
      }
    );
    return () => unsub();
  }, []);

  const activeAuthUser: AuthSessionUser | null = useMemo(() => {
    if (firebaseUser) {
      return {
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        displayName: firebaseUser.displayName || '',
        isQuickSession: false,
      };
    }
    if (quickSession) {
      return {
        uid: quickSession.uid,
        email: quickSession.email,
        displayName: quickSession.displayName || '',
        isQuickSession: true,
      };
    }
    return null;
  }, [firebaseUser, quickSession]);

  const handleQuickLogin = useCallback((session: QuickAuthSession) => {
    try {
      window.localStorage.setItem(QUICK_SESSION_STORAGE_KEY, JSON.stringify(session));
    } catch {
      // Ignore storage quota errors
    }
    setAuthErrorBanner('');
    setQuickSession(session);
  }, []);

  const handleSignOut = useCallback(async () => {
    const signingOutUid = userProfile?.uid;
    if (signingOutUid) {
      void updateUserPresence(signingOutUid, false);
    }
    try {
      window.localStorage.removeItem(QUICK_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setQuickSession(null);
    setUserProfile(null);
    setSiraGItems([]);
    setSiraGPermissionError(false);
    setAuthErrorBanner('');
    setProfileLoadError('');
    setFatalSnapshotError(null);
    knownNotifIdsRef.current = null;
    if (auth.currentUser) {
      await signOut(auth);
    }
  }, [userProfile?.uid]);

  const captureSnapshotError = useCallback(
    (error: unknown, operationType: OperationType, path: string | null) => {
      try {
        handleFirestoreError(error, operationType, path);
      } catch (err) {
        setFatalSnapshotError(err instanceof Error ? err.message : String(err));
      }
    },
    []
  );

  // Auth State listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (user) {
        setAuthErrorBanner('');
      }
    });
    return () => unsub();
  }, []);

  // Real-time current user profile listener
  useEffect(() => {
    if (!activeAuthUser) {
      setUserProfile(null);
      setProfileLoadError('');
      setAuthLoading(false);
      return;
    }
    setAuthLoading(true);
    setProfileLoadError('');
    const unsub = onSnapshot(
      doc(db, 'users', activeAuthUser.uid),
      (snap) => {
        setProfileLoadError('');
        if (snap.exists()) {
          const rawProfile = snap.data() as UserProfile;
          const normalized = enforceSuperAdminProfile(rawProfile);
          setUserProfile(normalized);
          if (
            isImmutableSuperAdminEmail(rawProfile.email) &&
            (!rawProfile.aktif || ROLLER.some((r) => !rawProfile.roles?.includes(r)))
          ) {
            void syncImmutableSuperAdminDoc(rawProfile);
          }
        } else {
          setUserProfile(null);
        }
        setAuthLoading(false);
      },
      (error) => {
        setAuthLoading(false);
        if (activeAuthUser.isQuickSession) {
          try {
            window.localStorage.removeItem(QUICK_SESSION_STORAGE_KEY);
          } catch {
            // ignore
          }
          setQuickSession(null);
          setAuthErrorBanner(
            `Firestore erişim izni reddedildi (${error.code || 'permission-denied'}). Test/Hızlı giriş için Firestore kuralları açık olmalı veya aşağıdaki hostname Authorized Domains listesine eklenip Google ile giriş yapılmalıdır.`
          );
          return;
        }
        setProfileLoadError(
          error.message || 'Firestore okuma yetkisi reddedildi (Missing or insufficient permissions).'
        );
      }
    );
    return () => unsub();
  }, [activeAuthUser, profileRetryTick]);

  const canSeeAdminPanel = Boolean(
    userProfile && (userProfile.roles.includes('Admin') || userProfile.roles.includes('SuperAdmin'))
  );

  // Redirect away from restricted tabs if role changes or non-admin tries to view them
  useEffect(() => {
    if (
      userProfile &&
      !canSeeAdminPanel &&
      (activeTab === 'consent' || activeTab === 'admin')
    ) {
      setActiveTab('waiting_dashboard');
    }
  }, [userProfile, canSeeAdminPanel, activeTab]);

  // Live online presence heartbeat (for Müdür & Süperadmin Canlı Personel Takip)
  useEffect(() => {
    if (!activeAuthUser || !userProfile?.aktif) return;
    const uid = userProfile.uid;

    void updateUserPresence(uid, true);

    const intervalId = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void updateUserPresence(uid, true);
      }
    }, 45_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void updateUserPresence(uid, true);
      }
    };

    const handleFocus = () => {
      void updateUserPresence(uid, true);
    };

    const handleUnload = () => {
      void updateUserPresence(uid, false);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [activeAuthUser, userProfile?.aktif, userProfile?.uid]);

  const handleRequestPush = useCallback(async () => {
    if (!userProfile) return;
    unlockAudioContext();
    let perm: NotificationPermission | 'unsupported' = 'unsupported';
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        try {
          perm = await Notification.requestPermission();
        } catch {
          perm = Notification.permission;
        }
      } else {
        perm = Notification.permission;
      }
      setPushPermission(perm);
    }

    if (perm === 'granted') {
      const token = await registerFCMToken((payload) => {
        const title = payload.notification?.title || 'Yeni Vaka Bildirimi';
        const body = payload.notification?.body || '';
        if (!isMuted && userProfile.anlikDurum !== 'Görüşmede') {
          playNotificationChime();
        }
        void showSystemNotification(title, body);
        showToast(`${title}: ${body}`);
      });
      if (token) {
        await saveUserFcmToken(userProfile.uid, token);
      }
      if (!isMuted && userProfile.anlikDurum !== 'Görüşmede') {
        playNotificationChime();
      }
      showToast('Masaüstü ve tarayıcı bildirimleri sesli olarak etkinleştirildi.');
    } else if (perm === 'denied') {
      showToast('Tarayıcı bildirim izni engellenmiş. Adres çubuğundaki kilit simgesinden izin verebilirsiniz.', 'error');
    }
  }, [userProfile, isMuted, showToast]);

  // Register FCM automatically if permission was already granted
  useEffect(() => {
    if (!userProfile?.aktif) return;
    const syncPerm = () => {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setPushPermission(Notification.permission);
      }
    };
    window.addEventListener('focus', syncPerm);
    if (pushPermission === 'granted') {
      void registerFCMToken((payload) => {
        const title = payload.notification?.title || 'Yeni Vaka Bildirimi';
        const body = payload.notification?.body || '';
        if (!isMuted && userProfile.anlikDurum !== 'Görüşmede') {
          playNotificationChime();
        }
        void showSystemNotification(title, body);
        showToast(`${title}: ${body}`);
      }).then((token) => {
        if (token) {
          void saveUserFcmToken(userProfile.uid, token);
        }
      });
    }
    return () => window.removeEventListener('focus', syncPerm);
  }, [userProfile?.aktif, userProfile?.uid, userProfile?.anlikDurum, pushPermission, isMuted, showToast]);

  // Real-time Firestore collections when user is authenticated AND active
  useEffect(() => {
    if (!activeAuthUser || !userProfile || !userProfile.aktif) return;

    const unsubs: (() => void)[] = [];

    unsubs.push(
      onSnapshot(
        collection(db, 'users'),
        (snap) => {
          setAllUsers(
            snap.docs.map((d) => enforceSuperAdminProfile(d.data() as UserProfile))
          );
        },
        (err) => captureSnapshotError(err, OperationType.LIST, 'users')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'referrals'), orderBy('createdAt', 'desc')),
        (snap) => {
          setReferrals(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Referral, 'id'>) }))
          );
        },
        (err) => captureSnapshotError(err, OperationType.LIST, 'referrals')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'status_logs'),
        (snap) => {
          setStatusLogs(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StatusLog, 'id'>) }))
          );
        },
        (err) => captureSnapshotError(err, OperationType.LIST, 'status_logs')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'appointments'),
        (snap) => {
          setAppointments(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) }))
          );
        },
        (err) => captureSnapshotError(err, OperationType.LIST, 'appointments')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'consent_folders'), orderBy('createdAt', 'desc')),
        (snap) => {
          setConsentFolders(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ConsentFolder, 'id'>) }))
          );
        },
        (err) => captureSnapshotError(err, OperationType.LIST, 'consent_folders')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'consent_forms'), orderBy('createdAt', 'desc')),
        (snap) => {
          setConsentForms(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ConsentForm, 'id'>) }))
          );
        },
        (err) => captureSnapshotError(err, OperationType.LIST, 'consent_forms')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'sira_g'),
        (snap) => {
          setSiraGPermissionError(false);
          setSiraGItems(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SiraGItem, 'id'>) }))
          );
        },
        () => {
          setSiraGItems([]);
          setSiraGPermissionError(true);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'dynamic_tables'), orderBy('createdAt', 'desc')),
        (snap) => {
          setDynamicTables(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DynamicTable, 'id'>) }))
          );
        },
        (err) => captureSnapshotError(err, OperationType.LIST, 'dynamic_tables')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'dynamic_entries'), orderBy('createdAt', 'desc')),
        (snap) => {
          setDynamicEntries(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DynamicEntry, 'id'>) }))
          );
        },
        (err) => captureSnapshotError(err, OperationType.LIST, 'dynamic_entries')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), orderBy('createdAt', 'desc')),
        (snap) => {
          setRawNotifications(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }))
          );
        },
        (err) => captureSnapshotError(err, OperationType.LIST, 'notifications')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'archive_summaries'), orderBy('createdAt', 'desc')),
        (snap) => {
          setArchiveSummaries(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ArchiveSummary, 'id'>) }))
          );
        },
        (err) => captureSnapshotError(err, OperationType.LIST, 'archive_summaries')
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'archive_config'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Partial<ArchiveConfig>;
            setArchiveConfig({
              webhookUrl: data.webhookUrl || DEFAULT_DRIVE_WEBHOOK_URL,
              folderId: data.folderId || DEFAULT_DRIVE_FOLDER_ID,
            });
          }
        },
        (err) => captureSnapshotError(err, OperationType.GET, 'settings/archive_config')
      )
    );

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [activeAuthUser, userProfile?.aktif, captureSnapshotError]);

  // Filter notifications relevant to the current user or their project
  const myNotifications = useMemo(() => {
    if (!userProfile) return [];
    return rawNotifications.filter(
      (n) =>
        (n.hedefTipi === 'personel' && n.hedefUserId === userProfile.uid) ||
        (n.hedefTipi === 'proje' && n.hedefProje === userProfile.proje)
    );
  }, [rawNotifications, userProfile]);

  // Play chime + dispatch system notification when a new unread notification arrives
  useEffect(() => {
    if (!userProfile || !userProfile.aktif) return;

    if (knownNotifIdsRef.current === null) {
      knownNotifIdsRef.current = new Set(myNotifications.map((n) => n.id));
      return;
    }

    const newlyArrived = myNotifications.filter(
      (n) => !knownNotifIdsRef.current!.has(n.id) && !n.okuyanlar.includes(userProfile.uid)
    );

    myNotifications.forEach((n) => knownNotifIdsRef.current!.add(n.id));

    if (newlyArrived.length > 0) {
      const latest = newlyArrived[0];
      const shouldSilence = isMuted || userProfile.anlikDurum === 'Görüşmede';

      if (!shouldSilence) {
        playNotificationChime();
      }
      void showSystemNotification(latest.baslik, latest.mesaj, latest.id);
      showToast(`${latest.baslik}: ${latest.mesaj}`);
    }
  }, [myNotifications, userProfile, isMuted, showToast]);

  const activeStaff = useMemo(() => allUsers.filter((u) => u.aktif), [allUsers]);

  const pendingReferralsCount = useMemo(
    () => referrals.filter((r) => r.durum === 'Bekliyor').length,
    [referrals]
  );

  const todayAppointmentsCount = useMemo(() => {
    const today = getTodayStr();
    return appointments.filter(
      (a) =>
        (a.randevuTarihi === today || a.gelisTarihi === today) &&
        (a.durum === 'Bekleniyor' || a.durum === 'Geldi')
    ).length;
  }, [appointments]);

  const estimatedBytes = useMemo(() => {
    const totalSerialized =
      JSON.stringify(referrals).length +
      JSON.stringify(appointments).length +
      JSON.stringify(consentFolders).length +
      JSON.stringify(consentForms).length +
      JSON.stringify(statusLogs).length +
      JSON.stringify(dynamicEntries).length +
      JSON.stringify(rawNotifications).length +
      JSON.stringify(archiveSummaries).length +
      JSON.stringify(allUsers).length;
    return totalSerialized;
  }, [
    referrals,
    appointments,
    consentFolders,
    consentForms,
    statusLogs,
    dynamicEntries,
    rawNotifications,
    archiveSummaries,
    allUsers,
  ]);

  if (fatalSnapshotError) {
    throw new Error(fatalSnapshotError);
  }

  if (!activeAuthUser || !userProfile || !userProfile.aktif || authLoading || profileLoadError) {
    return (
      <AuthGate
        activeAuthUser={activeAuthUser}
        userProfile={userProfile}
        authLoading={authLoading}
        systemLists={systemLists}
        externalError={authErrorBanner}
        profileLoadError={profileLoadError}
        onRetryProfile={() => setProfileRetryTick((t) => t + 1)}
        onRegistered={(profile) => setUserProfile(profile)}
        onQuickLogin={handleQuickLogin}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navigation
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        currentUser={userProfile}
        pendingReferralsCount={pendingReferralsCount}
        todayAppointmentsCount={todayAppointmentsCount}
      />

      <div className="lg:pl-64 flex flex-col min-h-screen">
        <Header
          currentUser={userProfile}
          statusOptions={systemLists.personelDurumlari}
          notifications={myNotifications}
          isMuted={isMuted}
          onToggleMute={() => setIsMuted((m) => !m)}
          pushPermission={pushPermission}
          onRequestPush={() => void handleRequestPush()}
          onNotificationSelect={(notif) => {
            if (notif.tip === 'randevu_geldi') setActiveTab('waiting_dashboard');
            else if (notif.tip === 'yonlendirme') setActiveTab('referrals');
          }}
          onSignOut={handleSignOut}
        />

        <main className="mx-auto w-full max-w-7xl flex-1 px-2.5 sm:px-6 py-3 sm:py-6 pb-20 sm:pb-24 lg:pb-8">
          {activeTab === 'waiting_dashboard' && (
            <WaitingDashboardView
              currentUser={userProfile}
              activeStaff={activeStaff}
              referrals={referrals}
              consentForms={consentForms}
              systemLists={systemLists}
              consentFolders={consentFolders}
              siraGItems={siraGItems}
              onGoToReferrals={() => setActiveTab('referrals')}
              onToast={showToast}
            />
          )}

          {activeTab === 'referrals' && (
            <ReferralsView
              currentUser={userProfile}
              activeStaff={activeStaff}
              referrals={referrals}
              consentForms={consentForms}
              systemLists={systemLists}
              consentFolders={consentFolders}
              siraGItems={siraGItems}
              onToast={showToast}
            />
          )}

          {activeTab === 'appointments' && (
            <AppointmentsView
              currentUser={userProfile}
              activeStaff={activeStaff}
              appointments={appointments}
              referrals={referrals}
              consentForms={consentForms}
              systemLists={systemLists}
              onGoToReferrals={() => setActiveTab('referrals')}
              onToast={showToast}
            />
          )}

          {activeTab === 'sirag' && (
            <SiraGView
              currentUser={userProfile}
              activeStaff={activeStaff}
              siraGItems={siraGItems}
              referrals={referrals}
              siraGPermissionError={siraGPermissionError}
              onToast={showToast}
            />
          )}

          {activeTab === 'consent' && canSeeAdminPanel && (
            <ConsentFormsView
              currentUser={userProfile}
              consentFolders={consentFolders}
              consentForms={consentForms}
              onToast={showToast}
            />
          )}

          {activeTab === 'dynamic' && (
            <DynamicTrackingView
              currentUser={userProfile}
              activeStaff={activeStaff}
              systemLists={systemLists}
              tables={dynamicTables}
              entries={dynamicEntries}
              onToast={showToast}
            />
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              currentUser={userProfile}
              allUsers={allUsers}
              referrals={referrals}
              statusLogs={statusLogs}
              archiveSummaries={archiveSummaries}
              systemLists={systemLists}
              siraGItems={siraGItems}
            />
          )}

          {activeTab === 'admin' && canSeeAdminPanel && (
            <AdminArchiveView
              currentUser={userProfile}
              allUsers={allUsers}
              referrals={referrals}
              appointments={appointments}
              consentForms={consentForms}
              dynamicTables={dynamicTables}
              dynamicEntries={dynamicEntries}
              totalDocCounts={{
                referrals: referrals.length,
                appointments: appointments.length,
                consentForms: consentForms.length,
                statusLogs: statusLogs.length,
                dynamicEntries: dynamicEntries.length,
                notifications: rawNotifications.length,
                archiveSummaries: archiveSummaries.length,
                users: allUsers.length,
              }}
              estimatedBytes={estimatedBytes}
              archiveSummaries={archiveSummaries}
              archiveConfig={archiveConfig}
              systemLists={systemLists}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      <OfflineIndicator />

      {/* Toast Banner */}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 z-50 max-w-sm">
          <div
            className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 shadow-lg ${
              toast.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-900'
                : 'border-emerald-200 bg-white text-slate-900'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            )}
            <p className="text-xs font-medium leading-snug flex-1">{toast.message}</p>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
