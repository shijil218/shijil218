import { createClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';
import { DEFAULT_AI_SETTINGS, type AiProviderId, type AiSettings, type UsageRow } from './types.js';

export type KeyRow = { provider: AiProviderId; encrypted_key: string | null; key_hint: string | null; base_url: string | null };
export type UsageRecord = UsageRow & { created_at: string };

/** Backend-only persistence (service role) for AI settings, encrypted keys and usage. */
export interface AiStore {
  getSettings(uid: string): Promise<AiSettings>;
  saveSettings(uid: string, patch: Partial<AiSettings>): Promise<AiSettings>;
  listKeys(uid: string): Promise<KeyRow[]>;
  saveKey(uid: string, k: KeyRow): Promise<void>;
  deleteKey(uid: string, provider: AiProviderId): Promise<void>;
  logUsage(uid: string, u: UsageRow): Promise<void>;
  usageSince(uid: string, sinceIso: string): Promise<UsageRecord[]>;
}

const fail = (e: { message: string } | null, w: string): never => { throw new Error(`${w}: ${e?.message ?? 'unknown'}`); };
const S = 'provider,model,temperature,max_tokens,system_prompt,fallback';
const norm = (d: any): AiSettings => ({ ...d, temperature: Number(d.temperature) });

export function supabaseAiStore(cfg: Config): AiStore | null {
  if (!cfg.voice.serviceRoleKey) return null;
  const db = createClient(cfg.supabaseUrl, cfg.voice.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    async getSettings(uid) {
      const { data, error } = await db.from('ai_settings').select(S).eq('user_id', uid).maybeSingle();
      if (error) fail(error, 'getSettings');
      return data ? norm(data) : { ...DEFAULT_AI_SETTINGS };
    },
    async saveSettings(uid, patch) {
      const { data, error } = await db.from('ai_settings').upsert({ user_id: uid, ...patch }, { onConflict: 'user_id' }).select(S).single();
      if (error) fail(error, 'saveSettings');
      return norm(data);
    },
    async listKeys(uid) {
      const { data, error } = await db.from('ai_provider_configs').select('provider,encrypted_key,key_hint,base_url').eq('user_id', uid);
      if (error) fail(error, 'listKeys');
      return (data ?? []) as KeyRow[];
    },
    async saveKey(uid, k) {
      const { error } = await db.from('ai_provider_configs').upsert({ user_id: uid, ...k }, { onConflict: 'user_id,provider' });
      if (error) fail(error, 'saveKey');
    },
    async deleteKey(uid, provider) {
      const { error } = await db.from('ai_provider_configs').delete().eq('user_id', uid).eq('provider', provider);
      if (error) fail(error, 'deleteKey');
    },
    async logUsage(uid, u) {
      const { error } = await db.from('usage_logs').insert({ user_id: uid, ...u });
      if (error) console.error('usage log failed:', error.message);
    },
    async usageSince(uid, since) {
      const { data, error } = await db.from('usage_logs').select('conversation_id,provider,model,tokens_in,tokens_out,estimated,latency_ms,status,error,created_at')
        .eq('user_id', uid).gte('created_at', since).order('created_at', { ascending: false }).limit(5000);
      if (error) fail(error, 'usageSince');
      return (data ?? []) as UsageRecord[];
    },
  };
}

export class MemoryAiStore implements AiStore {
  settings = new Map<string, AiSettings>();
  keys: (KeyRow & { user_id: string })[] = [];
  usage: (UsageRecord & { user_id: string })[] = [];
  async getSettings(uid: string) { return this.settings.get(uid) ?? { ...DEFAULT_AI_SETTINGS }; }
  async saveSettings(uid: string, patch: Partial<AiSettings>) { const s = { ...(await this.getSettings(uid)), ...patch }; this.settings.set(uid, s); return s; }
  async listKeys(uid: string) { return this.keys.filter((k) => k.user_id === uid).map(({ user_id: _u, ...k }) => k); }
  async saveKey(uid: string, k: KeyRow) { this.keys = this.keys.filter((x) => !(x.user_id === uid && x.provider === k.provider)); this.keys.push({ ...k, user_id: uid }); }
  async deleteKey(uid: string, p: AiProviderId) { this.keys = this.keys.filter((x) => !(x.user_id === uid && x.provider === p)); }
  async logUsage(uid: string, u: UsageRow) { this.usage.push({ ...u, user_id: uid, created_at: new Date().toISOString() }); }
  async usageSince(uid: string, since: string) { return this.usage.filter((u) => u.user_id === uid && u.created_at >= since); }
}
