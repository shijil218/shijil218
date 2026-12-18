import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { CONSENT_TEXT, CONSENT_VERSION, sniffAudio } from './consent.js';
import { resolveVoice, type Registry } from './engine.js';
import type { VoiceStore } from './store.js';
import { MIME, sniffSpeech, type SttRegistry } from './stt/types.js';
import { PROVIDER_IDS, ProviderError, type LibraryVoice, type VoiceProvider } from './types.js';

const MAX_FILE = 10 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE, files: 25, fields: 12, fieldSize: 4000 } });

const provider = z.enum(PROVIDER_IDS as [string, ...string[]]);
const lang = z.string().regex(/^(auto|[a-z]{2,3})$/);

const prefsPatch = z.object({
  mode: z.enum(['cloned', 'female', 'male']), cloned_profile_id: z.string().uuid().nullable(),
  female_provider: provider.nullable(), female_voice_id: z.string().max(200).nullable(),
  male_provider: provider.nullable(), male_voice_id: z.string().max(200).nullable(),
  speed: z.number().min(0.25).max(4), pitch: z.number().min(-20).max(20), volume: z.number().min(0).max(1),
  language: lang, auto_play: z.boolean(), hands_free: z.boolean(), push_to_talk: z.boolean(),
}).partial().strict();

const ttsBody = z.object({
  text: z.string().trim().min(1).max(3000),
  mode: z.enum(['cloned', 'female', 'male']).optional(),
  language: lang.optional(),
  purpose: z.enum(['reply', 'read_aloud']).default('reply'),
}).strict();

const previewBody = z.object({
  provider, voice_id: z.string().min(1).max(200), language: lang.optional(),
}).strict();

const PREVIEW_TEXT: Record<string, string> = {
  en: 'Hello! This is how I will sound when we talk.',
  ml: 'നമസ്കാരം! നമ്മൾ സംസാരിക്കുമ്പോൾ എന്റെ ശബ്ദം ഇങ്ങനെയായിരിക്കും.',
  hi: 'नमस्ते! जब हम बात करेंगे तो मेरी आवाज़ ऐसी होगी।',
  ta: 'வணக்கம்! நாம் பேசும்போது என் குரல் இப்படி இருக்கும்.',
};

const cloneFields = z.object({
  name: z.string().trim().min(1).max(80),
  provider,
  language: z.string().regex(/^[a-z]{2,3}$/).default('en'),
  statement_version: z.string(),
  attests_own_voice: z.enum(['true', 'false']).transform((v) => v === 'true'),
  attests_authorization: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  subject_name: z.string().trim().max(120).optional(),
  authorization_note: z.string().trim().max(1000).optional(),
});

function sendError(res: Response, e: unknown) {
  if (e instanceof ProviderError) return res.status(e.status).json({ error: e.message, code: e.code });
  throw e;
}

