import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { MemoryDb } from '../src/store/memory.js';
import { MemoryVoiceStore } from '../src/voice/store.js';
import { detectLanguage } from '../src/voice/detect.js';
import { resolveVoice, type Registry } from '../src/voice/engine.js';
import { elevenLabs } from '../src/voice/providers/elevenlabs.js';
import { googleTts } from '../src/voice/providers/google.js';
import { openAi } from '../src/voice/providers/openai.js';
import { sniffAudio } from '../src/voice/consent.js';
import { DEFAULT_PREFS, type LibraryVoice, type VoiceProvider } from '../src/voice/types.js';

const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVE'), Buffer.alloc(64)]);
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)]);

describe('detectLanguage', () => {
  it('detects scripts', () => {
    expect(detectLanguage('നമസ്കാരം സുഹൃത്തേ')).toBe('ml');
    expect(detectLanguage('आप कैसे हैं')).toBe('hi');
    expect(detectLanguage('வணக்கம் நண்பா')).toBe('ta');
    expect(detectLanguage('How are you today?')).toBe('en');
  });
  it('detects Manglish but not plain English', () => {
    expect(detectLanguage('njan ivide undu, ninakku sukham aano')).toBe('ml-Latn');
    expect(detectLanguage('I will go to the market later')).toBe('en');
  });
  it('handles mixed text by dominant script', () => {
    expect(detectLanguage('Hello നമസ്കാരം സുഹൃത്തേ എങ്ങനെയുണ്ട്')).toBe('ml');
  });
});

describe('sniffAudio', () => {
  it('validates real WAV/MP3 only', () => {
    expect(sniffAudio(WAV)).toBe('wav');
    expect(sniffAudio(MP3)).toBe('mp3');
    expect(sniffAudio(Buffer.from('MZ\x90\x00 this is an exe disguised as .wav'))).toBeNull();
  });
});

// ── fake providers ──
function fake(id: any, o: Partial<VoiceProvider> & { voices?: LibraryVoice[] } = {}): VoiceProvider & { synth: ReturnType<typeof vi.fn> } {
  const synth = vi.fn(async () => ({ body: new Uint8Array([1, 2, 3]), contentType: 'audio/mpeg' }));
  return {
    id, configured: true, capabilities: { clone: false, pitch: false, streaming: false, speed: [0.7, 1.2] },
    languageSupport: { en: 'native' },
    listVoices: async () => o.voices ?? [],
    synthesize: synth, synth, ...o,
  } as never;
}
const v = (provider: any, id: string, gender: any, languages: string[] = []): LibraryVoice => ({ provider, id, name: id, gender, languages });

