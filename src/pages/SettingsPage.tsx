import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Bell,
  CheckCircle2,
  Cloud,
  Download,
  LogOut,
  Moon,
  Share,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { getFirebaseStatus } from '../lib/storage';
import type { PushSupportState } from '../lib/webPush';
import { getSarvamStatus } from '../services/sarvamProvider';
import type {
  DoitState,
  SupportedLocale,
  UserPreferences,
  UserProfile,
} from '../lib/types';

interface SettingsPageProps {
  profile: UserProfile;
  preferences: UserPreferences;
  fullState: DoitState;
  firebaseConfigured: boolean;
  authUser: User | null;
  notificationPermission: NotificationPermission | 'unsupported';
  pushSupport: PushSupportState;
  pushSubscribed: boolean;
  pushMessage: string | null;
  canPromptInstall: boolean;
  isInstalled: boolean;
  isIos: boolean;
  onPromptInstall: () => void;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onEnableWebPush: () => Promise<unknown>;
  onSendTestNotification: () => Promise<unknown>;
  onSignIn: (email: string, password: string) => Promise<{ error: string | null }>;
  onSignUp: (email: string, password: string) => Promise<{ error: string | null }>;
  onSignOut: () => Promise<void>;
  onClearAllData: () => void;
}

const LOCALES: Array<{ value: SupportedLocale; label: string }> = [
  { value: 'en-IN', label: 'English (India)' },
  { value: 'hi-IN', label: 'Hindi' },
  { value: 'ta-IN', label: 'Tamil' },
  { value: 'te-IN', label: 'Telugu' },
  { value: 'kn-IN', label: 'Kannada' },
  { value: 'mr-IN', label: 'Marathi' },
  { value: 'bn-IN', label: 'Bengali' },
  { value: 'gu-IN', label: 'Gujarati' },
];