export function voiceRouter(deps: { store: VoiceStore; registry: Registry; stt?: SttRegistry; fetchTtl?: number }): Router {
  const { store, registry } = deps;
  const stt = deps.stt ?? new Map();
  const r = Router();
  const uid = (req: Request) => req.user!.id;

  // Provider voice lists change rarely; cache briefly so selection/fallback stays fast.
  const cache = new Map<string, { at: number; voices: LibraryVoice[] }>();
  const ttl = deps.fetchTtl ?? 10 * 60_000;
  const library = async (p: VoiceProvider) => {
    const hit = cache.get(p.id);
    if (hit && Date.now() - hit.at < ttl) return hit.voices;
    const voices = await p.listVoices();
    cache.set(p.id, { at: Date.now(), voices });
    return voices;
  };

  r.get('/providers', async (req, res) => {
    const settings = new Map((await store.listProviderSettings(uid(req))).map((s) => [s.provider, s]));
    res.json({
      providers: [...registry.values()].map((p) => ({
        id: p.id, configured: p.configured, enabled: settings.get(p.id)?.enabled ?? true,
        capabilities: { ...p.capabilities, stt: Boolean(stt.get(p.id)?.configured) }, languages: p.languageSupport,
      })),
    });
  });

  r.put('/providers/:id', async (req, res) => {
    const id = provider.parse(req.params.id) as 'elevenlabs' | 'openai' | 'google';
    const body = z.object({ enabled: z.boolean(), is_default: z.boolean().default(false) }).strict().parse(req.body);
    await store.saveProviderSetting(uid(req), { provider: id, ...body });
    res.json({ ok: true });
  });

  r.get('/consent-statement', (_req, res) => res.json({ version: CONSENT_VERSION, text: CONSENT_TEXT }));

  r.get('/library', async (req, res) => {
    const q = z.object({ provider: provider.optional(), gender: z.enum(['female', 'male', 'neutral']).optional(), language: z.string().regex(/^[a-z]{2,3}$/).optional() }).parse(req.query);
    const targets = [...registry.values()].filter((p) => p.configured && (!q.provider || p.id === q.provider));
    if (targets.length === 0) return res.status(503).json({ error: 'No voice provider is configured on the server. See docs/VOICE.md.', code: 'provider_not_configured' });
    const voices: LibraryVoice[] = [];
    const errors: { provider: string; error: string }[] = [];
    await Promise.all(targets.map(async (p) => {
      try { voices.push(...(await library(p)).map((v) => ({ ...v }))); }
      catch (e) { errors.push({ provider: p.id, error: e instanceof ProviderError ? e.message : 'Provider unavailable' }); }
    }));
    const filtered = voices.filter((v) =>
      (!q.gender || v.gender === q.gender) && (!q.language || v.languages.length === 0 || v.languages.includes(q.language)));
    const support = q.language ? Object.fromEntries(targets.map((p) => [p.id, p.languageSupport[q.language!] ?? 'none'])) : undefined;
    res.json({ voices: filtered, errors, language_support: support });
  });

  r.get('/preferences', async (req, res) => res.json({ preferences: await store.getPrefs(uid(req)) }));

  r.put('/preferences', async (req, res) => {
    const patch = prefsPatch.parse(req.body);
    if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'No fields to update' });
    if (patch.cloned_profile_id) {
      const owned = (await store.listProfiles(uid(req))).find((p) => p.id === patch.cloned_profile_id && p.status === 'ready');
      if (!owned) return res.status(404).json({ error: 'Voice profile not found' });
    }
    res.json({ preferences: await store.savePrefs(uid(req), patch as never) });
  });

  r.get('/profiles', async (req, res) => res.json({ profiles: await store.listProfiles(uid(req)) }));

  r.post('/profiles/:id/default', async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    if (!(await store.setDefault(uid(req), id))) return res.status(404).json({ error: 'Voice profile not found' });
    await store.savePrefs(uid(req), { cloned_profile_id: id, mode: 'cloned' });
    res.json({ ok: true });
  });

  r.delete('/profiles/:id', async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const prof = (await store.listProfiles(uid(req))).find((p) => p.id === id);
    if (!prof) return res.status(404).json({ error: 'Voice profile not found' });
    try {
      // The provider-side voice is removed first: a "deleted" voice must not silently live on at the provider.
      const p = registry.get(prof.provider);
      if (prof.voice_type === 'cloned' && p?.deleteVoice) await p.deleteVoice(prof.provider_voice_id);
    } catch (e) { return sendError(res, e); }
    await store.deleteProfile(uid(req), id);
    const prefs = await store.getPrefs(uid(req));
    if (prefs.cloned_profile_id === id) await store.savePrefs(uid(req), { cloned_profile_id: null, mode: prefs.mode === 'cloned' ? 'female' : prefs.mode });
    res.status(204).end();
  });

  // ───────── cloning (consent-gated) ─────────
  r.post('/clones', upload.array('samples', 25), async (req, res) => {
    const f = cloneFields.parse(req.body);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const p = registry.get(f.provider as 'elevenlabs');
    if (!p?.configured) return res.status(503).json({ error: `${f.provider} is not configured on the server.`, code: 'provider_not_configured' });
    if (!p.capabilities.clone || !p.cloneVoice) {
      return res.status(422).json({ error: `${f.provider} does not support voice cloning. Choose a provider that does (e.g. ElevenLabs) or use a standard voice.`, code: 'clone_unsupported' });
    }
    if (f.statement_version !== CONSENT_VERSION) return res.status(400).json({ error: 'Consent statement is outdated. Reload and confirm again.', code: 'consent_version' });
    if (!f.attests_own_voice && !f.attests_authorization) return res.status(403).json({ error: 'Consent is required: confirm this is your own voice or that you have explicit authorization.', code: 'consent_required' });
    if (!f.attests_own_voice && (!f.subject_name || !f.authorization_note)) {
      return res.status(403).json({ error: 'For another person\'s voice, provide their name and how they authorized this.', code: 'authorization_details_required' });
    }
    if (files.length === 0) return res.status(400).json({ error: 'Add at least one WAV or MP3 sample.' });
    for (const file of files) {
      if (!sniffAudio(file.buffer)) return res.status(400).json({ error: `"${file.originalname}" is not a valid WAV or MP3 file.`, code: 'invalid_audio' });
    }

    const consentId = await store.createConsent(uid(req), {
      provider: f.provider as 'elevenlabs', statement_version: CONSENT_VERSION, statement_text: CONSENT_TEXT,
      attests_own_voice: f.attests_own_voice, attests_authorization: f.attests_authorization,
      subject_name: f.subject_name ?? null, authorization_note: f.authorization_note ?? null,
      ip_hash: req.ip ? createHash('sha256').update(req.ip).digest('hex') : null,
      user_agent: (req.get('user-agent') ?? '').slice(0, 300) || null,
    });
    try {
      // Samples are forwarded to the provider and NOT retained by MY AI.
      const out = await p.cloneVoice({
        name: f.name, description: f.attests_own_voice ? 'Own voice (MY AI)' : `Authorized voice of ${f.subject_name}`,
        files: files.map((x, i) => ({ name: x.originalname || `sample-${i}`, mime: x.mimetype, data: x.buffer })),
      });
      const profile = await store.createProfile(uid(req), {
        provider: f.provider as 'elevenlabs', provider_voice_id: out.voiceId, name: f.name, voice_type: 'cloned',
        language: f.language, status: 'ready', consent_status: 'recorded',
      }, consentId);
      res.status(201).json({ profile });
    } catch (e) { sendError(res, e); }
  });

  // ───────── synthesis ─────────
  const ttsLimiter = rateLimit({ windowMs: 60_000, limit: 40, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user?.id ?? req.ip ?? 'anon' });

  async function pipe(res: Response, audio: { body: Uint8Array | ReadableStream<Uint8Array>; contentType: string }, headers: Record<string, string>) {
    res.status(200).set({ 'Content-Type': audio.contentType, 'Cache-Control': 'no-store', ...headers });
    if (audio.body instanceof Uint8Array) return res.end(Buffer.from(audio.body));
    const node = Readable.fromWeb(audio.body as never);
    node.on('error', () => res.destroy());
    res.on('close', () => node.destroy()); // client interrupted playback → stop pulling from provider
    node.pipe(res);
  }


  // Speech-to-text for live conversation. Audio is processed in memory and never stored or logged.
  const sttUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 4, fieldSize: 200 } });
  const sttLimiter = rateLimit({ windowMs: 60_000, limit: 60, keyGenerator: (req) => (req as Request).user?.id ?? 'anon', validate: false });
  r.post('/transcribe', sttLimiter, sttUpload.single('audio'), async (req, res) => {
    const q = z.object({ language: z.enum(['en', 'ml', 'hi', 'ta']).optional(), provider: provider.optional() }).strict().parse(req.body);
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Send the recording as multipart field "audio".', code: 'no_audio' });
    const fmt = sniffSpeech(file.buffer);
    if (!fmt) return res.status(400).json({ error: 'That file is not recognised audio (webm, ogg, wav, mp3, m4a, flac).', code: 'bad_audio' });
    const settings = new Map((await store.listProviderSettings(uid(req))).map((s) => [s.provider, s]));
    const candidates = [...stt.values()].filter((p) => p.configured && settings.get(p.id)?.enabled !== false)
      .filter((p) => !q.provider || p.id === q.provider);
    if (candidates.length === 0) return res.status(503).json({ error: 'No speech-to-text provider is configured on the server (ElevenLabs, OpenAI or Google key).', code: 'stt_not_configured' });
    let lastErr: unknown;
    for (const p of candidates) {
      try {
        const t = await p.transcribe({ audio: file.buffer, mime: MIME[fmt], ext: fmt, language: q.language });
        res.set({ 'X-Stt-Provider': p.id, 'Access-Control-Expose-Headers': 'X-Stt-Provider' });
        return res.json({ text: t.text, language: t.language, provider: p.id, support: q.language ? p.languageSupport[q.language] ?? 'unverified' : null });
      } catch (e) { lastErr = e; if (!(e instanceof ProviderError) || e.status === 400) break; }
    }
    return sendError(res, lastErr);
  });

  r.post('/tts', ttsLimiter, async (req, res) => {
    const b = ttsBody.parse(req.body);
    try {
      const [prefs, profiles] = await Promise.all([store.getPrefs(uid(req)), store.listProfiles(uid(req))]);
      const v = await resolveVoice({ prefs, profiles, text: b.text, registry, library, override: { mode: b.mode, language: b.language } });
      const speed = Math.min(v.provider.capabilities.speed[1], Math.max(v.provider.capabilities.speed[0], prefs.speed));
      const audio = await v.provider.synthesize({ text: b.text, voiceId: v.voiceId, language: v.language, speed, pitch: v.provider.capabilities.pitch ? prefs.pitch : 0 });
      void store.addHistory(uid(req), { voice_profile_id: v.profileId, provider: v.provider.id, provider_voice_id: v.voiceId, language: v.language, characters: b.text.length, purpose: b.purpose });
      await pipe(res, audio, {
        'X-Voice-Provider': v.provider.id, 'X-Voice-Id': v.voiceId, 'X-Voice-Mode': v.mode, 'X-Voice-Language': v.language,
        'X-Voice-Support': v.support, 'X-Voice-Fallback': v.fallback?.reason ?? '',
        'Access-Control-Expose-Headers': 'X-Voice-Provider,X-Voice-Id,X-Voice-Mode,X-Voice-Language,X-Voice-Support,X-Voice-Fallback',
      });
    } catch (e) { sendError(res, e); }
  });

  r.post('/preview', ttsLimiter, async (req, res) => {
    const b = previewBody.parse(req.body);
    const p = registry.get(b.provider as 'elevenlabs');
    if (!p?.configured) return res.status(503).json({ error: `${b.provider} is not configured on the server.`, code: 'provider_not_configured' });
    const l = b.language && b.language !== 'auto' ? b.language : 'en';
    if (!p.languageSupport[l]) return res.status(422).json({ error: `${b.provider} does not support "${l}".`, code: 'language_unsupported' });
    try {
      const prefs = await store.getPrefs(uid(req));
      // A preview voice must be one the provider lists, or one of the user's own cloned voices — never an arbitrary id.
      const own = (await store.listProfiles(uid(req))).some((x) => x.provider === p.id && x.provider_voice_id === b.voice_id);
      if (!own && !(await library(p)).some((v) => v.id === b.voice_id)) return res.status(404).json({ error: 'Voice not found for this provider' });
      const audio = await p.synthesize({ text: PREVIEW_TEXT[l] ?? PREVIEW_TEXT.en!, voiceId: b.voice_id, language: l, speed: Math.min(p.capabilities.speed[1], Math.max(p.capabilities.speed[0], prefs.speed)), pitch: p.capabilities.pitch ? prefs.pitch : 0 });
      void store.addHistory(uid(req), { voice_profile_id: null, provider: p.id, provider_voice_id: b.voice_id, language: l, characters: (PREVIEW_TEXT[l] ?? PREVIEW_TEXT.en!).length, purpose: 'preview' });
      await pipe(res, audio, { 'X-Voice-Provider': p.id, 'X-Voice-Language': l, 'Access-Control-Expose-Headers': 'X-Voice-Provider,X-Voice-Language' });
    } catch (e) { sendError(res, e); }
  });

  return r;
}
