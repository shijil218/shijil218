import { env } from './env';
import { ApiError, request } from './api';
import { supabase } from './supabase';
import { SseParser } from './sse';
import type { Message, Conversation } from './types';

export type AiProviderId = 'openai' | 'anthropic' | 'gemini' | 'custom';
export type AiProviderInfo = { id: AiProviderId; label: string; configured: boolean; source: 'user' | 'env' | null; key_hint: string | null; base_url: string | null; default_model: string | null };
export type AiSettings = { provider: AiProviderId | null; model: string | null; temperature: number; max_tokens: number; system_prompt: string | null; fallback: { provider: AiProviderId; model: string }[] };
export type Usage = { days: number; errors: number; total_requests: number; total_tokens_in: number; total_tokens_out: number; models: { provider: string; model: string; requests: number; tokens_in: number; tokens_out: number }[]; daily: { date: string; tokens: number; requests: number }[]; note: string };

export const aiApi = {
  providers: () => request<{ providers: AiProviderInfo[]; key_storage: boolean }>('/ai/providers'),
  models: (provider: AiProviderId) => request<{ models: string[] }>(`/ai/models?provider=${provider}`),
  settings: () => request<{ settings: AiSettings; default_system_prompt: string }>('/ai/settings'),
  saveSettings: (p: Partial<AiSettings>) => request<{ settings: AiSettings }>('/ai/settings', { method: 'PUT', body: JSON.stringify(p) }),
  saveKey: (provider: AiProviderId, body: { api_key?: string; base_url?: string }) => request<{ ok: true; key_hint: string | null }>(`/ai/keys/${provider}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteKey: (provider: AiProviderId) => request<void>(`/ai/keys/${provider}`, { method: 'DELETE' }),
  usage: (days = 30) => request<Usage>(`/ai/usage?days=${days}`),
};

export type ChatHandlers = {
  onStart?: (d: { user_message: Message; conversation: Conversation }) => void;
  onModel?: (d: { provider: string; model: string }) => void;
  onDelta?: (text: string) => void;
  onFallback?: (d: { from: string; to: string; reason: string }) => void;
  onDone?: (d: { message: Message; provider: string; model: string }) => void;
  onError?: (d: { error: string; partial: boolean }) => void;
  onMemory?: (d: { used: number; saved?: { id: string; content: string }; blocked?: string }) => void;
};

/** Streams an AI reply. Resolves when the stream ends; abort the signal to stop generation. */
export async function streamChat(conversationId: string, body: { content: string; provider?: string; model?: string; memory?: boolean }, h: ChatHandlers, signal: AbortSignal): Promise<void> {
  const { data } = await supabase.auth.getSession();
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}/api/conversations/${conversationId}/chat`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body: JSON.stringify(body),
    });
  } catch (e) { if ((e as Error).name === 'AbortError') return; throw new ApiError(0, 'Cannot reach the server. Is the backend running?'); }
  if (!res.ok || !res.body) {
    const j = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    const err = new ApiError(res.status, j.error ?? `Request failed (${res.status})`) as ApiError & { code?: string };
    err.code = j.code; throw err;
  }
  const reader = res.body.getReader(); const dec = new TextDecoder(); const p = new SseParser();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const ev of p.push(dec.decode(value, { stream: true }))) {
        if (ev.event === 'start') h.onStart?.(ev.data);
        else if (ev.event === 'model') h.onModel?.(ev.data);
        else if (ev.event === 'delta') h.onDelta?.(ev.data.text);
        else if (ev.event === 'fallback') h.onFallback?.(ev.data);
        else if (ev.event === 'done') h.onDone?.(ev.data);
        else if (ev.event === 'error') h.onError?.(ev.data);
        else if (ev.event === 'memory') h.onMemory?.(ev.data);
      }
    }
  } catch (e) { if ((e as Error).name !== 'AbortError') throw e; }
}
