# MY AI — personal voice assistant

Monorepo. Built phase by phase — see status below. Deployment: docs/DEPLOY.md.

```
my-ai/
├─ apps/
│  ├─ server/     Node + TypeScript + Express REST API (JWT-verified, RLS-forwarding)
│  ├─ web/        React + TypeScript + Tailwind (Vite)
│  ├─ android/    Kotlin + Jetpack Compose
│  └─ desktop/    (Phase 6) Electron wrapper around apps/web
├─ supabase/
│  ├─ migrations/ SQL migrations (apply in order)
│  └─ tests/      RLS tests run on a throwaway local Postgres (npm run test:db)
└─ docs/          SETUP.md and per-phase notes
```

## Architecture
Clients (web / Android / desktop) sign in with **Supabase Auth** and send the user's JWT to the **Node API**.
The API verifies the token, then queries Postgres *as that user* (JWT forwarded), so **Row Level Security** is the
real isolation boundary. Provider API keys (Phase 2+) live only on the server. Clients ship only the public
Supabase URL + anon key.

## Status
| Phase | Scope | State |
|---|---|---|
| 1 | Structure, responsive UI, auth, Supabase schema, chat UI + history CRUD/search | ✅ done, tested |
| 2 | AI providers, streaming, fallback, usage | ✅ server + web + Android (builds, unit-tested; not yet run on a device), see docs/AI.md; desktop dropped |
| 3 | Live voice conversation (hands-free, push-to-talk, barge-in) | ✅ server + web + Android (tested with fake mic/providers; no real STT keys or device run yet), see docs/VOICE.md |
| 4 | Voice cloning (consent-based) | ✅ built; untested against live ElevenLabs |
| 5 | Memory (user-controlled notes) | ✅ server + web + Android; see docs/MEMORY.md. Apply migration 0004. Not run on a device. |
| 6 | Cross-device polish + sync (devices, live sync, theme, offline banner) | ✅ web + Android + server; see docs/SYNC.md. Windows dropped. Android not run on a device. |
| 7 | Production hardening, Docker, CI, Android release signing, smoke test | ✅ see docs/DEPLOY.md. Workflows, Caddy TLS and the release APK on a device are unverified. |

**Note:** AI replies need at least one provider key (docs/AI.md). Adapters are tested against mocked provider streams, not live APIs.

Setup: see [docs/SETUP.md](docs/SETUP.md).
