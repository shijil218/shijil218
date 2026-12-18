# AI providers & streaming (Phase 2)

## Providers
| Provider | Key | Notes |
|---|---|---|
| OpenAI | `OPENAI_API_KEY` | Chat Completions. Set `OPENAI_DEFAULT_MODEL` or pick one in the app. Reasoning models may reject custom temperature. |
| Anthropic Claude | `ANTHROPIC_API_KEY` | Default model `claude-sonnet-5-5` (override with `ANTHROPIC_DEFAULT_MODEL`). Temperature capped at 1. |
| Google Gemini | `GEMINI_API_KEY` | Streaming `streamGenerateContent`. |
| Custom | `CUSTOM_AI_BASE_URL` (+ optional key) | Any OpenAI-compatible server, **https only**; hosts that resolve to private/loopback/metadata addresses are refused (SSRF guard). |

Models are **listed live** from each provider (`GET /api/ai/models?provider=`); no model names are hard-coded except the Anthropic default.
All of these are paid, metered APIs (some have free tiers) — you pay the provider directly.

## Keys
Two sources, per provider: the user's own key saved in **AI models & keys** (AES-256-GCM encrypted with
`AI_KEY_ENCRYPTION_SECRET`, stored in `ai_provider_configs`, which clients cannot read at all), else the server env key.
The API only ever returns the last 4 characters. Without `AI_KEY_ENCRYPTION_SECRET`, per-user keys are disabled.
Requires migration `0003_ai_providers.sql` and `SUPABASE_SERVICE_ROLE_KEY`.

## Chat endpoint
`POST /api/conversations/:id/chat {content, provider?, model?}` → Server-Sent Events:
`start` (saved user message) → `model` → `delta`* → `done` (saved assistant message). Also `fallback` and `error {partial}`.
- **Fallback:** ordered list in AI settings. A provider that fails *before any text* is replaced by the next one. A failure *mid-answer* keeps the partial text and does not switch (two models never mix in one reply).
- **Stop:** the client aborts the request; the server aborts the upstream call, saves the partial reply and logs `aborted`.
- **Context:** newest messages within ~48k characters; follow-ups work because history is replayed.
- **Usage:** every attempt (ok / error / aborted) is logged with provider, model, tokens, latency. If a provider reports no usage the row is marked `estimated` (~4 chars/token). Dashboard: `/usage`.
- Rate limit: 30 chat requests/min/user.

## Not done in this phase
- Android and the Windows app don't stream chat yet (Android still only stores messages).
- Subscription limits (quota enforcement) — usage is recorded but not capped.
- Long-term memory injection (Phase 5), live voice loop (needs speech-to-text).
- Not verified against live provider APIs (no keys here): adapters are tested against mocked streams in each vendor's documented format.
