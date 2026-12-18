import type { AudioResult, CloneFile, LibraryVoice, SynthRequest, VoiceProvider } from '../types.js';
import { ProviderError } from '../types.js';
import { ensureOk, noKey, type FetchFn } from './http.js';

const BASE = 'https://api.elevenlabs.io';

export function elevenLabs(opts: { apiKey?: string; modelId?: string; fetchFn?: FetchFn }): VoiceProvider {
  const f = opts.fetchFn ?? fetch;
  const key = () => opts.apiKey ?? noKey('ElevenLabs');
  const model = opts.modelId ?? 'eleven_multilingual_v2';
  const headers = () => ({ 'xi-api-key': key() });

  return {
    id: 'elevenlabs',
    configured: Boolean(opts.apiKey),
    capabilities: { clone: true, pitch: false, streaming: true, speed: [0.7, 1.2] },
    // Malayalam is NOT claimed as native: verify against your chosen model before relying on it.
    languageSupport: { en: 'native', hi: 'native', ta: 'native', ml: 'unverified' },

    async listVoices(): Promise<LibraryVoice[]> {
      const res = await ensureOk(await f(`${BASE}/v1/voices`, { headers: headers() }), 'ElevenLabs');
      const json = (await res.json()) as { voices?: any[] };
      return (json.voices ?? []).map((v): LibraryVoice => {
        const g = String(v.labels?.gender ?? '').toLowerCase();
        const langs = new Set<string>();
        for (const l of v.verified_languages ?? []) if (l?.language) langs.add(String(l.language).split('-')[0]!);
        if (v.labels?.language) langs.add(String(v.labels.language).split('-')[0]!);
        return {
          provider: 'elevenlabs', id: v.voice_id, name: v.name,
          gender: g === 'female' ? 'female' : g === 'male' ? 'male' : 'neutral',
          languages: [...langs], preview_url: v.preview_url, category: v.category,
        };
      });
    },

    async synthesize(r: SynthRequest): Promise<AudioResult> {
      const speed = Math.min(1.2, Math.max(0.7, r.speed));
      const res = await ensureOk(await f(`${BASE}/v1/text-to-speech/${encodeURIComponent(r.voiceId)}/stream?output_format=mp3_44100_128`, {
        method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text: r.text, model_id: model, voice_settings: { speed } }),
      }), 'ElevenLabs');
      if (!res.body) throw new ProviderError(502, 'ElevenLabs returned no audio');
      return { body: res.body, contentType: 'audio/mpeg' };
    },

    async cloneVoice({ name, description, files }: { name: string; description?: string; files: CloneFile[] }) {
      const form = new FormData();
      form.set('name', name);
      if (description) form.set('description', description);
      form.set('remove_background_noise', 'true');
      for (const file of files) form.append('files', new Blob([new Uint8Array(file.data)], { type: file.mime }), file.name);
      const res = await ensureOk(await f(`${BASE}/v1/voices/add`, { method: 'POST', headers: headers(), body: form }), 'ElevenLabs');
      const json = (await res.json()) as { voice_id?: string };
      // Only a provider-issued voice_id counts as a successful clone.
      if (!json.voice_id) throw new ProviderError(502, 'ElevenLabs did not confirm voice creation.');
      return { voiceId: json.voice_id };
    },

    async deleteVoice(voiceId: string) {
      const res = await f(`${BASE}/v1/voices/${encodeURIComponent(voiceId)}`, { method: 'DELETE', headers: headers() });
      if (res.status === 404) return; // already gone at the provider
      await ensureOk(res, 'ElevenLabs');
    },
  };
}
