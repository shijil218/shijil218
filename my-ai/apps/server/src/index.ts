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
app.listen(config.port, () => console.log(`MY AI server listening on :${config.port}`));