describe('resolveVoice', () => {
  const lib = (p: VoiceProvider) => p.listVoices();
  it('uses the saved voice when the provider supports the language', async () => {
    const eleven = fake('elevenlabs', { languageSupport: { en: 'native' } });
    const r = await resolveVoice({ prefs: { ...DEFAULT_PREFS, mode: 'female', female_provider: 'elevenlabs', female_voice_id: 'rachel' }, profiles: [], text: 'hello', registry: new Map([['elevenlabs', eleven]]) as Registry, library: lib });
    expect(r).toMatchObject({ voiceId: 'rachel', language: 'en', fallback: null });
  });
  it('falls back to a provider that supports Malayalam and reports why', async () => {
    const eleven = fake('elevenlabs', { languageSupport: { en: 'native' } });
    const google = fake('google', { languageSupport: { en: 'native', ml: 'native' }, voices: [v('google', 'ml-IN-Wavenet-A', 'female', ['ml']), v('google', 'ml-IN-Wavenet-B', 'male', ['ml'])] });
    const r = await resolveVoice({ prefs: { ...DEFAULT_PREFS, mode: 'male', male_provider: 'elevenlabs', male_voice_id: 'adam' }, profiles: [], text: 'നമസ്കാരം', registry: new Map([['elevenlabs', eleven], ['google', google]]) as Registry, library: lib });
    expect(r.provider.id).toBe('google');
    expect(r.voiceId).toBe('ml-IN-Wavenet-B');
    expect(r.fallback?.reason).toMatch(/does not support "ml"/);
  });
  it('reads Manglish with an English voice', async () => {
    const eleven = fake('elevenlabs', { languageSupport: { en: 'native' } });
    const r = await resolveVoice({ prefs: { ...DEFAULT_PREFS, female_provider: 'elevenlabs', female_voice_id: 'x' }, profiles: [], text: 'njan ivide undu ninakku sukham aano', registry: new Map([['elevenlabs', eleven]]) as Registry, library: lib });
    expect(r.language).toBe('en');
  });
  it('errors clearly with no cloned voice selected, and when nothing can speak the language', async () => {
    const eleven = fake('elevenlabs');
    const reg = new Map([['elevenlabs', eleven]]) as Registry;
    await expect(resolveVoice({ prefs: { ...DEFAULT_PREFS, mode: 'cloned' }, profiles: [], text: 'hi', registry: reg, library: lib })).rejects.toMatchObject({ code: 'no_cloned_voice' });
    await expect(resolveVoice({ prefs: { ...DEFAULT_PREFS }, profiles: [], text: 'நன்றி', registry: reg, library: lib })).rejects.toMatchObject({ code: 'no_voice_available' });
  });
  it('never invents a voice: picks only from the live provider list', async () => {
    const google = fake('google', { voices: [v('google', 'en-US-Neural2-C', 'female', ['en'])] });
    const r = await resolveVoice({ prefs: { ...DEFAULT_PREFS }, profiles: [], text: 'hello', registry: new Map([['google', google]]) as Registry, library: lib });
    expect(r.voiceId).toBe('en-US-Neural2-C');
  });
});

