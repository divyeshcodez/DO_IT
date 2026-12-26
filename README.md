# DOIT — Cross-Platform Accountability PWA (Free-Tier Architecture)

> **Make promises. Keep them.**

## Zero-Cost Architecture ($0 Free Tiers)
- **Hosting & Serverless APIs**: **Vercel Hobby** (`dist/` PWA + `/api/sarvam-plan` + `/api/verify-evidence`).
- **Auth & Permanent Database**: **Firebase Spark** (Firebase Authentication + Cloud Firestore).
  - Persists accounts, goals, schedules, commitments, completion history, preferences, streaks, and AI verification feedback.
  - **NO Firebase Cloud Storage** (avoids requiring the Blaze plan).
  - **NO Base64 images in Firestore** (enforced in [`firestore.rules`](firestore.rules)).
- **Text Planning AI**: **Sarvam AI (`sarvam-105b`)** via `POST /api/sarvam-plan` (strictly server-side `SARVAM_API_KEY`).
- **Ephemeral Image Verification**: `POST /api/verify-evidence` accepts compressed images (`<= 900 KB` client-side, `<= 1 MB` server-side), validates MIME & magic bytes, calls **Gemini Vision (`gemini-2.5-flash`)** when `GEMINI_API_KEY` is configured *(never pretends text-only `sarvam-105b` analyzes images)*, **discards the image buffer in `finally`**, and saves only the structured feedback & status (`awaiting_verification` / `rejected`) in Firestore.

---

## Vercel Environment Variables

**Public frontend (also in `.env.local` locally):**
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_VAPID_KEY` *(optional, for FCM)*

**Server-only in Vercel Project Settings → Environment Variables (NO `VITE_` prefix!):**
- `SARVAM_API_KEY` *(Sarvam 105B planning)*
- `AI_DAILY_REQUEST_LIMIT=25`
- `GEMINI_API_KEY` *(optional — free-tier vision model for ephemeral image verification)*
- `VISION_DAILY_REQUEST_LIMIT=15`
- `FIREBASE_PROJECT_ID=doit-cd535`
- `FIREBASE_SERVICE_ACCOUNT_JSON` *(optional — for Firestore `aiPlannerLogs` metadata & persistent cross-instance rate limits)*

---

## Commands
```bash
npm install
npm run typecheck
npm run build
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

## Known Limitations
- **Image verification**: Requires `GEMINI_API_KEY` on Vercel; without it, `/api/verify-evidence` honestly returns `503 vision_not_configured`, discards the image, and records metadata for manual review.
- **No permanent photo gallery**: Uploaded evidence images are discarded immediately after verification to stay strictly on Firebase Spark (free tier).
- **Rate limits without service account**: Without `FIREBASE_SERVICE_ACCOUNT_JSON`, Vercel uses a per-instance in-memory daily counter alongside Firestore client data sync.
