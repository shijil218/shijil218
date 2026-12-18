import { createClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';
import type { Sessions } from './routes.js';

/** Service-role only. Revokes every session except the one that owns `accessToken`. */
export function supabaseSessions(cfg: Config): Sessions | undefined {
  if (!cfg.voice.serviceRoleKey) return undefined;
  const admin = createClient(cfg.supabaseUrl, cfg.voice.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    async signOutOthers(token) {
      const { error } = await admin.auth.admin.signOut(token, 'others');
      if (error) throw new Error(`signOutOthers: ${error.message}`);
    },
  };
}
