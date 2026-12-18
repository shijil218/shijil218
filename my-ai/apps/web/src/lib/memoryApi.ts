import { env } from './env';
import { ApiError, request } from './api';
import { supabase } from './supabase';

export const CATEGORIES = ['preference', 'fact', 'person', 'project', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Memory = { id: string; content: string; category: Category; pinned: boolean; source: 'user' | 'chat_request' | 'chat_message'; source_conversation_id: string | null; created_at: string; updated_at: string };

export const memoryApi = {
  list: () => request<{ memories: Memory[]; enabled: boolean; auto_save: boolean; limit: number }>('/memory'),
  create: (b: { content: string; category?: Category; pinned?: boolean; source?: 'user' | 'chat_message'; source_conversation_id?: string }) =>
    request<{ memory: Memory; duplicate?: boolean }>('/memory', { method: 'POST', body: JSON.stringify(b) }),
  update: (id: string, b: Partial<Pick<Memory, 'content' | 'category' | 'pinned'>>) => request<{ memory: Memory }>(`/memory/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  remove: (id: string) => request<void>(`/memory/${id}`, { method: 'DELETE' }),
  removeAll: () => request<{ deleted: number }>('/memory?confirm=all', { method: 'DELETE' }),
  async exportJson(): Promise<Blob> {
    const { data } = await supabase.auth.getSession();
    const res = await fetch(`${env.apiUrl}/api/memory/export`, { headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } }).catch(() => { throw new ApiError(0, 'Cannot reach the server.'); });
    if (!res.ok) throw new ApiError(res.status, 'Export failed');
    return res.blob();
  },
};
