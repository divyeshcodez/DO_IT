import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { deleteToken, getToken } from 'firebase/messaging';
import { getFirebaseDb, getFirebaseMessaging } from './firebaseClient';

export const FIREBASE_VAPID_KEY = (import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined) ?? '';

export type PushSupportState =
  | 'supported'
  | 'unsupported_browser'
  | 'ios_requires_install'
  | 'missing_vapid';

function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function getPushSupportState(): PushSupportState {
  if (typeof window === 'undefined') return 'unsupported_browser';
  if (isIos() && !isStandalone()) return 'ios_requires_install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return 'unsupported_browser';
  }
  if (!FIREBASE_VAPID_KEY) return 'missing_vapid';
  return 'supported';
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

function tokenDocId(token: string): string {
  return token.slice(-32).replace(/[^a-zA-Z0-9_-]/g, '_');
}

export async function subscribeToWebPush(userId: string): Promise<{
  ok: boolean;
  message: string;
  token?: string;
}> {
  const support = getPushSupportState();
  if (support === 'ios_requires_install') {
    return {
      ok: false,
      message:
        'On iPhone/iPad, install DOIT to your Home Screen first (Share → Add to Home Screen) to enable FCM push reminders.',
    };
  }
  if (support === 'unsupported_browser') {
    return {
      ok: false,
      message: 'This browser does not support Web Push / Firebase Cloud Messaging.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      message: 'Notification permission was denied. Enable notifications in your browser or OS settings.',
    };
  }

  if (support === 'missing_vapid') {
    return {
      ok: false,
      message:
        'Browser notifications enabled, but VITE_FIREBASE_VAPID_KEY is not configured yet for background FCM delivery.',
    };
  }

  try {
    const messaging = await getFirebaseMessaging();
    if (!messaging) {
      return {
        ok: false,
        message: 'Firebase Cloud Messaging is unavailable (check VITE_FIREBASE_* config).',
      };
    }

    const registration = await navigator.serviceWorker.ready;
    const token = await getToken(messaging, {
      vapidKey: FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: registration,
    });

    if (!token) {
      return { ok: false, message: 'No FCM registration token returned by browser.' };
    }

    const db = getFirebaseDb();
    if (db && userId) {
      await setDoc(
        doc(db, 'users', userId, 'fcmTokens', tokenDocId(token)),
        {
          token,
          userAgent: navigator.userAgent.slice(0, 200),
          active: true,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    }

    return {
      ok: true,
      token,
      message: 'FCM push reminders enabled. Scheduled reminders will deliver via Firebase Cloud Messaging.',
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Failed to register FCM push token.',
    };
  }
}

export async function unsubscribeFromWebPush(userId?: string): Promise<void> {
  try {
    const messaging = await getFirebaseMessaging();
    if (!messaging) return;
    if (userId) {
      const db = getFirebaseDb();
      const registration = await navigator.serviceWorker?.ready;
      if (db && registration && FIREBASE_VAPID_KEY) {
        const current = await getToken(messaging, {
          vapidKey: FIREBASE_VAPID_KEY,
          serviceWorkerRegistration: registration,
        }).catch(() => '');
        if (current) {
          await deleteDoc(doc(db, 'users', userId, 'fcmTokens', tokenDocId(current))).catch(() => {});
        }
      }
    }
    await deleteToken(messaging).catch(() => {});
  } catch {
    // ignore cleanup errors
  }
}

export async function showLocalFallbackNotification(title: string, body: string): Promise<boolean> {
  if (getNotificationPermission() !== 'granted') return false;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, {
        body,
        icon: '/icon/icon-192.png',
        badge: '/icon/icon-192.png',
      });
      return true;
    }
    new Notification(title, { body, icon: '/icon/icon-192.png' });
    return true;
  } catch {
    return false;
  }
}
