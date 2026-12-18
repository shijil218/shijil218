import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';
import { DEFAULT_PREFS, type ConsentInput, type ProviderId, type VoicePrefs, type VoiceProfile } from './types.js';

export type ProviderSetting = { provider: ProviderId; enabled: boolean; is_default: boolean };

/** Backend-only persistence for voice data (service role). Every method is scoped by an authenticated user id. */
export interface VoiceStore {
  getPrefs(uid: string): Promise<VoicePrefs>;
  savePrefs(uid: string, patch: Partial<VoicePrefs>): Promise<VoicePrefs>;
  listProfiles(uid: string): Promise<VoiceProfile[]>;
  createConsent(uid: string, c: ConsentInput): Promise<string>;
  createProfile(uid: string, p: Omit<VoiceProfile, 'id' | 'created_at' | 'is_default'>, consentId?: string): Promise<VoiceProfile>;
  setDefault(uid: string, id: string): Promise<boolean>;
  deleteProfile(uid: string, id: string): Promise<boolean>;
  addHistory(uid: string, h: { voice_profile_id: string | null; provider: ProviderId; provider_voice_id: string; language: string; characters: number; purpose: 'preview' | 'reply' | 'read_aloud' }): Promise<void>;
  listProviderSettings(uid: string): Promise<ProviderSetting[]>;
  saveProviderSetting(uid: string, s: ProviderSetting): Promise<void>;
}

const PREF_COLS = 'mode,cloned_profile_id,female_provider,female_voice_id,male_provider,male_voice_id,speed,pitch,volume,language,auto_play,hands_free,push_to_talk';
const PROFILE_COLS = 'id,provider,provider_voice_id,name,voice_type,language,status,is_default,consent_status,created_at';
const fail = (e: { message: string } | null, w: string): never => { throw new Error(`${w}: ${e?.message ?? 'unknown'}`); };
const num = (p: any): VoicePrefs => ({ ...p, speed: Number(p.speed), pitch: Number(p.pitch), volume: Number(p.volume) });

export function supabaseVoiceStore(cfg: Config): VoiceStore | null {
  if (!cfg.voice.serviceRoleKey) return null;
  const db = createClient(cfg.supabaseUrl, cfg.voice.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    async getPrefs(uid) {
      const { data, error } = await db.from('voice_preferences').select(PREF_COLS).eq('user_id', uid).maybeSingle();
      if (error) fail(error, 'getPrefs');
      return data ? num(data) : { ...DEFAULT_PREFS };
    },
    async savePrefs(uid, patch) {
      const { data, error } = await db.from('voice_preferences').upsert({ user_id: uid, ...patch }, { onConflict: 'user_id' }).select(PREF_COLS).single();
      if (error) fail(error, 'savePrefs');
      return num(data);
    },
    async listProfiles(uid) {
      const { data, error } = await db.from('voice_profiles').select(PROFILE_COLS).eq('user_id', uid).order('created_at', { ascending: false });
      if (error) fail(error, 'listProfiles');
      return (data ?? []) as VoiceProfile[];
    },
    async createConsent(uid, c) {
      const { data, error } = await db.from('voice_consent_records').insert({ user_id: uid, ...c }).select('id').single();
      if (error) fail(error, 'createConsent');
      return data!.id as string;
    },
    async createProfile(uid, p, consentId) {
      const { data, error } = await db.from('voice_profiles').insert({ user_id: uid, ...p }).select(PROFILE_COLS).single();
      if (error) fail(error, 'createProfile');
      if (consentId) await db.from('voice_consent_records').update({ voice_profile_id: data!.id }).eq('id', consentId).eq('user_id', uid);
      return data as VoiceProfile;
    },
    async setDefault(uid, id) {
      const { data: row } = await db.from('voice_profiles').select('id').eq('id', id).eq('user_id', uid).eq('status', 'ready').maybeSingle();
      if (!row) return false;
      await db.from('voice_profiles').update({ is_default: false }).eq('user_id', uid).eq('is_default', true);
      const { error } = await db.from('voice_profiles').update({ is_default: true }).eq('id', id).eq('user_id', uid);
      if (error) fail(error, 'setDefault');
      return true;
    },
    async deleteProfile(uid, id) {
      const { data, error } = await db.from('voice_profiles').delete().eq('id', id).eq('user_id', uid).select('id');
      if (error) fail(error, 'deleteProfile');
      return (data?.length ?? 0) > 0;
    },
    async addHistory(uid, h) {
      const { error } = await db.from('voice_generation_history').insert({ user_id: uid, ...h });
      if (error) console.error('voice history failed:', error.message);
    },
    async listProviderSettings(uid) {
      const { data, error } = await db.from('voice_provider_settings').select('provider,enabled,is_default').eq('user_id', uid);
      if (error) fail(error, 'listProviderSettings');
      return (data ?? []) as ProviderSetting[];
    },
    async saveProviderSetting(uid, s) {
      const { error } = await db.from('voice_provider_settings').upsert({ user_id: uid, ...s }, { onConflict: 'user_id,provider' });
      if (error) fail(error, 'saveProviderSetting');
    },
  };
}

/** In-memory implementation for tests. */
export class MemoryVoiceStore implements VoiceStore {
  prefs = new Map<string, VoicePrefs>();
  profiles: (VoiceProfile & { user_id: string })[] = [];
  consents: (ConsentInput & { id: string; user_id: string; voice_profile_id?: string })[] = [];
  history: any[] = [];
  settings = new Map<string, ProviderSetting>();
  async getPrefs(uid: string) { return this.prefs.get(uid) ?? { ...DEFAULT_PREFS }; }
  async savePrefs(uid: string, patch: Partial<VoicePrefs>) { const p = { ...(await this.getPrefs(uid)), ...patch }; this.prefs.set(uid, p); return p; }
  async listProfiles(uid: string) { return this.profiles.filter((p) => p.user_id === uid).map(({ user_id: _u, ...p }) => p); }
  async createConsent(uid: string, c: ConsentInput) { const id = randomUUID(); this.consents.push({ ...c, id, user_id: uid }); return id; }
  async createProfile(uid: string, p: Omit<VoiceProfile, 'id' | 'created_at' | 'is_default'>, consentId?: string) {
    const row = { ...p, id: randomUUID(), created_at: new Date().toISOString(), is_default: false, user_id: uid };
    this.profiles.push(row);
    const c = this.consents.find((x) => x.id === consentId); if (c) c.voice_profile_id = row.id;
    const { user_id: _u, ...out } = row; return out;
  }
  async setDefault(uid: string, id: string) {
    const t = this.profiles.find((p) => p.id === id && p.user_id === uid && p.status === 'ready'); if (!t) return false;
    this.profiles.filter((p) => p.user_id === uid).forEach((p) => (p.is_default = false)); t.is_default = true; return true;
  }
  async deleteProfile(uid: string, id: string) {
    const n = this.profiles.length; this.profiles = this.profiles.filter((p) => !(p.id === id && p.user_id === uid)); return this.profiles.length < n;
  }
  async addHistory(uid: string, h: any) { this.history.push({ ...h, user_id: uid }); }
  async listProviderSettings(uid: string) { return [...this.settings.entries()].filter(([k]) => k.startsWith(uid + ':')).map(([, v]) => v); }
  async saveProviderSetting(uid: string, s: ProviderSetting) { this.settings.set(`${uid}:${s.provider}`, s); }
}
