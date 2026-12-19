# Setup (Phase 1)

## Costs
Everything in Phase 1 runs on **free tiers**: Supabase (free plan: 500 MB DB, 50k MAU) and any static/Node host.
Later phases need paid or metered services (LLM API keys, speech and voice-cloning providers) — each will be flagged
before it is integrated.

## 1. Supabase
1. Create a project at supabase.com.
2. SQL Editor → run **every file in `supabase/migrations/` in order**: `0001_foundation.sql` (accounts/chats), `0002_voice_engine.sql` (voice), `0003_ai_providers.sql` (AI keys/usage), `0004_memory.sql` (memory). Run only the ones for features you use; later files depend on earlier ones.
3. Authentication → Providers: Email enabled. (Optional: disable "Confirm email" for local testing.)
4. Authentication → URL Configuration: add `http://localhost:5173` as a redirect URL.
5. Settings → API: copy **Project URL** and the **anon** key. Do not use the service-role key anywhere in Phase 1.

## 2. Backend
```bash
cp apps/server/.env.example apps/server/.env   # fill SUPABASE_URL, SUPABASE_ANON_KEY
npm install
npm run dev:server                              # http://localhost:8787  (GET /health)
```

## 3. Web
```bash
cp apps/web/.env.example apps/web/.env          # fill VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
npm run dev:web                                 # http://localhost:5173
```

## Voice
Run `0002_voice_engine.sql`, then follow [VOICE.md](VOICE.md) for provider keys.

## Android
`cd apps/android && cp local.properties.example local.properties` (set `sdk.dir`, Supabase values, `API_URL`), then `./gradlew :app:assembleDebug` (APK in `app/build/outputs/apk/debug/`) and `./gradlew :app:testDebugUnitTest`. Requires JDK 17 and Android SDK 35.

## Tests
```bash
npm test            # server API tests + web component tests
npm run typecheck
npm run test:db     # migrations + RLS on a temporary local Postgres (requires postgres + psql; run as root)
```
`test:db` proves isolation between users, forged-owner rejection, append-only audit logs and cascade deletes.
The Supabase-backed store itself is exercised only against a live project (not in CI here).

## Production notes
- Set `CORS_ORIGINS` to your real web origin(s). Android/desktop send no Origin and are allowed.
- Production: see [DEPLOY.md](DEPLOY.md) (Docker, strict startup checks, HTTPS, Android signing).

### Android feature status
Streaming chat with Stop, model chip, voice-mode chips, Read aloud, Voice Studio (library, preview, cloning with microphone recording or WAV/MP3 upload, consent, my voices, settings), AI keys/defaults/fallback, and Usage. Needs the `RECORD_AUDIO` permission (requested when you tap record). Verified by JVM unit tests and a successful `assembleDebug`; **not yet run on a device/emulator**. MP3 uploads get format/size checks only — the audio quality analysis works on WAV and on in-app recordings. Live voice conversation (hands-free + push-to-talk + barge-in) is in; it needs a speech-to-text key on the server (see docs/VOICE.md).
