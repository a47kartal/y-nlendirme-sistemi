import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';

export const firebaseConfig = {
  apiKey: 'AIzaSyDXQQ3AL9twoqnj744oPrg8yjyMLSd98Xs',
  authDomain: 'asamresepsiyon.firebaseapp.com',
  projectId: 'asamresepsiyon',
  storageBucket: 'asamresepsiyon.firebasestorage.app',
  messagingSenderId: '655647258934',
  appId: '1:655647258934:web:4ff4cb7c1283d877a89b97',
  measurementId: 'G-9ENXKT0G64',
};

export const VAPID_KEY =
  'BG658q-FYIZmFDUba_BFR-HgLQokGOZvdvSsNBlkB8rct3cV0JaVM00aruJyCYL9_WrpYSsQP0nRODD6-orfu3U';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();

export async function applyAuthPersistence(rememberMe: boolean): Promise<void> {
  try {
    await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
  } catch {
    // Ignore storage persistence issues in restricted iframes
  }
}

export function buildGoogleProvider(forceAccountSelect: boolean): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  if (forceAccountSelect) {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  return provider;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firebase bağlantısı çevrimdışı görünüyor. Yapılandırmayı kontrol edin.');
      return false;
    }
    return true;
  }
}

export async function registerFCMToken(
  onForegroundMessage?: (payload: MessagePayload) => void
): Promise<string | null> {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return null;
    }

    if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return null;
    } else if (Notification.permission !== 'granted') {
      return null;
    }

    const supported = await isSupported();
    if (!supported) {
      return null;
    }

    let swRegistration: ServiceWorkerRegistration | undefined;
    if ('serviceWorker' in navigator) {
      swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
        scope: '/firebase-cloud-messaging-push-scope',
      });
    }

    const messaging = getMessaging(app);
    if (onForegroundMessage) {
      onMessage(messaging, onForegroundMessage);
    }

    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: swRegistration,
    });
    return token || null;
  } catch (err) {
    console.warn('FCM token alınamadı:', err);
    return null;
  }
}

export async function showSystemNotification(title: string, body: string, tag?: string): Promise<void> {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    const notifOptions: NotificationOptions = {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: tag || 'asam-vaka',
      silent: false,
    };

    // Prefer native Notification constructor on desktop browsers so alerts pop reliably while browser is open
    try {
      const n = new Notification(title, notifOptions);
      n.onclick = () => {
        try {
          window.focus();
          n.close();
        } catch {
          // ignore
        }
      };
      return;
    } catch {
      // Android Chrome disallows `new Notification()` and requires ServiceWorkerRegistration.showNotification()
    }

    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, notifOptions);
      }
    }
  } catch {
    // Ignore browser notification restrictions inside nested iframes
  }
}
