import { formatMemories, norm, parseRememberRequest, sensitiveReason } from '../memory/logic.js';
import { MEMORY_LIMIT, type Memory } from '../memory/types.js';
import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { assertSafeBaseUrl, encryptSecret, keyHint } from './crypto.js';
import { DEFAULT_SYSTEM_PROMPT, buildContext, estimateTokens, planProviders, resolveCreds, type AiEnv, type AiRegistry, type Plan } from './service.js';
import type { AiStore } from './store.js';
import { AI_PROVIDER_IDS, AiError, type AiProviderId, type UsageRow } from './types.js';

const provider = z.enum(AI_PROVIDER_IDS as [string, ...string[]]);
const settingsPatch = z.object({
  provider: provider.nullable(), model: z.string().trim().min(1).max(200).nullable(),
  temperature: z.number().min(0).max(2), max_tokens: z.number().int().min(16).max(32000),
  system_prompt: z.string().max(4000).nullable(),
  fallback: z.array(z.object({ provider, model: z.string().trim().min(1).max(200) }).strict()).max(4),
}).partial().strict();
const chatBody = z.object({ content: z.string().trim().min(1).max(32000), provider: provider.optional(), model: z.string().trim().min(1).max(200).optional(), memory: z.boolean().optional() }).strict();
const keyBody = z.object({ api_key: z.string().trim().min(8).max(500).optional(), base_url: z.string().trim().max(300).optional() }).strict();

const safeMsg = (e: unknown) => (e instanceof AiError ? e.message : e instanceof Error && e.name === 'AbortError' ? 'aborted' : 'The AI provider failed unexpectedly.');

