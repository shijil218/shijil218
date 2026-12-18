import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';
import type { Authenticator, NewMessage, StoreFactory, UserStore } from './types.js';
import type { Conversation, Message, Profile, ProfilePatch } from '../types.js';
import type { Device } from '../devices/routes.js';
import type { Memory, MemoryPatch, NewMemory } from '../memory/types.js';

const CONV_COLS = 'id,title,is_private,created_at,updated_at';
const MSG_COLS = 'id,conversation_id,role,content,created_at,provider,model';
const DEV_COLS = 'id,name,platform,last_seen_at,created_at';
const MEM_COLS = 'id,content,category,pinned,source,source_conversation_id,created_at,updated_at';
const PROFILE_COLS =
  'id,display_name,theme,chat_language,voice_input_language,speak_language,memory_enabled,memory_auto_save,private_mode';

function fail(error: { message: string } | null, what: string): never {
  throw new Error(`${what}: ${error?.message ?? 'unknown error'}`);
}

/** Escape characters that have meaning in PostgREST ilike filters. */
export function escapeLike(q: string): string {
  return q.replace(/[\\%_,()]/g, (c) => `\\${c}`);
}

export function supabaseAuthenticator(cfg: Config): Authenticator {
  const anon = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return async (token) => {
    const { data, error } = await anon.auth.getUser(token);
    if (error || !data.user) return null;
    return { id: data.user.id, email: data.user.email ?? null };
  };
}

/** Builds a per-request store that forwards the user's JWT so Postgres RLS is enforced. */
export function supabaseStoreFactory(cfg: Config): StoreFactory {
  return (token, userId) => {
    const db: SupabaseClient = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    return new SupabaseUserStore(db, userId);
  };
}

class SupabaseUserStore implements UserStore {
  constructor(private db: SupabaseClient, private userId: string) {}

  async getProfile() {
    const { data, error } = await this.db.from('profiles').select(PROFILE_COLS).eq('id', this.userId).maybeSingle();
    if (error) fail(error, 'getProfile');
    return (data as Profile | null) ?? null;
  }
  async updateProfile(patch: ProfilePatch) {
    const { data, error } = await this.db.from('profiles').update(patch).eq('id', this.userId).select(PROFILE_COLS).single();
    if (error) fail(error, 'updateProfile');
    return data as Profile;
  }
  async listConversations(query?: string) {
    let q = this.db.from('conversations').select(CONV_COLS).order('updated_at', { ascending: false }).limit(200);
    if (query) q = q.ilike('title', `%${escapeLike(query)}%`);
    const { data, error } = await q;
    if (error) fail(error, 'listConversations');
    return (data ?? []) as Conversation[];
  }
  async createConversation(input: { title?: string; is_private?: boolean }) {
    const { data, error } = await this.db
      .from('conversations')
      .insert({ user_id: this.userId, ...(input.title ? { title: input.title } : {}), is_private: input.is_private ?? false })
      .select(CONV_COLS)
      .single();
    if (error) fail(error, 'createConversation');
    return data as Conversation;
  }
  async getConversation(id: string) {
    const { data, error } = await this.db.from('conversations').select(CONV_COLS).eq('id', id).maybeSingle();
    if (error) fail(error, 'getConversation');
    return (data as Conversation | null) ?? null;
  }
  async renameConversation(id: string, title: string) {
    const { data, error } = await this.db.from('conversations').update({ title }).eq('id', id).select(CONV_COLS).maybeSingle();
    if (error) fail(error, 'renameConversation');
    return (data as Conversation | null) ?? null;
  }
  async deleteConversation(id: string) {
    const { data, error } = await this.db.from('conversations').delete().eq('id', id).select('id');
    if (error) fail(error, 'deleteConversation');
    return (data?.length ?? 0) > 0;
  }
  async listMessages(conversationId: string) {
    const { data, error } = await this.db
      .from('messages').select(MSG_COLS).eq('conversation_id', conversationId).order('created_at', { ascending: true });
    if (error) fail(error, 'listMessages');
    return (data ?? []) as Message[];
  }
  async addMessage(input: NewMessage) {
    const { data, error } = await this.db
      .from('messages').insert({ ...input, user_id: this.userId }).select(MSG_COLS).single();
    if (error) fail(error, 'addMessage');
    return data as Message;
  }
  async listDevices() {
    const { data, error } = await this.db.from('devices').select(DEV_COLS).order('last_seen_at', { ascending: false }).limit(100);
    if (error) fail(error, 'listDevices');
    return (data ?? []) as Device[];
  }
  async createDevice(i: { name: string; platform: Device['platform'] }) {
    const { data, error } = await this.db.from('devices').insert({ user_id: this.userId, name: i.name, platform: i.platform }).select(DEV_COLS).single();
    if (error) fail(error, 'createDevice');
    return data as Device;
  }
  async touchDevice(id: string, name: string) {
    const { data, error } = await this.db.from('devices').update({ last_seen_at: new Date().toISOString(), name }).eq('id', id).select(DEV_COLS).maybeSingle();
    if (error) fail(error, 'touchDevice');
    return (data as Device | null) ?? null;
  }
  async renameDevice(id: string, name: string) {
    const { data, error } = await this.db.from('devices').update({ name }).eq('id', id).select(DEV_COLS).maybeSingle();
    if (error) fail(error, 'renameDevice');
    return (data as Device | null) ?? null;
  }
  async deleteDevice(id: string) {
    const { data, error } = await this.db.from('devices').delete().eq('id', id).select('id');
    if (error) fail(error, 'deleteDevice');
    return (data?.length ?? 0) > 0;
  }
  async listMemories() {
    const { data, error } = await this.db.from('memories').select(MEM_COLS).order('pinned', { ascending: false }).order('updated_at', { ascending: false }).limit(200);
    if (error) fail(error, 'listMemories');
    return (data ?? []) as Memory[];
  }
  async createMemory(i: NewMemory) {
    const { data, error } = await this.db.from('memories').insert({ user_id: this.userId, content: i.content, category: i.category ?? 'other', pinned: i.pinned ?? false, source: i.source, source_conversation_id: i.source_conversation_id ?? null }).select(MEM_COLS).single();
    if (error) fail(error, 'createMemory');
    return data as Memory;
  }
  async updateMemory(id: string, patch: MemoryPatch) {
    const { data, error } = await this.db.from('memories').update(patch).eq('id', id).select(MEM_COLS).maybeSingle();
    if (error) fail(error, 'updateMemory');
    return (data as Memory | null) ?? null;
  }
  async deleteMemory(id: string) {
    const { data, error } = await this.db.from('memories').delete().eq('id', id).select('id');
    if (error) fail(error, 'deleteMemory');
    return (data?.length ?? 0) > 0;
  }
  async deleteAllMemories() {
    const { data, error } = await this.db.from('memories').delete().eq('user_id', this.userId).select('id');
    if (error) fail(error, 'deleteAllMemories');
    return data?.length ?? 0;
  }
  async audit(action: string, metadata: Record<string, unknown> = {}) {
    const { error } = await this.db.from('audit_logs').insert({ user_id: this.userId, action, metadata });
    if (error) console.error('audit log failed:', error.message); // never block the request on audit failure
  }
}
