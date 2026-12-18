# Dual Voice Engine

Three voice modes — **My cloned voice**, **Female AI voice**, **Male AI voice** — switchable from the chat header
without touching the conversation. Preference is stored server-side, so it follows the user across Web / Android / Windows.

## Providers and cost (configure on the SERVER only)
| Provider | Env var | Cloning | Pitch | Malayalam | Cost |
|---|---|---|---|---|---|
| ElevenLabs | `ELEVENLABS_API_KEY` | **Yes** | No | *unverified* | Free tier has no instant cloning — cloning needs a paid plan (Starter+) |
| Google Cloud TTS | `GOOGLE_TTS_API_KEY` | No | Yes | **native (ml-IN)** | Free monthly quota, then per-character |
| OpenAI TTS | `OPENAI_API_KEY` | No | No | *unverified* | Pay per use; voices are gender-neutral (OpenAI does not state gender) |

Also required: `SUPABASE_SERVICE_ROLE_KEY` — voice rows and consent records are written **only by the backend**
(clients are read-only under RLS), so a client cannot forge a "cloned" voice or edit its consent record.
Run migration `supabase/migrations/0002_voice_engine.sql`. Keys are never in the DB or the frontend.

The voice library is loaded **live** from each provider (`GET /api/voice/library`); no voice IDs are hard-coded
(OpenAI's built-in names come from its API docs because it has no list endpoint).

## Consent & cloning rules (enforced in `voice/routes.ts`)
- Cloning is refused unless the user attests it is their own voice, **or** names the speaker and records how they authorized it.
- The exact consent text + version, attestation, IP hash and user-agent are stored in `voice_consent_records` (append-only for users).
- Samples must be real WAV/MP3 (magic bytes checked), ≤ 10 MB each, ≤ 25 files.
- A profile is created as `ready` **only after the provider returns a voice id**. If the provider fails, no profile exists (the consent record is kept as an audit trail).
- Deleting a profile deletes the voice **at the provider first**; if that fails the profile is kept and the error shown.
- Samples are forwarded to the provider and **not retained** by MY AI (deliberate privacy choice; no sample bucket is used).
- Spoken text is never stored; `voice_generation_history` keeps only provider/voice/language/character count.

## Languages
`detect.ts` identifies Malayalam, Hindi and Tamil by script, English by default, and **Manglish** (romanised Malayalam)
by a word-list heuristic. Manglish is spoken by an English voice (it is read phonetically). Routing (`engine.ts`):
selected voice → if its provider can't speak the language, fall back to a configured provider that can, picking a voice
from that provider's live list; the UI shows "Using an alternative voice". Languages a provider merely accepts are flagged
*unverified* with a warning. Malayalam quality on ElevenLabs/OpenAI must be judged by listening (use Preview) — it is not claimed.

## API
`GET /api/voice/providers · /library?gender=&language= · /preferences · /profiles · /consent-statement`
`PUT /api/voice/preferences · /providers/:id` · `POST /api/voice/clones (multipart) · /tts · /preview · /profiles/:id/default` · `DELETE /api/voice/profiles/:id`
`/tts` streams audio (ElevenLabs/OpenAI) and aborts the upstream request when the client disconnects (interruption).
Response headers `X-Voice-*` report provider, language, support level and fallback reason.

## Not built yet (be aware)
- **Live conversation loop** (mic → speech-to-text → LLM → voice). It needs the Phase 2 LLM backend and a speech-recognition provider; neither exists yet. Hands-free / push-to-talk / auto-play are **saved settings only** until then. Today, voices play via **Preview** and the **Read aloud** button on assistant messages (which will appear once Phase 2 lands).
- Android and Windows voice UI (Android has chat only; Electron wrapper not started).
- Audio output device routing depends on browser `setSinkId` support; mic/output device choices are per-device (stored locally, not synced).

## Live voice conversation (Phase 3)

Loop: **listen → transcribe → AI answers (streamed) → spoken reply → listen**, on web and Android.

- **Hands-free**: voice-activity detection decides when you start and stop talking (≈0.9 s of quiet ends your turn). Talk while the assistant is speaking or thinking and it stops immediately and listens (barge-in).
- **Push-to-talk**: turn on *Push-to-talk* in Voice Studio → Settings; then hold the mic button while you speak. Nothing is recorded otherwise.
- The mic closes when you press End, leave the app (Android `onStop`) or close the tab. Audio is processed in memory, sent for transcription only, never stored or logged by MY AI.
- Endpoint: `POST /api/voice/transcribe` (multipart `audio`, optional `language` en|ml|hi|ta, optional `provider`). 8 MB max, 60/min/user, magic-byte format check (webm/ogg/wav/mp3/m4a/flac). Providers are tried in order ElevenLabs → OpenAI → Google; a server-side failure falls through to the next, bad input does not.

### Paid services (speech-to-text)
Uses the keys you already set for voice; **each transcribed minute is billed by that provider**:
| Provider | Key | Model | Notes |
|---|---|---|---|
| ElevenLabs | `ELEVENLABS_API_KEY` | Scribe (`scribe_v1`) | |
| OpenAI | `OPENAI_API_KEY` | `gpt-4o-transcribe` | |
| Google Cloud | `GOOGLE_TTS_API_KEY` | Speech-to-Text v1 | The **Cloud Speech-to-Text API must be enabled** on the same Google project; en-IN/ml-IN/hi-IN/ta-IN, auto-detect among them when language is "auto" |

No key = the "Talk" button is disabled with an explanation; nothing is faked. Malayalam/Tamil accuracy is reported as *unverified* for OpenAI and ElevenLabs (the API returns `support`); test with your own voice before relying on it.

### Limits to know
- VAD detects loudness, not words: music/TV nearby can trigger a turn. Echo cancellation is on (browser / Android `VOICE_COMMUNICATION`), but **headphones give the best barge-in**.
- Each turn is a full request cycle (record → STT → LLM → TTS), so expect a couple of seconds of latency; TTS is not yet streamed while the LLM is still generating.
- Verified here with a fake microphone feeding tone bursts and scripted STT/TTS/LLM providers (web, real browser) plus JVM unit tests (Android). **Not yet verified:** real speech accuracy, real provider calls, Android on a device.