export function aiRouter(deps: { store: AiStore; registry: AiRegistry; env: AiEnv; contextBudget?: number }): Router {
  const { store, registry, env } = deps;
  const r = Router();
  const uid = (req: Request) => req.user!.id;
  const chatLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user?.id ?? req.ip ?? 'anon' });

  // ───────── providers / keys / models ─────────
  r.get('/ai/providers', async (req, res) => {
    const rows = await store.listKeys(uid(req));
    const out = await Promise.all(AI_PROVIDER_IDS.map(async (id) => {
      const row = rows.find((k) => k.provider === id);
      const rc = await resolveCreds(uid(req), id, env, store).catch(() => null);
      return { id, label: registry[id].label, configured: Boolean(rc), source: rc?.source ?? null, key_hint: row?.key_hint ?? null, base_url: id === 'custom' ? row?.base_url ?? env.customBaseUrl ?? null : null, default_model: env.defaultModels[id] ?? null };
    }));
    res.json({ providers: out, key_storage: Boolean(env.encryptionSecret) });
  });

  r.put('/ai/keys/:provider', async (req, res) => {
    const id = provider.parse(req.params.provider) as AiProviderId;
    const b = keyBody.parse(req.body);
    if (!env.encryptionSecret) return res.status(503).json({ error: 'Per-user key storage is disabled: set AI_KEY_ENCRYPTION_SECRET on the server.', code: 'key_storage_disabled' });
    if (id === 'custom') {
      if (!b.base_url) return res.status(400).json({ error: 'Custom provider needs a base URL.' });
      await assertSafeBaseUrl(b.base_url, env.allowPrivateCustomUrls);
    } else if (!b.api_key) return res.status(400).json({ error: 'api_key is required.' });
    const existing = (await store.listKeys(uid(req))).find((k) => k.provider === id);
    await store.saveKey(uid(req), {
      provider: id,
      encrypted_key: b.api_key ? encryptSecret(b.api_key, env.encryptionSecret) : existing?.encrypted_key ?? null,
      key_hint: b.api_key ? keyHint(b.api_key) : existing?.key_hint ?? null,
      base_url: id === 'custom' ? b.base_url!.replace(/\/$/, '') : null,
    });
    res.json({ ok: true, key_hint: b.api_key ? keyHint(b.api_key) : existing?.key_hint ?? null });
  });

  r.delete('/ai/keys/:provider', async (req, res) => {
    await store.deleteKey(uid(req), provider.parse(req.params.provider) as AiProviderId);
    res.status(204).end();
  });

  const modelCache = new Map<string, { at: number; models: string[] }>();
  r.get('/ai/models', async (req, res) => {
    const id = provider.parse(req.query.provider) as AiProviderId;
    const rc = await resolveCreds(uid(req), id, env, store);
    if (!rc) return res.status(503).json({ error: `${registry[id].label} is not configured. Add a key in AI Settings.`, code: 'ai_not_configured' });
    const ck = `${uid(req)}:${id}`;
    const hit = modelCache.get(ck);
    if (hit && Date.now() - hit.at < 5 * 60_000) return res.json({ models: hit.models });
    try {
      const models = await registry[id].listModels(rc.creds);
      modelCache.set(ck, { at: Date.now(), models });
      res.json({ models });
    } catch (e) { const st = e instanceof AiError ? e.status : 502; res.status(st).json({ error: safeMsg(e) }); }
  });

  // ───────── settings ─────────
  r.get('/ai/settings', async (req, res) => res.json({ settings: await store.getSettings(uid(req)), default_system_prompt: DEFAULT_SYSTEM_PROMPT }));
  r.put('/ai/settings', async (req, res) => {
    const patch = settingsPatch.parse(req.body);
    if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'No fields to update' });
    res.json({ settings: await store.saveSettings(uid(req), patch as never) });
  });

  // ───────── usage ─────────
  r.get('/ai/usage', async (req, res) => {
    const days = z.coerce.number().int().min(1).max(90).default(30).parse(req.query.days);
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const rows = await store.usageSince(uid(req), since);
    const by = new Map<string, { provider: string; model: string; requests: number; tokens_in: number; tokens_out: number }>();
    const daily = new Map<string, { date: string; tokens: number; requests: number }>();
    let errors = 0;
    for (const u of rows) {
      if (u.status === 'error') { errors++; continue; }
      const k = `${u.provider}|${u.model}`;
      const e = by.get(k) ?? { provider: u.provider, model: u.model, requests: 0, tokens_in: 0, tokens_out: 0 };
      e.requests++; e.tokens_in += u.tokens_in; e.tokens_out += u.tokens_out; by.set(k, e);
      const d = u.created_at.slice(0, 10);
      const de = daily.get(d) ?? { date: d, tokens: 0, requests: 0 };
      de.tokens += u.tokens_in + u.tokens_out; de.requests++; daily.set(d, de);
    }
    const models = [...by.values()].sort((a, b) => b.tokens_in + b.tokens_out - (a.tokens_in + a.tokens_out));
    res.json({
      days, errors, total_requests: models.reduce((n, m) => n + m.requests, 0),
      total_tokens_in: models.reduce((n, m) => n + m.tokens_in, 0), total_tokens_out: models.reduce((n, m) => n + m.tokens_out, 0),
      models, daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)),
      note: 'Token counts are what the provider reported; rows marked estimated used ~4 characters per token.',
    });
  });

  // ───────── streaming chat ─────────
  r.post('/conversations/:id/chat', chatLimiter, async (req: Request, res: Response) => {
    const id = z.string().uuid().parse(req.params.id);
    const body = chatBody.parse(req.body);
    const s = req.store!;
    const conv = await s.getConversation(id);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    const settings = await store.getSettings(uid(req));
    let plans: Plan[];
    try { plans = await planProviders({ uid: uid(req), settings, env, store, registry, override: { provider: body.provider as AiProviderId | undefined, model: body.model } }); }
    catch (e) { if (e instanceof AiError) return res.status(e.status).json({ error: e.message, code: e.code }); throw e; }

    const userMessage = await s.addMessage({ conversation_id: id, role: 'user', content: body.content });
    let conversation = conv;
    if (conv.title === 'New chat') conversation = (await s.renameConversation(id, body.content.replace(/\s+/g, ' ').slice(0, 60))) ?? conv;
    const history = buildContext(await s.listMessages(id), deps.contextBudget);
    // ── memory: only the user's own saved notes, only when every switch allows it ──
    const profile = await s.getProfile().catch(() => null);
    const memoryOn = (profile?.memory_enabled ?? true) && !profile?.private_mode && !conv.is_private && body.memory !== false;
    let memEvent: { used: number; saved?: Memory; blocked?: string } | null = null;
    let memoryPrompt = '';
    if (memoryOn) {
      try {
        let mems = await s.listMemories();
        const ask = (profile?.memory_auto_save ?? true) ? parseRememberRequest(body.content) : null;
        let saved: Memory | undefined; let blocked: string | undefined;
        if (ask) {
          const why = sensitiveReason(ask);
          if (why) blocked = `That looks like ${why}, so I did not save it.`;
          else if (mems.some((m) => norm(m.content) === norm(ask))) saved = mems.find((m) => norm(m.content) === norm(ask));
          else if (mems.length >= MEMORY_LIMIT) blocked = `Memory is full (${MEMORY_LIMIT}); delete something to save more.`;
          else { saved = await s.createMemory({ content: ask, source: 'chat_request', source_conversation_id: id }); mems = [saved, ...mems]; await s.audit('memory.create', { source: 'chat_request' }); }
        }
        const f = formatMemories(mems);
        memoryPrompt = f.text;
        memEvent = { used: f.count, ...(saved ? { saved } : {}), ...(blocked ? { blocked } : {}) };
      } catch (e) { console.error('memory unavailable:', (e as Error).message); } // memory must never break chat
    }
    const system = (settings.system_prompt?.trim() || DEFAULT_SYSTEM_PROMPT) + (memoryPrompt ? `\n\n${memoryPrompt}` : '');
    const inChars = history.reduce((n, m) => n + m.content.length, 0) + system.length;

    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const send = (event: string, data: unknown) => { if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
    const ac = new AbortController();
    let finished = false;
    res.on('close', () => { if (!finished) ac.abort(); });
    send('start', { user_message: userMessage, conversation });
    if (memEvent && (memEvent.used > 0 || memEvent.saved || memEvent.blocked)) send('memory', memEvent);

    let text = '';
    let lastErr: string | null = null;
    for (let i = 0; i < plans.length; i++) {
      const plan = plans[i]!;
      const t0 = Date.now();
      let usage: { input: number; output: number } | null = null;
      const log = (status: UsageRow['status'], error?: string) => store.logUsage(uid(req), {
        conversation_id: id, provider: plan.provider.id, model: plan.model,
        tokens_in: usage?.input ?? estimateTokens(inChars), tokens_out: usage?.output ?? estimateTokens(text.length),
        estimated: !usage, latency_ms: Date.now() - t0, status, error: error ?? null,
      });
      send('model', { provider: plan.provider.id, model: plan.model });
      try {
        for await (const c of plan.provider.stream({ model: plan.model, messages: history, system, temperature: settings.temperature, maxTokens: settings.max_tokens }, plan.creds, ac.signal)) {
          if (c.type === 'text') { text += c.text; send('delta', { text: c.text }); } else usage = { input: c.input, output: c.output };
        }
        if (!text) throw new AiError(502, `${plan.provider.label} returned an empty response.`);
        finished = true;
        const saved = await s.addMessage({ conversation_id: id, role: 'assistant', content: text, provider: plan.provider.id, model: plan.model, tokens_in: usage?.input ?? estimateTokens(inChars), tokens_out: usage?.output ?? estimateTokens(text.length) });
        await log('ok');
        send('done', { message: saved, provider: plan.provider.id, model: plan.model });
        return res.end();
      } catch (e) {
        if (ac.signal.aborted) { // client pressed Stop or disconnected: keep what was generated
          finished = true;
          if (text) await s.addMessage({ conversation_id: id, role: 'assistant', content: text, provider: plan.provider.id, model: plan.model }).catch(() => {});
          await log('aborted');
          return res.end();
        }
        lastErr = safeMsg(e);
        await log('error', lastErr);
        if (text) { // failed mid-stream: cannot switch providers without mixing two answers; keep the partial
          finished = true;
          await s.addMessage({ conversation_id: id, role: 'assistant', content: text, provider: plan.provider.id, model: plan.model }).catch(() => {});
          send('error', { error: lastErr, partial: true });
          return res.end();
        }
        const next = plans[i + 1];
        if (next) send('fallback', { from: plan.provider.id, to: next.provider.id, reason: lastErr });
      }
    }
    finished = true;
    send('error', { error: lastErr ?? 'All AI providers failed.', partial: false });
    res.end();
  });

  return r;
}