export function SettingsPage({
  profile,
  preferences,
  fullState,
  firebaseConfigured,
  authUser,
  notificationPermission,
  pushSupport,
  pushSubscribed,
  pushMessage,
  canPromptInstall,
  isInstalled,
  isIos,
  onPromptInstall,
  onUpdateProfile,
  onUpdatePreferences,
  onEnableWebPush,
  onSendTestNotification,
  onSignIn,
  onSignUp,
  onSignOut,
  onClearAllData,
}: SettingsPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authFeedback, setAuthFeedback] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const sarvam = getSarvamStatus();
  const firebaseStatus = getFirebaseStatus();

  async function handleAuth(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password.trim()) return;
    setAuthBusy(true);
    setAuthFeedback(null);
    const res =
      authMode === 'signin'
        ? await onSignIn(email.trim(), password)
        : await onSignUp(email.trim(), password);
    setAuthBusy(false);
    setAuthFeedback(
      res.error
        ? res.error
        : authMode === 'signup'
          ? 'Account created! Check your email if confirmation is enabled.'
          : 'Signed in and syncing.'
    );
  }

  function handleExport() {
    const blob = new Blob([JSON.stringify(fullState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `doit-pwa-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 lg:px-8 pt-6 lg:pt-10 pb-28 lg:pb-16 space-y-6 animate-fade-in">
      <header>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em]">Settings</h1>
        <p className="mt-1 text-sm text-[#A1A1AA]">
          Profile, theme, PWA install, Web Push reminders, and account sync.
        </p>
      </header>

      {/* Profile & Theme */}
      <section className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium uppercase tracking-[0.12em] text-[#71717A]">
            Profile & theme
          </h2>
          <div className="inline-flex rounded-lg bg-[#09090B] border border-white/[0.08] p-0.5">
            <button
              type="button"
              onClick={() => onUpdatePreferences({ theme: 'dark' })}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs cursor-pointer ${
                preferences.theme === 'dark' ? 'bg-white/10 text-[#F4F4F5]' : 'text-[#71717A]'
              }`}
            >
              <Moon className="h-3 w-3" />
              Dark
            </button>
            <button
              type="button"
              onClick={() => onUpdatePreferences({ theme: 'light' })}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs cursor-pointer ${
                preferences.theme === 'light' ? 'bg-white/15 text-[#F4F4F5]' : 'text-[#71717A]'
              }`}
            >
              <Sun className="h-3 w-3" />
              Light
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">Display name</label>
            <input
              type="text"
              value={profile.name}
              onChange={(e) => onUpdateProfile({ name: e.target.value })}
              placeholder="Optional"
              className="w-full h-9 rounded-lg bg-[#09090B] border border-white/10 px-3 text-xs text-[#F4F4F5]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">Day starts</label>
            <input
              type="time"
              value={preferences.dayStartTime}
              onChange={(e) => onUpdatePreferences({ dayStartTime: e.target.value })}
              className="w-full h-9 rounded-lg bg-[#09090B] border border-white/10 px-3 text-xs text-[#F4F4F5]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">Day ends</label>
            <input
              type="time"
              value={preferences.dayEndTime}
              onChange={(e) => onUpdatePreferences({ dayEndTime: e.target.value })}
              className="w-full h-9 rounded-lg bg-[#09090B] border border-white/10 px-3 text-xs text-[#F4F4F5]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">Default snooze (min)</label>
            <input
              type="number"
              min={1}
              max={60}
              value={preferences.defaultSnoozeMinutes}
              onChange={(e) =>
                onUpdatePreferences({ defaultSnoozeMinutes: Math.max(1, Number(e.target.value) || 10) })
              }
              className="w-full h-9 rounded-lg bg-[#09090B] border border-white/10 px-3 text-xs text-[#F4F4F5] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">Language (future Sarvam AI)</label>
            <select
              value={preferences.preferredLocale}
              onChange={(e) =>
                onUpdatePreferences({ preferredLocale: e.target.value as SupportedLocale })
              }
              className="w-full h-9 rounded-lg bg-[#09090B] border border-white/10 px-3 text-xs text-[#F4F4F5]"
            >
              {LOCALES.map((loc) => (
                <option key={loc.value} value={loc.value} className="bg-[#18181B]">
                  {loc.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-xs text-[#A1A1AA] cursor-pointer">
          <input
            type="checkbox"
            checked={preferences.soundEnabled}
            onChange={(e) => onUpdatePreferences({ soundEnabled: e.target.checked })}
            className="accent-[#C8FF3E] h-4 w-4"
          />
          Play chime when focus sessions finish
        </label>
      </section>

      {/* Account & Cloud Sync (Firebase) */}
      <section className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-[#C8FF3E]" />
            <h2 className="text-sm font-semibold text-[#F4F4F5]">Account & Cross-Device Sync</h2>
          </div>
          <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/[0.06] text-[#A1A1AA]">
            {authUser ? 'Synced' : firebaseConfigured ? 'Ready' : 'Local only'}
          </span>
        </div>

        {authUser ? (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#09090B]/70 border border-white/[0.07] p-3.5 text-xs">
            <div>
              <p className="font-medium text-[#F4F4F5]">{authUser.email}</p>
              <p className="text-[#71717A] mt-0.5">Realtime sync active across Windows, Android & iPhone.</p>
            </div>
            <Button variant="secondary" size="sm" onClick={onSignOut}>
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </Button>
          </div>
        ) : firebaseConfigured ? (
          <form onSubmit={handleAuth} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-9 rounded-lg bg-[#09090B] border border-white/10 px-3 text-xs text-[#F4F4F5]"
              />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min 6 chars)"
                className="h-9 rounded-lg bg-[#09090B] border border-white/10 px-3 text-xs text-[#F4F4F5]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary" size="sm" disabled={authBusy}>
                {authMode === 'signin' ? 'Sign in' : 'Create account'}
              </Button>
              <button
                type="button"
                onClick={() => setAuthMode(authMode === 'signin' ? 'signup' : 'signin')}
                className="text-xs text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
              >
                {authMode === 'signin' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
              </button>
            </div>
            {authFeedback && <p className="text-xs text-[#C8FF3E]">{authFeedback}</p>}
          </form>
        ) : (
          <p className="text-xs text-[#71717A] leading-relaxed">{firebaseStatus.reason}</p>
        )}
      </section>

      {/* Web Push Notifications */}
      <section className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-[#C8FF3E]" />
          <h2 className="text-sm font-semibold text-[#F4F4F5]">Push Reminders (FCM)</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl bg-[#09090B]/70 border border-white/[0.07] p-3">
            <p className="text-[10px] uppercase tracking-wider text-[#71717A]">Permission</p>
            <p className="mt-1 font-medium capitalize text-[#F4F4F5]">{notificationPermission}</p>
          </div>
          <div className="rounded-xl bg-[#09090B]/70 border border-white/[0.07] p-3">
            <p className="text-[10px] uppercase tracking-wider text-[#71717A]">Push Delivery</p>
            <p className="mt-1 font-medium text-[#F4F4F5]">
              {pushSubscribed
                ? 'Subscribed (FCM active)'
                : pushSupport === 'missing_vapid'
                  ? 'Missing FCM VAPID key'
                  : pushSupport === 'ios_requires_install'
                    ? 'Install PWA on iOS first'
                    : pushSupport === 'unsupported_browser'
                      ? 'Not supported here'
                      : 'Ready to subscribe'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="primary" size="sm" onClick={onEnableWebPush}>
            <Bell className="h-3.5 w-3.5" />
            {pushSubscribed ? 'Refresh Push Subscription' : 'Enable Push Reminders'}
          </Button>
          <Button variant="secondary" size="sm" onClick={onSendTestNotification}>
            Test Notification
          </Button>
        </div>

        {pushMessage && <p className="text-xs text-[#C8FF3E]">{pushMessage}</p>}

        <p className="text-[11px] text-[#71717A] leading-relaxed">
          <strong className="text-[#A1A1AA]">Honest architecture note:</strong> DOIT never pretends a browser tab or service worker runs continuously. Future reminders are queued in Firestore (<code className="text-[#A1A1AA]">reminderJobs</code>) and delivered via the scheduled <code className="text-[#A1A1AA]">dispatchReminders</code> Cloud Function using Firebase Cloud Messaging (FCM). On iOS, Safari requires adding DOIT to the Home Screen first (iOS 16.4+).
        </p>
      </section>

      {/* PWA Installation Guide */}
      <section className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[#C8FF3E]" />
            <h2 className="text-sm font-semibold text-[#F4F4F5]">Install DOIT (PWA)</h2>
          </div>
          {isInstalled ? (
            <span className="inline-flex items-center gap-1 text-xs text-[#C8FF3E]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Installed
            </span>
          ) : canPromptInstall ? (
            <Button variant="primary" size="sm" onClick={onPromptInstall}>
              <Download className="h-3.5 w-3.5" />
              Install now
            </Button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-[#A1A1AA]">
          <div className="rounded-xl bg-[#09090B]/60 border border-white/[0.06] p-3.5 space-y-1.5">
            <p className="font-medium text-[#F4F4F5]">Windows / Laptop</p>
            <p className="text-[#71717A] leading-relaxed">
              Open in Chrome or Edge and click the install icon in the address bar (or menu → Install DOIT).
            </p>
          </div>
          <div className="rounded-xl bg-[#09090B]/60 border border-white/[0.06] p-3.5 space-y-1.5">
            <p className="font-medium text-[#F4F4F5]">Android</p>
            <p className="text-[#71717A] leading-relaxed">
              Open in Chrome, tap the install banner or ⋮ menu → <strong className="text-[#A1A1AA]">Install app</strong>.
            </p>
          </div>
          <div className="rounded-xl bg-[#09090B]/60 border border-white/[0.06] p-3.5 space-y-1.5">
            <p className="font-medium text-[#F4F4F5] inline-flex items-center gap-1">
              iPhone / iPad {isIos && <Share className="h-3 w-3 text-[#C8FF3E]" />}
            </p>
            <p className="text-[#71717A] leading-relaxed">
              Open in Safari, tap <strong className="text-[#A1A1AA]">Share</strong> → <strong className="text-[#A1A1AA]">Add to Home Screen</strong>.
            </p>
          </div>
        </div>
      </section>

      {/* AI & Data */}
      <section className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-5 space-y-4 text-xs">
        <div className="flex items-start justify-between gap-4 pb-3 border-b border-white/[0.06]">
          <div>
            <p className="font-medium text-[#F4F4F5]">Sarvam AI Planner</p>
            <p className="text-[#71717A] mt-0.5">{sarvam.reason}</p>
          </div>
          <span className="shrink-0 px-2 py-0.5 rounded-full bg-white/[0.06] text-[#A1A1AA]">
            Local fallback
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[#71717A]">
            {fullState.goals.length} goals · {fullState.commitments.length} commitments ·{' '}
            {fullState.evidence.length} evidence items
          </p>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleExport}>
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </Button>
            <Button variant="danger" size="sm" onClick={onClearAllData}>
              <Trash2 className="h-3.5 w-3.5" />
              Reset local
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
