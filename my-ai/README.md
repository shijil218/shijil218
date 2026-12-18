# MY AI — personal voice assistant

Monorepo. Built phase by phase; **only Phase 1 (+ Android scaffold) exists so far** — see status below.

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
| 2 | AI providers, streaming, fallback, usage | ✅ web + server done, see docs/AI.md; Android/desktop streaming ⏳ |
| 3 | Voice: **TTS engine + Voice Studio done** (see docs/VOICE.md); STT/VAD/live loop ⏳ | 🟡 partial |
| 4 | Voice cloning (consent-based) | ✅ built; untested against live ElevenLabs |
| 5 | Memory | ⏳ |
| 6 | Android / Windows polish + sync | Android scaffold started |
| 7 | Tests, deploy, installers | ⏳ |

**Note:** AI replies need at least one provider key (docs/AI.md). Adapters are tested against mocked provider streams, not live APIs.

Setup: see [docs/SETUP.md](docs/SETUP.md).
