import type { Config } from '../../config.js';
import { ProviderError } from '../types.js';
import { ensureOk, noKey, type FetchFn } from '../providers/http.js';
import type { SttProvider, SttRegistry } from './types.js';

const LANGS = { en: 'native', hi: 'native', ta: 'unverified', ml: 'unverified' } as const;

export function openAiStt(o: { apiKey?: string; model?: string; fetchFn?: FetchFn }): SttProvider {
  const f = o.fetchFn ?? fetch;
  return {
    id: 'openai', configured: Boolean(o.apiKey), languageSupport: { ...LANGS },
    async transcribe(r) {
      const key = o.apiKey ?? noKey('OpenAI');
      const fd = new FormData();
      fd.append('model', o.model ?? 'gpt-4o-transcribe');
      fd.append('response_format', 'json');
      if (r.language) fd.append('language', r.language);
      fd.append('file', new Blob([new Uint8Array(r.audio)], { type: r.mime }), `speech.${r.ext}`);
      const res = await ensureOk(await f('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd }), 'OpenAI');
      const j = (await res.json()) as { text?: string; language?: string };
      return { text: (j.text ?? '').trim(), language: j.language ?? r.language ?? null };
    },
  };
}

export function elevenLabsStt(o: { apiKey?: string; model?: string; fetchFn?: FetchFn }): SttProvider {
  const f = o.fetchFn ?? fetch;
  return {
    id: 'elevenlabs', configured: Boolean(o.apiKey), languageSupport: { ...LANGS },
    async transcribe(r) {
      const key = o.apiKey ?? noKey('ElevenLabs');
      const fd = new FormData();
      fd.append('model_id', o.model ?? 'scribe_v1');
      if (r.language) fd.append('language_code', r.language);
      fd.append('tag_audio_events', 'false');
      fd.append('file', new Blob([new Uint8Array(r.audio)], { type: r.mime }), `speech.${r.ext}`);
      const res = await ensureOk(await f('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': key }, body: fd }), 'ElevenLabs');
      const j = (await res.json()) as { text?: string; language_code?: string };
      return { text: (j.text ?? '').trim(), language: j.language_code ? j.language_code.split('-')[0]! : r.language ?? null };
    },
  };
}

const G_CODE: Record<string, string> = { en: 'en-IN', ml: 'ml-IN', hi: 'hi-IN', ta: 'ta-IN' };
const G_ENC: Record<string, string> = { webm: 'WEBM_OPUS', ogg: 'OGG_OPUS', wav: 'LINEAR16', mp3: 'MP3', flac: 'FLAC' };

export function googleStt(o: { apiKey?: string; fetchFn?: FetchFn }): SttProvider {
  const f = o.fetchFn ?? fetch;
  return {
    id: 'google', configured: Boolean(o.apiKey), languageSupport: { en: 'native', hi: 'native', ta: 'native', ml: 'native' },
    async transcribe(r) {
      const key = o.apiKey ?? noKey('Google');
      const enc = G_ENC[r.ext];
      if (!enc) throw new ProviderError(400, `Google speech recognition does not accept .${r.ext} audio here.`, 'unsupported_audio');
      const primary = G_CODE[r.language ?? 'en'] ?? 'en-IN';
      const alts = Object.values(G_CODE).filter((c) => c !== primary);
      const config: Record<string, unknown> = { encoding: enc, languageCode: primary, alternativeLanguageCodes: r.language ? [] : alts, enableAutomaticPunctuation: true };
      if (enc === 'LINEAR16') { config.sampleRateHertz = r.audio.readUInt32LE(24); }
      const res = await ensureOk(await f(`https://speech.googleapis.com/v1/speech:recognize?key=${encodeURIComponent(key)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config, audio: { content: r.audio.toString('base64') } }),
      }), 'Google');
      const j = (await res.json()) as { results?: { alternatives?: { transcript?: string }[]; languageCode?: string }[] };
      const text = (j.results ?? []).map((x) => x.alternatives?.[0]?.transcript ?? '').join(' ').trim();
      return { text, language: j.results?.[0]?.languageCode?.split('-')[0] ?? r.language ?? null };
    },
  };
}

export function buildSttRegistry(cfg: Pick<Config, 'voice'>): SttRegistry {
  const v = cfg.voice;
  return new Map([
    ['elevenlabs', elevenLabsStt({ apiKey: v.elevenlabsKey })],
    ['openai', openAiStt({ apiKey: v.openaiKey })],
    ['google', googleStt({ apiKey: v.googleKey })],
  ] as const);
}
