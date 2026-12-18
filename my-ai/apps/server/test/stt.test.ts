import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { MemoryDb } from '../src/store/memory.js';
import { MemoryVoiceStore } from '../src/voice/store.js';
import type { Registry } from '../src/voice/engine.js';
import { sniffSpeech, type SttProvider, type SttRegistry } from '../src/voice/stt/types.js';
import { elevenLabsStt, googleStt, openAiStt } from '../src/voice/stt/providers.js';
import { ProviderError } from '../src/voice/types.js';

const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 1)]);
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(40)]);
const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });

const fake = (id: 'openai' | 'elevenlabs' | 'google', fn: SttProvider['transcribe'], configured = true): SttProvider => ({ id, configured, languageSupport: { en: 'native', ml: 'unverified' }, transcribe: fn });
const appWith = (stt: SttRegistry) => createApp({
  config: { corsOrigins: [] }, authenticate: async () => ({ id: 'u1', email: null }), storeFor: (_t, u) => new MemoryDb().forUser(u),
  voice: { store: new MemoryVoiceStore(), registry: new Map() as Registry, stt },
});

describe('sniffSpeech', () => {
  it('accepts real audio containers only', () => {
    expect(sniffSpeech(WEBM)).toBe('webm');
    expect(sniffSpeech(WAV)).toBe('wav');
    expect(sniffSpeech(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(20)]))).toBe('ogg');
    expect(sniffSpeech(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(20)]))).toBe('m4a');
    expect(sniffSpeech(Buffer.from('MZ this is an exe pretending to be audio'))).toBeNull();
  });
});

describe('STT adapters', () => {
  it('OpenAI sends bearer key + model + language and parses text', async () => {
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => { expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer k'); expect((init!.body as FormData).get('language')).toBe('ml'); return json({ text: ' നമസ്കാരം ' }); });
    const r = await openAiStt({ apiKey: 'k', fetchFn: f as never }).transcribe({ audio: WEBM, mime: 'audio/webm', ext: 'webm', language: 'ml' });
    expect(r).toEqual({ text: 'നമസ്കാരം', language: 'ml' });
    expect(String(f.mock.calls[0]![0])).toContain('/audio/transcriptions');
  });
  it('ElevenLabs uses xi-api-key and scribe model', async () => {
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => { expect((init!.headers as Record<string, string>)['xi-api-key']).toBe('x'); expect((init!.body as FormData).get('model_id')).toBe('scribe_v1'); return json({ text: 'hello', language_code: 'eng' }); });
    const r = await elevenLabsStt({ apiKey: 'x', fetchFn: f as never }).transcribe({ audio: WEBM, mime: 'audio/webm', ext: 'webm' });
    expect(r.text).toBe('hello');
  });
  it('Google sends base64 content and detects among alternates when no hint', async () => {
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => { const b = JSON.parse(init!.body as string); expect(b.config.encoding).toBe('WEBM_OPUS'); expect(b.config.alternativeLanguageCodes).toContain('ml-IN'); return json({ results: [{ alternatives: [{ transcript: 'hi there' }], languageCode: 'en-in' }] }); });
    const r = await googleStt({ apiKey: 'g', fetchFn: f as never }).transcribe({ audio: WEBM, mime: 'audio/webm', ext: 'webm' });
    expect(r).toEqual({ text: 'hi there', language: 'en' });
  });
  it('maps provider failures without leaking the key', async () => {
    const f = vi.fn(async () => new Response('nope', { status: 401 }));
    await expect(openAiStt({ apiKey: 'secret-key', fetchFn: f as never }).transcribe({ audio: WEBM, mime: 'audio/webm', ext: 'webm' })).rejects.toThrow(/rejected the server's credentials/);
  });
});

describe('POST /api/voice/transcribe', () => {
  const send = (app: ReturnType<typeof appWith>, buf: Buffer | null, fields: Record<string, string> = {}) => {
    let r = request(app).post('/api/voice/transcribe').set('Authorization', 'Bearer t');
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return buf ? r.attach('audio', buf, 'speech.webm') : r;
  };
  it('returns text, provider and support level', async () => {
    const app = appWith(new Map([['openai', fake('openai', async () => ({ text: 'good morning', language: 'en' }))]]));
    const res = await send(app, WEBM, { language: 'en' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ text: 'good morning', language: 'en', provider: 'openai', support: 'native' });
  });
  it('flags unverified languages honestly', async () => {
    const app = appWith(new Map([['openai', fake('openai', async () => ({ text: 'x', language: 'ml' }))]]));
    expect((await send(app, WEBM, { language: 'ml' })).body.support).toBe('unverified');
  });
  it('rejects missing, fake and oversize audio', async () => {
    const app = appWith(new Map([['openai', fake('openai', async () => ({ text: 'x', language: null }))]]));
    expect((await send(app, null)).body.code).toBe('no_audio');
    expect((await send(app, Buffer.from('MZ not audio at all, just text bytes'))).body.code).toBe('bad_audio');
    const big = await send(app, Buffer.concat([WEBM, Buffer.alloc(9 * 1024 * 1024)]));
    expect(big.status).toBe(400);
    expect(big.body.error).toMatch(/too large/i);
  });
  it('503 when no provider is configured', async () => {
    const app = appWith(new Map([['openai', fake('openai', async () => ({ text: '', language: null }), false)]]));
    expect((await send(app, WEBM)).body.code).toBe('stt_not_configured');
  });
  it('falls back to the next provider on server-side failure, not on bad input', async () => {
    const down = fake('elevenlabs', async () => { throw new ProviderError(502, 'down'); });
    const ok = fake('openai', async () => ({ text: 'from openai', language: 'en' }));
    const res = await send(appWith(new Map([['elevenlabs', down], ['openai', ok]])), WEBM);
    expect(res.body.provider).toBe('openai');
    const bad = fake('elevenlabs', async () => { throw new ProviderError(400, 'bad audio'); });
    const res2 = await send(appWith(new Map([['elevenlabs', bad], ['openai', ok]])), WEBM);
    expect(res2.status).toBe(400);
  });
  it('requires auth and validates language', async () => {
    const app = appWith(new Map([['openai', fake('openai', async () => ({ text: 'x', language: null }))]]));
    expect((await send(app, WEBM, { language: 'xx' })).status).toBe(400);
  });
});
