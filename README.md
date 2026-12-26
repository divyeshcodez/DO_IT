# DOIT — Cross-Platform Accountability PWA (Firebase + Sarvam AI)

> **Make promises. Keep them.**
>
> *"DOIT doesn't just remind you what to do. It holds you accountable for doing it."*

DOIT is a **single responsive Progressive Web App (PWA)** for Windows, Android, iPhone, and tablets, powered by **Firebase** (Auth, Cloud Firestore, Cloud Functions v2, Cloud Storage, Cloud Messaging) and **Sarvam AI (`sarvam-105b`)**.

---

## Architecture

- **Frontend PWA**: React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + `vite-plugin-pwa` (`injectManifest`).
- **Authentication**: Firebase Authentication (Email/Password).
- **Database**: Cloud Firestore (`users/{uid}/goals`, `users/{uid}/commitments`, `users/{uid}/evidence`, `users/{uid}/fcmTokens`, `users/{uid}/reminderJobs`, and server-only `aiPlannerLogs`).
- **Security Rules**: [firestore.rules](firestore.rules) enforces strict ownership, requires new commitments to start with `status == 'pending'`, and blocks all client writes to `aiPlannerLogs`. [storage.rules](storage.rules) restricts evidence uploads to `evidence/{uid}/*` (`image/*`, max 5 MB).
- **Cloud Functions (2nd Gen, `asia-south1`)** in [`functions/src/index.ts`](functions/src/index.ts):
  - `sarvamPlan` (`onCall`): Calls `POST https://api.sarvam.ai/v2/chat/completions` (`sarvam-105b`) using Firebase Secret Manager (`SARVAM_API_KEY`), requires Firebase Auth, enforces `AI_DAILY_REQUEST_LIMIT` (`25/day/user`), validates structured JSON output, and logs metadata only.
  - `dispatchReminders` (`onSchedule`): Runs every minute to send due `reminderJobs` via Firebase Cloud Messaging (FCM) and deactivate unregistered tokens.
  - `snoozeReminder` (`onCall`): Authenticated snooze helper.

---

## 1. Run Locally

```bash
npm install
cp .env.example .env.local   # Fill in your Firebase public web app config
npm run dev                  # http://localhost:5173
```

Build Cloud Functions:
```bash
npm --prefix functions install
npm run functions:build
```

Run Firebase Emulators locally:
```bash
npx firebase-tools emulators:start
```

---

## 2. Configure Firebase & Deploy

1. Create a Firebase project (Blaze plan required for Cloud Functions outbound network access to Sarvam AI & scheduled functions).
2. Enable **Authentication → Email/Password**, **Cloud Firestore**, **Cloud Storage**, and **Cloud Messaging**.
3. Copy your Web App config into `.env.local` (and your hosting provider's env vars):
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_VAPID_KEY` (Project Settings → Cloud Messaging → Web Push certificates)
4. Update `.firebaserc` with your actual Firebase Project ID.
5. Set `SARVAM_API_KEY` securely in **Firebase Secret Manager** (never in frontend code):
   ```bash
   npx firebase-tools login
   npx firebase-tools functions:secrets:set SARVAM_API_KEY
   ```
6. Deploy rules, indexes, functions, and optional hosting:
   ```bash
   npx firebase-tools deploy --only firestore:rules,firestore:indexes,storage
   npx firebase-tools deploy --only functions
   npm run build
   npx firebase-tools deploy --only hosting
   ```

---

## 3. Install as a PWA

- **Android (Chrome)**: Open your deployed HTTPS URL → tap **`Install DOIT`** or `⋮ → Install app`.
- **iPhone / iPad (Safari)**: Open in Safari → **Share → Add to Home Screen** (required on iOS 16.4+ before enabling FCM push notifications).
- **Windows (Chrome / Edge)**: Click **`Install DOIT`** or the address-bar install icon.

---

## 4. Test Live Sarvam AI

Once deployed with `SARVAM_API_KEY` set:
1. Open DOIT and sign in under **Settings → Account**.
2. Go to **Today** and enter one or more goals (e.g., `"Drink water every 30 minutes from 9 AM to 9 PM"`, `"Study Java for 2 hours after college"`, `"Exercise at 6 PM for 30 minutes"`, or a Hindi/Hinglish goal).
3. Click **`Build My Day`**, verify the `sarvam-105b` summary, conflicts, clarifications, and editable goals, then click **`Confirm & Save Plan`**.
