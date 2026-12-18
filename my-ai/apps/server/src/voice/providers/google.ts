import type { AudioResult, LibraryVoice, SynthRequest, VoiceProvider } from '../types.js';
import { ProviderError } from '../types.js';
import { ensureOk, noKey, type FetchFn } from './http.js';

export function googleTts(opts: { apiKey?: string; fetchFn?: FetchFn }): VoiceProvider {
  const f = opts.fetchFn ?? fetch;
  const h = () => ({ 'X-Goog-Api-Key': opts.apiKey ?? noKey('Google Cloud TTS'), 'Content-Type': 'application/json' });
  return {
    id: 'google',
    configured: Boolean(opts.apiKey),
    capabilities: { clone: false, pitch: true, streaming: false, speed: [0.25, 4] },
    languageSupport: { en: 'native', hi: 'native', ta: 'native', ml: 'native' },

    async listVoices(): Promise<LibraryVoice[]> {
      const res = await ensureOk(await f('https://texttospeech.googleapis.com/v1/voices', { headers: h() }), 'Google Cloud TTS');
      const json = (await res.json()) as { voices?: { name: string; languageCodes: string[]; ssmlGender: string }[] };
      return (json.voices ?? []).map((v) => ({
        provider: 'google' as const, id: v.name, name: v.name,
        gender: v.ssmlGender === 'FEMALE' ? 'female' as const : v.ssmlGender === 'MALE' ? 'male' as const : 'neutral' as const,
        languages: [...new Set(v.languageCodes.map((c) => c.split('-')[0]!))],
        category: v.name.includes('Chirp') ? 'chirp' : v.name.includes('Neural2') ? 'neural2' : v.name.includes('Wavenet') ? 'wavenet' : 'standard',
      }));
    },

    async synthesize(r: SynthRequest): Promise<AudioResult> {
      // Google voice names are "<lang>-<REGION>-<family>-<id>", e.g. ml-IN-Wavenet-A.
      const languageCode = r.voiceId.split('-').slice(0, 2).join('-');
      const res = await ensureOk(await f('https://texttospeech.googleapis.com/v1/text:synthesize', {
        method: 'POST', headers: h(),
        body: JSON.stringify({
          input: { text: r.text }, voice: { languageCode, name: r.voiceId },
          audioConfig: { audioEncoding: 'MP3', speakingRate: Math.min(4, Math.max(0.25, r.speed)), pitch: Math.min(20, Math.max(-20, r.pitch)) },
        }),
      }), 'Google Cloud TTS');
      const json = (await res.json()) as { audioContent?: string };
      if (!json.audioContent) throw new ProviderError(502, 'Google Cloud TTS returned no audio');
      return { body: Buffer.from(json.audioContent, 'base64'), contentType: 'audio/mpeg' };
    },
  };
}
