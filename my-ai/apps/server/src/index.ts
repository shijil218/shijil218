import 'dotenv/config';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { supabaseAuthenticator, supabaseStoreFactory } from './store/supabase.js';

const config = loadConfig();
const app = createApp({
  config,
  authenticate: supabaseAuthenticator(config),
  storeFor: supabaseStoreFactory(config),
});
app.listen(config.port, () => console.log(`MY AI server listening on :${config.port}`));
