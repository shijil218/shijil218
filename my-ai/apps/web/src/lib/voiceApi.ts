import { env } from './env';
import { ApiError, request } from './api';
import { supabase } from './supabase';

export type Mode = 'cloned' | 'female' | 'male';
export type ProviderId = 'elevenlabs' | 'openai' | 'google';
export type Support = 'native' | 'unverified';
export type Prefs = {
  mode: Mode; cloned_profile_id: string | null; female_provider: ProviderId | null; female_voice_id: string | null;
  male_provider: ProviderId | null; male_voice_id: string | null; speed: number; pitch: number; volume: number;
  language: string; auto_play: boolean; hands_free: boolean; push_to_talk: boolean;
};
export type ProviderInfo = { id: ProviderId; configured: boolean; enabled: boolean; capabilities: { stt?: boolean; clone: boolean; pitch: boolean; streaming: boolean; speed: [number, number] }; languages: Record<string, Support> };
export type LibraryVoice = { provider: ProviderId; id: string; name: string; gender: 'female' | 'male' | 'neutral'; languages: string[]; preview_url?: string; category?: string };
export type Profile = { id: string; provider: ProviderId; provider_voice_id: string; name: string; voice_type: Mode; language: string; status: string; is_default: boolean; consent_status: string; created_at: string };
export type SpeakMeta = { provider: string; voiceId: string; mode: string; language: string; support: string; fallback: string };

export const LANGS: [string, string][] = [['en', 'English'], ['ml', 'Malayalam (മലയാളം)'], ['hi', 'Hindi (हिन्दी)'], ['ta', 'Tamil (தமிழ்)']];

async function audioRequest(path: string, body: unknown, signal?: AbortSignal): Promise<{ blob: Blob; meta: SpeakMeta }> {
  const { data } = await supabase.auth.getSession();
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}/api/voice${path}`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
      body: JSON.stringify(body),
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'Cannot reach the server.');
  }
  if (!res.ok) throw new ApiError(res.status, ((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Voice request failed (${res.status})`);
  const h = res.headers;
  return {
    blob: await res.blob(),
    meta: { provider: h.get('x-voice-provider') ?? '', voiceId: h.get('x-voice-id') ?? '', mode: h.get('x-voice-mode') ?? '', language: h.get('x-voice-language') ?? '', support: h.get('x-voice-support') ?? '', fallback: h.get('x-voice-fallback') ?? '' },
  };
}

export const voiceApi = {
  providers: () => request<{ providers: ProviderInfo[] }>('/voice/providers'),
  library: (q: { provider?: string; gender?: string; language?: string }) =>
    request<{ voices: LibraryVoice[]; errors: { provider: string; error: string }[]; language_support?: Record<string, string> }>(`/voice/library?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`),
  prefs: () => request<{ preferences: Prefs }>('/voice/preferences'),
  savePrefs: (patch: Partial<Prefs>) => request<{ preferences: Prefs }>('/voice/preferences', { method: 'PUT', body: JSON.stringify(patch) }),
  profiles: () => request<{ profiles: Profile[] }>('/voice/profiles'),
  setDefault: (id: string) => request<{ ok: true }>(`/voice/profiles/${id}/default`, { method: 'POST' }),
  remove: (id: string) => request<void>(`/voice/profiles/${id}`, { method: 'DELETE' }),
  consent: () => request<{ version: string; text: string }>('/voice/consent-statement'),
  speak: (text: string, o: { mode?: Mode; language?: string; purpose?: 'reply' | 'read_aloud' } = {}, signal?: AbortSignal) =>
    audioRequest('/tts', { text, purpose: 'read_aloud', ...o }, signal),
  async transcribe(audio: Blob, language?: string, signal?: AbortSignal): Promise<{ text: string; language: string | null; provider: string; support: string | null }> {
    const { data } = await supabase.auth.getSession();
    const fd = new FormData();
    if (language && language !== 'auto') fd.append('language', language);
    fd.append('audio', audio, 'speech.webm');
    let res: Response;
    try { res = await fetch(`${env.apiUrl}/api/voice/transcribe`, { method: 'POST', signal, headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body: fd }); }
    catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new ApiError(0, 'Cannot reach the server.'); }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, (j as { error?: string }).error ?? `Transcription failed (${res.status})`);
    return j as { text: string; language: string | null; provider: string; support: string | null };
  },
  preview: (provider: string, voice_id: string, language?: string) => audioRequest('/preview', { provider, voice_id, language }),
  async clone(form: FormData): Promise<{ profile: Profile }> {
    const { data } = await supabase.auth.getSession();
    const res = await fetch(`${env.apiUrl}/api/voice/clones`, { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body: form }).catch(() => { throw new ApiError(0, 'Cannot reach the server.'); });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, (j as { error?: string }).error ?? `Cloning failed (${res.status})`);
    return j as { profile: Profile };
  },
};
