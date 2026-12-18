import { randomUUID } from 'node:crypto';
import type { UserStore } from './types.js';
import type { Conversation, Message, Profile, ProfilePatch } from '../types.js';

/** In-memory store used by tests only. Enforces per-user isolation like RLS does. */
export class MemoryDb {
  profiles = new Map<string, Profile>();
  conversations = new Map<string, Conversation & { user_id: string }>();
  messages: (Message & { user_id: string })[] = [];
  audits: { user_id: string; action: string; metadata: Record<string, unknown> }[] = [];
  forUser(userId: string): UserStore {
    return new MemoryUserStore(this, userId);
  }
}

class MemoryUserStore implements UserStore {
  constructor(private db: MemoryDb, private uid: string) {}
  async getProfile() {
    if (!this.db.profiles.has(this.uid))
      this.db.profiles.set(this.uid, {
        id: this.uid, display_name: null, theme: 'system', chat_language: 'en',
        voice_input_language: 'auto', speak_language: 'en', memory_enabled: true, private_mode: false,
      });
    return this.db.profiles.get(this.uid)!;
  }
  async updateProfile(patch: ProfilePatch) {
    const p = { ...(await this.getProfile()), ...patch };
    this.db.profiles.set(this.uid, p);
    return p;
  }
  private mine() {
    return [...this.db.conversations.values()].filter((c) => c.user_id === this.uid);
  }
  private strip(c: Conversation & { user_id: string }): Conversation {
    const { user_id: _u, ...rest } = c;
    return rest;
  }
  async listConversations(query?: string) {
    return this.mine()
      .filter((c) => !query || c.title.toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((c) => this.strip(c));
  }
  async createConversation(input: { title?: string; is_private?: boolean }) {
    const now = new Date().toISOString();
    const c = { id: randomUUID(), user_id: this.uid, title: input.title ?? 'New chat', is_private: input.is_private ?? false, created_at: now, updated_at: now };
    this.db.conversations.set(c.id, c);
    return this.strip(c);
  }
  async getConversation(id: string) {
    const c = this.db.conversations.get(id);
    return c && c.user_id === this.uid ? this.strip(c) : null;
  }
  async renameConversation(id: string, title: string) {
    const c = this.db.conversations.get(id);
    if (!c || c.user_id !== this.uid) return null;
    c.title = title;
    c.updated_at = new Date().toISOString();
    return this.strip(c);
  }
  async deleteConversation(id: string) {
    const c = this.db.conversations.get(id);
    if (!c || c.user_id !== this.uid) return false;
    this.db.conversations.delete(id);
    this.db.messages = this.db.messages.filter((m) => m.conversation_id !== id);
    return true;
  }
  async listMessages(conversationId: string) {
    return this.db.messages
      .filter((m) => m.conversation_id === conversationId && m.user_id === this.uid)
      .map(({ user_id: _u, ...m }) => m);
  }
  async addMessage(input: { conversation_id: string; role: Message['role']; content: string }) {
    const conv = await this.getConversation(input.conversation_id);
    if (!conv) throw new Error('addMessage: conversation not found');
    const m = { id: randomUUID(), user_id: this.uid, created_at: new Date().toISOString(), ...input };
    this.db.messages.push(m);
    const c = this.db.conversations.get(input.conversation_id)!;
    c.updated_at = m.created_at;
    const { user_id: _u, ...rest } = m;
    return rest;
  }
  async audit(action: string, metadata: Record<string, unknown> = {}) {
    this.db.audits.push({ user_id: this.uid, action, metadata });
  }
}
