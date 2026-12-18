import { env } from './env';
import { supabase } from './supabase';
import type { Conversation, Message, Profile } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}/api${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is the backend running?');
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string }).error ?? `Request failed (${res.status})`);
  return body as T;
}

export const api = {
  me: () => request<{ profile: Profile }>('/me'),
  updateMe: (patch: Partial<Profile>) => request<{ profile: Profile }>('/me', { method: 'PATCH', body: JSON.stringify(patch) }),
  listConversations: (q?: string) =>
    request<{ conversations: Conversation[] }>(`/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createConversation: (is_private = false) =>
    request<{ conversation: Conversation }>('/conversations', { method: 'POST', body: JSON.stringify({ is_private }) }),
  getConversation: (id: string) => request<{ conversation: Conversation; messages: Message[] }>(`/conversations/${id}`),
  rename: (id: string, title: string) =>
    request<{ conversation: Conversation }>(`/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) }),
  remove: (id: string) => request<void>(`/conversations/${id}`, { method: 'DELETE' }),
  send: (id: string, content: string) =>
    request<{ message: Message; conversation: Conversation }>(`/conversations/${id}/messages`, { method: 'POST', body: JSON.stringify({ content }) }),
};