// ── adapters with mocked HTTP ──
describe('provider adapters', () => {
  it('ElevenLabs lists voices, clones via multipart, and only succeeds on a provider voice_id', async () => {
    const calls: any[] = [];
    const f = vi.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith('/v1/voices')) return new Response(JSON.stringify({ voices: [{ voice_id: 'a1', name: 'Rachel', labels: { gender: 'female' }, verified_languages: [{ language: 'en' }, { language: 'hi' }] }] }));
      if (String(url).endsWith('/v1/voices/add')) return new Response(calls.length > 2 ? '{}' : JSON.stringify({ voice_id: 'cloned1' }));
      return new Response('', { status: 200 });
    });
    const p = elevenLabs({ apiKey: 'k', fetchFn: f as never });
    const voices = await p.listVoices();
    expect(voices[0]).toMatchObject({ id: 'a1', gender: 'female', languages: ['en', 'hi'] });
    expect(calls[0].init.headers['xi-api-key']).toBe('k');
    const out = await p.cloneVoice!({ name: 'Me', files: [{ name: 's.wav', mime: 'audio/wav', data: WAV }] });
    expect(out.voiceId).toBe('cloned1');
    expect(calls[1].init.body).toBeInstanceOf(FormData);
    await expect(p.cloneVoice!({ name: 'Me', files: [{ name: 's.wav', mime: 'audio/wav', data: WAV }] })).rejects.toThrow(/did not confirm/);
  });
  it('ElevenLabs clamps speed and maps 401/429 to safe errors without leaking the key', async () => {
    let body: any;
    const ok = elevenLabs({ apiKey: 'secret-key', fetchFn: (async (_u: any, i: any) => { body = JSON.parse(i.body); return new Response(new Uint8Array([1])); }) as never });
    await ok.synthesize({ text: 'x', voiceId: 'v', language: 'en', speed: 3, pitch: 0 });
    expect(body.voice_settings.speed).toBe(1.2);
    const bad = elevenLabs({ apiKey: 'secret-key', fetchFn: (async () => new Response('nope secret-key', { status: 401 })) as never });
    const err = await bad.synthesize({ text: 'x', voiceId: 'v', language: 'en', speed: 1, pitch: 0 }).catch((e) => e);
    expect(err.message).toMatch(/rejected the server's credentials/);
    expect(err.message).not.toContain('secret-key');
    const quota = elevenLabs({ apiKey: 'k', fetchFn: (async () => new Response('', { status: 429 })) as never });
    expect(await quota.synthesize({ text: 'x', voiceId: 'v', language: 'en', speed: 1, pitch: 0 }).catch((e) => e)).toMatchObject({ status: 429, code: 'provider_quota' });
  });
  it('Google lists genders/languages and decodes synthesized audio, sending pitch & rate', async () => {
    let sent: any;
    const f = vi.fn(async (url: any, init: any) => {
      if (String(url).endsWith('/voices')) return new Response(JSON.stringify({ voices: [{ name: 'ml-IN-Wavenet-A', languageCodes: ['ml-IN'], ssmlGender: 'FEMALE' }] }));
      sent = JSON.parse(init.body); return new Response(JSON.stringify({ audioContent: Buffer.from('mp3bytes').toString('base64') }));
    });
    const p = googleTts({ apiKey: 'k', fetchFn: f as never });
    expect((await p.listVoices())[0]).toMatchObject({ gender: 'female', languages: ['ml'] });
    const a = await p.synthesize({ text: 'നമസ്കാരം', voiceId: 'ml-IN-Wavenet-A', language: 'ml', speed: 1.1, pitch: 2 });
    expect(Buffer.from(a.body as Uint8Array).toString()).toBe('mp3bytes');
    expect(sent.voice.languageCode).toBe('ml-IN');
    expect(sent.audioConfig).toMatchObject({ speakingRate: 1.1, pitch: 2 });
  });
  it('OpenAI exposes documented voices as gender-neutral and rejects unknown ids', async () => {
    const p = openAi({ apiKey: 'k', fetchFn: (async () => new Response(new Uint8Array([1]))) as never });
    const vs = await p.listVoices();
    expect(vs.every((x) => x.gender === 'neutral')).toBe(true);
    await expect(p.synthesize({ text: 'x', voiceId: 'made-up', language: 'en', speed: 1, pitch: 0 })).rejects.toThrow(/Unknown OpenAI voice/);
  });
  it('unconfigured providers report it', async () => {
    const p = elevenLabs({});
    expect(p.configured).toBe(false);
    await expect(p.listVoices()).rejects.toMatchObject({ code: 'provider_not_configured' });
  });
});

