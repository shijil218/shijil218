import type { Conversation, Message, Profile, ProfilePatch } from '../types.js';

/** Data access for one authenticated user. Implementations must never cross user boundaries. */
export interface UserStore {
  getProfile(): Promise<Profile | null>;
  updateProfile(patch: ProfilePatch): Promise<Profile>;
  listConversations(query?: string): Promise<Conversation[]>;
  createConversation(input: { title?: string; is_private?: boolean }): Promise<Conversation>;
  getConversation(id: string): Promise<Conversation | null>;
  renameConversation(id: string, title: string): Promise<Conversation | null>;
  deleteConversation(id: string): Promise<boolean>;
  listMessages(conversationId: string): Promise<Message[]>;
  addMessage(input: { conversation_id: string; role: Message['role']; content: string }): Promise<Message>;
  audit(action: string, metadata?: Record<string, unknown>): Promise<void>;
}

export type Authenticator = (token: string) => Promise<{ id: string; email: string | null } | null>;
export type StoreFactory = (token: string, userId: string) => UserStore;
