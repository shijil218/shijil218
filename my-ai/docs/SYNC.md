# Cross-device sync & devices (Phase 6)

All data already lives on the server (Supabase), so every device sees the same chats, memory, voice and AI settings. Phase 6 makes that **feel live** and adds device management. Windows/Electron was dropped; clients are **web** and **Android**.

## What syncs, and how fast
| Data | Mechanism |
|---|---|
| Chat list (create/rename/delete on another device) | polled every 12 s on web, 10 s on Android — only while the app is visible — and immediately on focus / return to the app / reconnect |
| Open conversation (messages sent from another device) | polled every 8 s (web) / 10 s (Android); skipped while *this* device is generating or in a live voice conversation, so a stream is never clobbered |
| Theme | stored in the account profile; a new device applies it on load |
| Voice settings, AI settings/keys, memory | server-side already; read on open |

This is **polling, not push**: changes appear within roughly 10 seconds. Real-time push (Supabase Realtime) is a possible later upgrade; polling was chosen because it needs no extra setup and works identically on both clients.
Two devices writing to the *same chat at the same moment* are not merged — messages are appended in server order, and each device shows the server's copy on the next poll.

## Devices
- Each browser/phone registers itself (`POST /api/devices/register`, idempotent, single-flight) on start and every ~5 min as a "last seen" heartbeat. Names are best-effort ("Chrome on Windows", "Google Pixel 8") and renamable.
- **Devices** page/screen: list, rename, remove from list.
- **Sign out other devices** (`POST /api/devices/sign-out-others`): revokes every other session's refresh token through Supabase's admin API, so it needs `SUPABASE_SERVICE_ROLE_KEY` on the server (otherwise the endpoint says so). Other devices' current access tokens can keep working until they expire (≈1 hour by default; lower *JWT expiry* in Supabase Auth settings for faster cut-off). **Removing a device from the list alone does not sign it out.**
- Max 20 device records per user (least recently seen dropped). `devices` rows are protected by RLS (verified by `npm run test:db`).

## Offline & install
- Web shows an "offline" banner and resumes automatically when the network returns. There is **no offline mode** (no cached chats, no queued messages).
- Web has an installable manifest (add to home screen); no service worker, so nothing is cached and updates are immediate.

## Verified / not verified
Verified: server (8 device tests), RLS (7 checks), web unit tests, a three-"device" browser run (registration, rename, live message and chat create/delete propagation, theme on a fresh device, offline banner, sign-out-others call), Android unit tests (sync logic, device endpoints).
Not verified: Android on a real device/emulator (lifecycle-based polling, theme switch), a real Supabase `signOut(…,'others')` call, behaviour with very many chats (list is capped at 200).
