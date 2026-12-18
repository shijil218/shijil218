import type { AudioResult, LibraryVoice, SynthRequest, VoiceProvider } from '../types.js';
import { ProviderError } from '../types.js';
import { ensureOk, noKey, type FetchFn } from './http.js';

/** Built-in voice names are defined by OpenAI's TTS API docs (there is no list endpoint). Gender is not stated by OpenAI. */
const OPENAI_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'];

export function openAi(opts: { apiKey?: string; model?: string; fetchFn?: FetchFn }): VoiceProvider {
  const f = opts.fetchFn ?? fetch;
  return {
    id: 'openai',
    configured: Boolean(opts.apiKey),
    capabilities: { clone: false, pitch: false, streaming: true, speed: [0.25, 4] },
    languageSupport: { en: 'native', hi: 'unverified', ta: 'unverified', ml: 'unverified' },

    async listVoices(): Promise<LibraryVoice[]> {
      return OPENAI_VOICES.map((v) => ({ provider: 'openai' as const, id: v, name: v[0]!.toUpperCase() + v.slice(1), gender: 'neutral' as const, languages: [], category: 'built-in' }));
    },

    async synthesize(r: SynthRequest): Promise<AudioResult> {
      const key = opts.apiKey ?? noKey('OpenAI');
      if (!OPENAI_VOICES.includes(r.voiceId)) throw new ProviderError(400, `Unknown OpenAI voice "${r.voiceId}"`);
      const res = await ensureOk(await f('https://api.openai.com/v1/audio/speech', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: opts.model ?? 'gpt-4o-mini-tts', voice: r.voiceId, input: r.text, speed: Math.min(4, Math.max(0.25, r.speed)), response_format: 'mp3' }),
      }), 'OpenAI');
      if (!res.body) throw new ProviderError(502, 'OpenAI returned no audio');
      return { body: res.body, contentType: 'audio/mpeg' };
    },
  };
}
