import type { Conversation, Message, Profile, ProfilePatch } from '../types.js';
import type { Device } from '../devices/routes.js';
import type { Memory, MemoryPatch, NewMemory } from '../memory/types.js';

export type NewMessage = { conversation_id: string; role: Message['role']; content: string; provider?: string; model?: string; tokens_in?: number; tokens_out?: number };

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
  addMessage(input: NewMessage): Promise<Message>;
  listDevices(): Promise<Device[]>;
  createDevice(input: { name: string; platform: Device['platform'] }): Promise<Device>;
  touchDevice(id: string, name: string): Promise<Device | null>;
  renameDevice(id: string, name: string): Promise<Device | null>;
  deleteDevice(id: string): Promise<boolean>;
  listMemories(): Promise<Memory[]>;
  createMemory(input: NewMemory): Promise<Memory>;
  updateMemory(id: string, patch: MemoryPatch): Promise<Memory | null>;
  deleteMemory(id: string): Promise<boolean>;
  deleteAllMemories(): Promise<number>;
  audit(action: string, metadata?: Record<string, unknown>): Promise<void>;
}

export type Authenticator = (token: string) => Promise<{ id: string; email: string | null } | null>;
export type StoreFactory = (token: string, userId: string) => UserStore;
