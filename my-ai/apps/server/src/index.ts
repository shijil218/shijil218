import 'dotenv/config';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { supabaseVoiceStore } from './voice/store.js';
import { buildRegistry } from './voice/providers/index.js';
import { buildSttRegistry } from './voice/stt/providers.js';
import { supabaseAiStore } from './ai/store.js';
import { buildAiRegistry } from './ai/providers/index.js';
import { supabaseSessions } from './devices/sessions.js';
import { supabaseAuthenticator, supabaseStoreFactory } from './store/supabase.js';

const config = loadConfig();
const voiceStore = supabaseVoiceStore(config);
if (!voiceStore) console.warn('Voice engine disabled: SUPABASE_SERVICE_ROLE_KEY not set.');
const aiStore = supabaseAiStore(config);
const app = createApp({
  config,
  ai: aiStore ? { store: aiStore, registry: buildAiRegistry(), env: config.ai } : undefined,
  voice: voiceStore ? { store: voiceStore, registry: buildRegistry(config), stt: buildSttRegistry(config) } : undefined,
  sessions: supabaseSessions(config),
  authenticate: supabaseAuthenticator(config),
  storeFor: supabaseStoreFactory(config),
});
const server = app.listen(config.port, () => console.log(`MY AI server listening on :${config.port}${config.production ? ' (production)' : ''}`));

// Graceful shutdown: stop accepting connections, let in-flight requests (including chat streams) finish, then exit.
let closing = false;
const shutdown = (sig: string) => {
  if (closing) return; closing = true;
  console.log(`${sig} received, shutting down…`);
  server.close(() => process.exit(0));
  server.closeIdleConnections?.();
  setTimeout(() => { console.warn('forcing exit after 25s'); process.exit(1); }, 25_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => console.error('unhandledRejection:', e instanceof Error ? e.message : e));
