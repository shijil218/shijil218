export const MEMORY_CATEGORIES = ['preference', 'fact', 'person', 'project', 'other'] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];
export type MemorySource = 'user' | 'chat_request' | 'chat_message';
export type Memory = {
  id: string; content: string; category: MemoryCategory; pinned: boolean; source: MemorySource;
  source_conversation_id: string | null; created_at: string; updated_at: string;
};
export type NewMemory = { content: string; category?: MemoryCategory; pinned?: boolean; source: MemorySource; source_conversation_id?: string | null };
export type MemoryPatch = { content?: string; category?: MemoryCategory; pinned?: boolean };
export const MEMORY_LIMIT = 200;
