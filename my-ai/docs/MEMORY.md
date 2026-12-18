# Memory (Phase 5)

Memory = short **notes the user owns**. It is deliberately simple and visible: nothing is inferred, summarised or stored behind your back.

## What gets saved — only these three ways
1. You add a note on the **Memory** page (web) / Memory screen (Android).
2. You ask in chat: **"remember that I'm vegetarian"** (also "please remember: …"). Works only if *Save when I ask in chat* is on. MY AI shows a "Saved to memory: …" notice each time.
3. You tap **Remember this** (bookmark icon) on one of your own messages.

The model never decides on its own what to keep. (Automatic extraction is intentionally not built: it would store personal information you didn't choose to store.)

## What it does
- Before each answer, your notes (pinned first, then newest, ≤ ~2,000 characters) are added to the model's instructions, framed as *background that may be outdated*. The chat shows **"Using N saved notes"**.
- Notes are sent to **your chosen AI provider** as part of the prompt, like any other message text — turn memory off if you don't want that.

## Controls
| Control | Effect |
|---|---|
| **Use memory** (master switch, `profiles.memory_enabled`) | Off = nothing is injected or saved; notes are kept. |
| **Save when I ask in chat** (`profiles.memory_auto_save`) | Off = "remember that…" does nothing; save only from the Memory page. |
| **Memory off for this chat** (chat header chip) | That chat neither reads nor writes memory (`memory:false` in the chat request). |
| Private mode / private conversations (`is_private`) | Never read or write memory. |
| Edit · pin · delete · **Export JSON** · **Delete all** (confirmed) | Full control; export contains only your notes. |

## Safety
- Secrets are refused (API keys/tokens, private keys, passwords/PINs/OTPs, Luhn-valid card numbers, Aadhaar-style IDs, long key-like strings) with an explanation. This is a heuristic filter, not a guarantee.
- 500 characters per note, 200 notes per user (database-enforced). Duplicate notes are not re-saved.
- Table `memories` has row-level security: each user can read/write only their own rows; no anonymous access. Verified by `npm run test:db`.
- Memory failures never break chat (the answer proceeds without memory).
- Voice recordings are **not** stored by memory, and spoken text is not saved unless you say "remember that …" (the transcript is then just a normal chat message).

## Setup
Run `supabase/migrations/0004_memory.sql` in the Supabase SQL editor. No new keys, no paid service. API: `GET/POST /api/memory`, `PATCH/DELETE /api/memory/:id`, `GET /api/memory/export`, `DELETE /api/memory?confirm=all`.

## Not built yet (and why)
- Semantic/vector recall: with ≤200 short notes, the notes all fit in the prompt; embeddings would add a paid dependency for no benefit at this size.
- Automatic fact extraction / summaries: see above.
- Per-note "forget" via natural language ("forget that…"): use the Memory page.
- English-only trigger phrase for "remember that…" (other languages: use the button or the Memory page).
