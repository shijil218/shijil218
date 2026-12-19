# Deploying MY AI (Phase 7)

Nothing here deploys anything for you — it gives you tested building blocks. You supply the accounts, domain and secrets.

## What runs where
```
 Browser ──https──▶ [ TLS: Caddy / your load balancer ] ──▶ web (nginx: static SPA + /api proxy) ──▶ server (Node API) ──▶ Supabase (Postgres, Auth, Storage)
 Android ─────────https──────────────────────────────────────────────────────────────────────────▶ server  (API_URL)
```
- **Supabase** – hosted by Supabase (database, auth, private storage). Not self-hosted by these files.
- **server** – `deploy/Dockerfile.server`. Holds *every* secret (service-role key, provider keys). Never exposed directly; only `web` talks to it.
- **web** – `deploy/Dockerfile.web`. nginx serves the SPA, proxies `/api/` to `server` (SSE-safe: buffering off), sets the CSP and security headers.
- **Android** – a signed APK/AAB that calls the same server over HTTPS.

## Paid / third-party services (decide before you deploy)
| Service | Needed for | Cost model |
|---|---|---|
| Supabase | everything (auth, DB, storage) | free tier works to start; paid plan recommended for production (backups, no pausing) |
| A host with Docker (VPS, Fly, Render, Railway, …) and a domain | running server + web | roughly $5+/month, domain ~$10/year |
| Anthropic / OpenAI / Gemini API | chat | pay per token; users may also bring their own key (stored encrypted) |
| ElevenLabs | voice cloning, premium TTS, Scribe STT | subscription + usage; cloning needs a paid plan |
| Google Cloud TTS/STT | alternative speech | pay per use |
| Google Play Console | Play Store release | one-time $25 (sideloading the APK is free) |
| GitHub Actions / GHCR | CI + images | free for public repos; limits on private |
Everything optional can be left unset; those features report as disabled in `/ready`.

## 1. Supabase (production)
1. Create the project. Run `supabase/migrations/0001…0004` **in order** (SQL editor or `supabase db push`).
2. Verify the isolation rules on your own machine first: `npm run test:db` (or CI's `database` job).
3. Auth → Providers: keep Email on and **Confirm email ON**. Auth → URL Configuration: Site URL = your https origin; add it to Redirect URLs.
4. Enable backups (paid plans) and note the project URL, `anon` key and `service_role` key.
5. The `service_role` key bypasses RLS: it goes only in the server's environment — never in the web build, Android build, or git.

## 2. Server + web with Docker Compose
```bash
cp deploy/.env.production.example deploy/.env.production      # fill in every value
docker compose -f deploy/docker-compose.yml --env-file deploy/.env.production up -d --build
scripts/smoke.sh http://localhost:8080 
```
HTTPS is **required** in production: browsers only allow the microphone on https. Either put your platform's TLS/load balancer in front of `web`, or `--profile tls` (Caddy, automatic Let's Encrypt, needs `DOMAIN` DNS pointing at the machine; this profile was **not** tested here).
`SUPABASE_URL` / `SUPABASE_ANON_KEY` are baked into the web image at build time (they are public); change them → rebuild.

### Server environment
| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV=production` | yes (compose sets it) | enables strict startup checks and JSON request logs |
| `SUPABASE_URL` | yes | must be https in production |
| `SUPABASE_ANON_KEY` | yes | public key |
| `CORS_ORIGINS` | yes | comma-separated https origins of the web app; no `*`, no localhost |
| `SUPABASE_SERVICE_ROLE_KEY` | for voice/AI/STT/sessions | secret |
| `AI_KEY_ENCRYPTION_SECRET` | with the service key | encrypts users' own provider keys; changing it makes stored keys unreadable |
| `ANTHROPIC_API_KEY` `OPENAI_API_KEY` `GEMINI_API_KEY` | optional | server-wide provider keys |
| `ELEVENLABS_API_KEY` `GOOGLE_TTS_API_KEY` | optional | voice features |
| `TRUST_PROXY` | no (compose: 2) | number of proxies in front of the server, for correct rate-limit IPs |
The server **refuses to start** in production if CORS is localhost/wildcard, Supabase isn't https, the encryption secret is missing, or `ALLOW_PRIVATE_CUSTOM_URLS` is on — the message lists the problems (never the secrets).

Probes: `GET /health` (liveness, used by Docker), `GET /ready` (which features are configured — booleans only). Through nginx only `/api/*` and `/healthz` are public.

## 3. Android release
```bash
keytool -genkeypair -v -keystore my-ai-release.jks -alias myai -keyalg RSA -keysize 2048 -validity 10000
```
**Back up this keystore and its passwords** — Play updates must be signed by the same key. Never commit it (git-ignored).
Create `apps/android/keystore.properties` (git-ignored):
```
storeFile=/absolute/path/my-ai-release.jks
storePassword=…
keyAlias=myai
keyPassword=…
```
and `apps/android/local.properties` with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `API_URL=https://api.yourdomain` (release builds **fail** if `API_URL` isn't https; release builds also forbid cleartext).
```bash
cd apps/android && VERSION_CODE=2 VERSION_NAME=0.2.0 ./gradlew assembleRelease bundleRelease
# APK: app/build/outputs/apk/release/app-release.apk   AAB (Play): app/build/outputs/bundle/release/app-release.aab
```
Without a keystore you get `app-release-unsigned.apk`. `versionCode` must increase on every Play upload. Play also needs a privacy policy URL (the app records the mic and can clone voices), a data-safety form, and a microphone-permission explanation.

## 4. CI / releases (GitHub Actions)
- `.github/workflows/ci.yml` – typecheck, tests and build (Node), migrations + RLS (Postgres), Android unit tests + debug build, and both Docker builds.
- `.github/workflows/release.yml` – on a `v*` tag: pushes `ghcr.io/<owner>/<repo>-server` and `-web`, builds the signed APK/AAB, attaches them to a GitHub release. Repository secrets: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `API_URL`, `ANDROID_KEYSTORE_BASE64` (`base64 -w0 my-ai-release.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.

## 5. After deploying
Run `scripts/smoke.sh https://your-domain` (health, SPA, CSP, nosniff, anonymous API → 401, foreign-origin CORS refused, HTTPS). Then sign up, chat, and try voice on a real device.

## What was and wasn't verified
Verified in the build environment: server/web unit tests, `npm run test:db` (RLS), both Docker images built and run together (health, proxying, CSP on every route, 401, CORS), the compose file parses, `assembleRelease`/`bundleRelease` succeed with R8, the signed APK verifies with `apksigner`, serializer classes survive minification, `scripts/smoke.sh` passes against the running stack.
**Not verified:** the GitHub workflows (never run), the Caddy TLS profile, the real Supabase-backed stores and `sign-out-others` against a live project, real AI/STT/TTS provider calls, the release APK on a real device or emulator (R8 can break reflection-based code that unit tests don't reach — smoke-test the release build before shipping), Play Store submission.
Known limits: sync is polling (≈10 s), not push; no subscription/usage-limit enforcement yet; TTS starts after the full reply (not streamed during generation).
