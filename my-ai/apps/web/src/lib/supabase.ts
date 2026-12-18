import { createClient } from '@supabase/supabase-js';
import { env } from './env';

// Placeholder values keep module import safe when unconfigured; <SetupNeeded/> blocks the app in that case.
export const supabase = createClient(env.supabaseUrl || 'http://localhost', env.supabaseAnonKey || 'unset', {
  auth: { persistSession: true, autoRefreshToken: true },
});