// ── routes ──
describe('voice routes', () => {
  const tokens: Record<string, string> = { 'tok-a': 'user-a', 'tok-b': 'user-b' };
  const A = { Authorization: 'Bearer tok-a' }, B = { Authorization: 'Bearer tok-b' };
  let vstore: MemoryVoiceStore, eleven: ReturnType<typeof fake>, deleted: string[], cloned: number;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    vstore = new MemoryVoiceStore(); deleted = []; cloned = 0;
    eleven = fake('elevenlabs', {
      capabilities: { clone: true, pitch: false, streaming: true, speed: [0.7, 1.2] },
      languageSupport: { en: 'native', hi: 'native' },
      voices: [v('elevenlabs', 'rachel', 'female', ['en']), v('elevenlabs', 'adam', 'male', ['en'])],
      cloneVoice: async () => ({ voiceId: `clone-${++cloned}` }),
      deleteVoice: async (id: string) => { deleted.push(id); },
    });
    const db = new MemoryDb();
    app = createApp({
      config: { corsOrigins: [] },
      authenticate: async (t) => (tokens[t] ? { id: tokens[t]!, email: null } : null),
      storeFor: (_t, uid) => db.forUser(uid),
      voice: { store: vstore, registry: new Map([['elevenlabs', eleven]]) as Registry },
    });
  });

  const cloneReq = (h = A) => request(app).post('/api/voice/clones').set(h).field('name', 'My voice').field('provider', 'elevenlabs').field('statement_version', 'v1-2026-12');

  it('requires auth', async () => { await request(app).get('/api/voice/library').expect(401); });

  it('lists a dynamic library with gender filter', async () => {
    const r = await request(app).get('/api/voice/library?gender=female&language=en').set(A).expect(200);
    expect(r.body.voices.map((x: any) => x.id)).toEqual(['rachel']);
  });

  it('refuses cloning without consent, with outdated consent, without files, and with fake audio', async () => {
    await cloneReq().field('attests_own_voice', 'false').attach('samples', WAV, 'a.wav').expect(403).expect((r) => expect(r.body.code).toBe('consent_required'));
    await request(app).post('/api/voice/clones').set(A).field('name', 'x').field('provider', 'elevenlabs').field('statement_version', 'old').field('attests_own_voice', 'true').attach('samples', WAV, 'a.wav').expect(400);
    await cloneReq().field('attests_own_voice', 'true').expect(400);
    await cloneReq().field('attests_own_voice', 'true').attach('samples', Buffer.from('MZ not audio at all, sorry'), 'evil.wav').expect(400).expect((r) => expect(r.body.code).toBe('invalid_audio'));
    expect(cloned).toBe(0);
    expect(vstore.profiles).toHaveLength(0);
  });

  it('requires name + written authorization for someone else’s voice', async () => {
    await cloneReq().field('attests_own_voice', 'false').field('attests_authorization', 'true').attach('samples', MP3, 'a.mp3').expect(403)
      .expect((r) => expect(r.body.code).toBe('authorization_details_required'));
    const ok = await cloneReq().field('attests_own_voice', 'false').field('attests_authorization', 'true').field('subject_name', 'Asha K').field('authorization_note', 'Signed release 12 Dec').attach('samples', MP3, 'a.mp3').expect(201);
    expect(ok.body.profile.status).toBe('ready');
    expect(vstore.consents[0]).toMatchObject({ subject_name: 'Asha K', attests_authorization: true });
  });

  it('clones with consent: records consent, creates a ready profile only after provider success', async () => {
    const r = await cloneReq().field('attests_own_voice', 'true').attach('samples', WAV, 'a.wav').attach('samples', MP3, 'b.mp3').expect(201);
    expect(r.body.profile).toMatchObject({ provider_voice_id: 'clone-1', voice_type: 'cloned', status: 'ready', consent_status: 'recorded' });
    expect(vstore.consents[0]).toMatchObject({ attests_own_voice: true, voice_profile_id: r.body.profile.id });
    expect(vstore.consents[0]!.statement_text).toMatch(/own voice/);
  });

  it('creates NO profile when the provider fails, but keeps the consent record', async () => {
    eleven.cloneVoice = async () => { const { ProviderError } = await import('../src/voice/types.js'); throw new ProviderError(502, 'ElevenLabs did not confirm voice creation.'); };
    await cloneReq().field('attests_own_voice', 'true').attach('samples', WAV, 'a.wav').expect(502);
    expect(vstore.profiles).toHaveLength(0);
    expect(vstore.consents).toHaveLength(1);
  });

  it('rejects cloning on providers without clone support', async () => {
    const oa = fake('openai');
    const db = new MemoryDb();
    const a2 = createApp({ config: { corsOrigins: [] }, authenticate: async () => ({ id: 'u', email: null }), storeFor: (_t, u) => db.forUser(u), voice: { store: vstore, registry: new Map([['openai', oa]]) as Registry } });
    await request(a2).post('/api/voice/clones').set(A).field('name', 'x').field('provider', 'openai').field('statement_version', 'v1-2026-12').field('attests_own_voice', 'true').attach('samples', WAV, 'a.wav')
      .expect(422).expect((r) => expect(r.body.code).toBe('clone_unsupported'));
  });

  it('switches voice modes instantly and TTS follows the preference', async () => {
    const clone = await cloneReq().field('attests_own_voice', 'true').attach('samples', WAV, 'a.wav').expect(201);
    await request(app).put('/api/voice/preferences').set(A).send({ female_provider: 'elevenlabs', female_voice_id: 'rachel', male_provider: 'elevenlabs', male_voice_id: 'adam' }).expect(200);
    const speak = async (mode: string) => (await request(app).put('/api/voice/preferences').set(A).send({ mode }).expect(200), await request(app).post('/api/voice/tts').set(A).send({ text: 'hello there' }).expect(200));
    expect((await speak('female')).headers['x-voice-id']).toBe('rachel');
    expect((await speak('male')).headers['x-voice-id']).toBe('adam');
    await request(app).post(`/api/voice/profiles/${clone.body.profile.id}/default`).set(A).expect(200);
    const c = await speak('cloned');
    expect(c.headers['x-voice-id']).toBe('clone-1');
    expect(c.headers['content-type']).toMatch(/audio\/mpeg/);
    expect(vstore.history.map((h) => h.characters)).toEqual([11, 11, 11]);
    expect(JSON.stringify(vstore.history)).not.toContain('hello there'); // text is never stored
  });

  it('delete removes the provider voice first and resets the preference', async () => {
    const clone = await cloneReq().field('attests_own_voice', 'true').attach('samples', WAV, 'a.wav').expect(201);
    await request(app).post(`/api/voice/profiles/${clone.body.profile.id}/default`).set(A).expect(200);
    await request(app).delete(`/api/voice/profiles/${clone.body.profile.id}`).set(A).expect(204);
    expect(deleted).toEqual(['clone-1']);
    expect((await request(app).get('/api/voice/preferences').set(A)).body.preferences).toMatchObject({ cloned_profile_id: null, mode: 'female' });
  });

  it('keeps the profile if provider deletion fails', async () => {
    const clone = await cloneReq().field('attests_own_voice', 'true').attach('samples', WAV, 'a.wav').expect(201);
    eleven.deleteVoice = async () => { const { ProviderError } = await import('../src/voice/types.js'); throw new ProviderError(502, 'down'); };
    await request(app).delete(`/api/voice/profiles/${clone.body.profile.id}`).set(A).expect(502);
    expect(vstore.profiles).toHaveLength(1);
  });

  it('isolates users: cannot see, select, speak with or delete another user\'s cloned voice', async () => {
    const clone = await cloneReq().field('attests_own_voice', 'true').attach('samples', WAV, 'a.wav').expect(201);
    const id = clone.body.profile.id;
    expect((await request(app).get('/api/voice/profiles').set(B)).body.profiles).toHaveLength(0);
    await request(app).put('/api/voice/preferences').set(B).send({ cloned_profile_id: id }).expect(404);
    await request(app).post(`/api/voice/profiles/${id}/default`).set(B).expect(404);
    await request(app).delete(`/api/voice/profiles/${id}`).set(B).expect(404);
    expect(deleted).toEqual([]);
    await request(app).post('/api/voice/preview').set(B).send({ provider: 'elevenlabs', voice_id: 'clone-1' }).expect(404);
  });

  it('previews only provider-listed voices and validates input', async () => {
    const ok = await request(app).post('/api/voice/preview').set(A).send({ provider: 'elevenlabs', voice_id: 'rachel' }).expect(200);
    expect(ok.headers['content-type']).toMatch(/audio/);
    await request(app).post('/api/voice/preview').set(A).send({ provider: 'elevenlabs', voice_id: 'rachel', language: 'ml' }).expect(422);
    await request(app).post('/api/voice/preview').set(A).send({ provider: 'elevenlabs', voice_id: 'made-up' }).expect(404);
    await request(app).post('/api/voice/tts').set(A).send({ text: '' }).expect(400);
    await request(app).put('/api/voice/preferences').set(A).send({ speed: 9 }).expect(400);
  });

  it('503s cleanly when the voice engine is disabled', async () => {
    const db = new MemoryDb();
    const off = createApp({ config: { corsOrigins: [] }, authenticate: async () => ({ id: 'u', email: null }), storeFor: (_t, u) => db.forUser(u) });
    await request(off).get('/api/voice/library').set(A).expect(503).expect((r) => expect(r.body.code).toBe('voice_disabled'));
  });
});
