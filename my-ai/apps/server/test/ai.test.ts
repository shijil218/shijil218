import http from 'node:http';
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { MemoryDb } from '../src/store/memory.js';
import { MemoryAiStore } from '../src/ai/store.js';
import { sseData } from '../src/ai/sse.js';
import { openAiCompatible } from '../src/ai/providers/openai.js';
import { anthropic, normalizeForAnthropic } from '../src/ai/providers/anthropic.js';
import { gemini } from '../src/ai/providers/gemini.js';
import { assertSafeBaseUrl, decryptSecret, encryptSecret } from '../src/ai/crypto.js';
import { buildContext, type AiEnv, type AiRegistry } from '../src/ai/service.js';
import { AiError, type AiProvider, type Chunk } from '../src/ai/types.js';

const enc = new TextEncoder();
function sseBody(parts: string[]): Response {
  const stream = new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(enc.encode(p)); c.close(); } });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
}
async function collect(g: AsyncGenerator<Chunk>) { const out: Chunk[] = []; for await (const c of g) out.push(c); return out; }
const P = { model: 'm', messages: [{ role: 'user' as const, content: 'hi' }], system: 'sys', temperature: 0.5, maxTokens: 100 };

describe('sseData', () => {
  it('handles split chunks, CRLF, multi-line data and trailing data', async () => {
    const body = sseBody(['data: {"a"', ':1}\n\nda', 'ta: two\r\n\r\nevent: x\ndata: l1\ndata: l2\n\n', 'data: tail']).body!;
    const got: string[] = []; for await (const d of sseData(body)) got.push(d);
    expect(got).toEqual(['{"a":1}', 'two', 'l1\nl2', 'tail']);
  });
});

describe('adapters', () => {
  it('OpenAI: streams text + usage, uses max_completion_tokens, sends bearer', async () => {
    let req: any;
    const p = openAiCompatible('openai', 'OpenAI', (async (url: any, init: any) => {
      req = { url: String(url), init, body: JSON.parse(init.body) };
      return sseBody(['data: {"choices":[{"delta":{"content":"നമ"}}]}\n\n', 'data: {"choices":[{"delta":{"content":"സ്കാരം"}}]}\n\n', 'data: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":3}}\n\n', 'data: [DONE]\n\n']);
    }) as never);
    const out = await collect(p.stream(P, { apiKey: 'sk-test' }, new AbortController().signal));
    expect(out.filter((c) => c.type === 'text').map((c: any) => c.text).join('')).toBe('നമസ്കാരം');
    expect(out.at(-1)).toEqual({ type: 'usage', input: 7, output: 3 });
    expect(req.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(req.init.headers.Authorization).toBe('Bearer sk-test');
    expect(req.body).toMatchObject({ stream: true, max_completion_tokens: 100, messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }] });
    expect(req.body.max_tokens).toBeUndefined();
  });
  it('custom OpenAI-compatible: uses baseUrl + max_tokens, works without a key', async () => {
    let req: any;
    const p = openAiCompatible('custom', 'Custom AI', (async (url: any, init: any) => { req = { url: String(url), init, body: JSON.parse(init.body) }; return sseBody(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n']); }) as never);
    await collect(p.stream(P, { apiKey: '', baseUrl: 'https://llm.example.com/v1/' }, new AbortController().signal));
    expect(req.url).toBe('https://llm.example.com/v1/chat/completions');
    expect(req.body.max_tokens).toBe(100);
    expect(req.init.headers.Authorization).toBeUndefined();
  });
  it('Anthropic: headers, merged alternating roles, text deltas + usage', async () => {
    let req: any;
    const p = anthropic((async (url: any, init: any) => {
      req = { url: String(url), init, body: JSON.parse(init.body) };
      return sseBody([
        'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":11}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hel"}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"lo"}}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":5}}\n\n',
        'event: message_stop\ndata: {"type":"message_stop"}\n\n']);
    }) as never);
    const out = await collect(p.stream({ ...P, messages: [{ role: 'assistant', content: 'x' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }] }, { apiKey: 'ak' }, new AbortController().signal));
    expect(out.filter((c) => c.type === 'text').map((c: any) => c.text).join('')).toBe('Hello');
    expect(out.at(-1)).toEqual({ type: 'usage', input: 11, output: 5 });
    expect(req.init.headers['x-api-key']).toBe('ak');
    expect(req.init.headers['anthropic-version']).toBe('2023-06-01');
    expect(req.body.system).toBe('sys');
    expect(req.body.messages).toEqual([{ role: 'user', content: 'a\n\nb' }]);
  });
  it('normalizeForAnthropic drops leading assistant turns', () => {
    expect(normalizeForAnthropic([{ role: 'assistant', content: 'a' }, { role: 'user', content: 'u' }])).toEqual([{ role: 'user', content: 'u' }]);
  });
  it('Gemini: maps roles, streams parts, surfaces blocked prompts', async () => {
    let req: any;
    const p = gemini((async (url: any, init: any) => {
      req = { url: String(url), init, body: JSON.parse(init.body) };
      return sseBody(['data: {"candidates":[{"content":{"parts":[{"text":"வணக்கம்"}]}}]}\n\n', 'data: {"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":2}}\n\n']);
    }) as never);
    const out = await collect(p.stream({ ...P, model: 'models/gem-x', messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }] }, { apiKey: 'gk' }, new AbortController().signal));
    expect((out[0] as any).text).toBe('வணக்கம்');
    expect(out.at(-1)).toEqual({ type: 'usage', input: 4, output: 2 });
    expect(req.url).toContain('/models/gem-x:streamGenerateContent?alt=sse');
    expect(req.init.headers['x-goog-api-key']).toBe('gk');
    expect(req.body.contents.map((c: any) => c.role)).toEqual(['user', 'model', 'user']);
    const blocked = gemini((async () => sseBody(['data: {"promptFeedback":{"blockReason":"SAFETY"}}\n\n'])) as never);
    await expect(collect(blocked.stream(P, { apiKey: 'k' }, new AbortController().signal))).rejects.toMatchObject({ code: 'ai_blocked' });
  });
  it('maps 401/429/404 to safe errors that never contain the key', async () => {
    const mk = (status: number) => openAiCompatible('openai', 'OpenAI', (async () => new Response('{"error":{"message":"bad sk-secret"}}', { status })) as never);
    const e401: any = await collect(mk(401).stream(P, { apiKey: 'sk-secret' }, new AbortController().signal)).catch((e) => e);
    expect(e401).toMatchObject({ code: 'ai_auth' }); expect(e401.message).not.toContain('sk-secret');
    expect(await collect(mk(429).stream(P, { apiKey: 'k' }, new AbortController().signal)).catch((e) => e)).toMatchObject({ status: 429, code: 'ai_quota' });
    expect(await collect(mk(404).stream(P, { apiKey: 'k' }, new AbortController().signal)).catch((e) => e)).toMatchObject({ code: 'ai_model' });
  });
  it('lists models per provider', async () => {
    const oa = openAiCompatible('openai', 'OpenAI', (async () => new Response(JSON.stringify({ data: [{ id: 'gpt-x' }, { id: 'text-embedding-3' }, { id: 'whisper-1' }] }))) as never);
    expect(await oa.listModels({ apiKey: 'k' })).toEqual(['gpt-x']);
    const g = gemini((async () => new Response(JSON.stringify({ models: [{ name: 'models/a', supportedGenerationMethods: ['generateContent'] }, { name: 'models/emb', supportedGenerationMethods: ['embedContent'] }] }))) as never);
    expect(await g.listModels({ apiKey: 'k' })).toEqual(['a']);
  });
});

describe('crypto + SSRF', () => {
  it('round-trips, and rejects tampering or the wrong secret', () => {
    const e = encryptSecret('sk-live-123', 'a-long-server-secret');
    expect(e).not.toContain('sk-live');
    expect(decryptSecret(e, 'a-long-server-secret')).toBe('sk-live-123');
    expect(() => decryptSecret(e, 'another-long-secret!!')).toThrow();
    const b = Buffer.from(e, 'base64'); b[b.length - 1]! ^= 1;
    expect(() => decryptSecret(b.toString('base64'), 'a-long-server-secret')).toThrow();
    expect(encryptSecret('x', 'a-long-server-secret')).not.toBe(encryptSecret('x', 'a-long-server-secret')); // random IV
  });
  it('blocks private/metadata/http endpoints; allows public https', async () => {
    const pub = async () => ['93.184.216.34'];
    await expect(assertSafeBaseUrl('https://llm.example.com/v1/', false, pub)).resolves.toBe('https://llm.example.com/v1');
    for (const bad of ['http://llm.example.com', 'https://169.254.169.254/latest', 'https://127.0.0.1:8080', 'https://[::1]/', 'https://10.0.0.5/v1', 'https://u:p@llm.example.com', 'ftp://x.com', 'nonsense'])
      await expect(assertSafeBaseUrl(bad, false, pub), bad).rejects.toBeInstanceOf(AiError);
    await expect(assertSafeBaseUrl('https://internal.corp', false, async () => ['192.168.1.4'])).rejects.toThrow(/public host/);
    await expect(assertSafeBaseUrl('https://rebind.example', false, async () => ['93.184.216.34', '10.0.0.1'])).rejects.toThrow(/public host/);
    await expect(assertSafeBaseUrl('http://localhost:11434/v1', true)).resolves.toBe('http://localhost:11434/v1');
  });
});

describe('buildContext', () => {
  it('keeps newest within budget but always the latest message', () => {
    const h = [{ role: 'user', content: 'a'.repeat(50) }, { role: 'assistant', content: 'b'.repeat(50) }, { role: 'user', content: 'c'.repeat(50) }];
    expect(buildContext(h, 120).map((m) => m.content[0])).toEqual(['b', 'c']);
    expect(buildContext([{ role: 'user', content: 'z'.repeat(500) }], 10)).toHaveLength(1);
    expect(buildContext([{ role: 'system', content: 's' }, { role: 'user', content: 'u' }])).toEqual([{ role: 'user', content: 'u' }]);
  });
});

// ───────── routes ─────────
type Script = (signal: AbortSignal, p: any, creds: any) => AsyncGenerator<Chunk>;
function fakeProvider(id: any, script: Script): AiProvider & { calls: any[] } {
  const calls: any[] = [];
  return { id, label: id, calls, async *stream(p, creds, signal) { calls.push({ p, creds }); yield* script(signal, p, creds); }, listModels: async () => [`${id}-m1`] } as never;
}
const okScript = (text: string[], usage = { input: 10, output: 4 }): Script => async function* () { for (const t of text) yield { type: 'text', text: t }; yield { type: 'usage', ...usage }; };
const failScript = (status = 502, msg = 'down'): Script => async function* () { throw new AiError(status, msg); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function parseSse(text: string) {
  return text.split('\n\n').filter(Boolean).map((b) => { const ev = /^event: (.*)$/m.exec(b)?.[1]; const data = /^data: (.*)$/m.exec(b)?.[1]; return { ev, data: data ? JSON.parse(data) : null }; });
}

describe('chat route', () => {
  const tokens: Record<string, string> = { 'tok-a': 'user-a', 'tok-b': 'user-b' };
  const A = { Authorization: 'Bearer tok-a' }, B = { Authorization: 'Bearer tok-b' };
  const baseEnv: AiEnv = { keys: { anthropic: 'env-anthropic', openai: 'env-openai' }, defaultModels: { anthropic: 'claude-x', openai: 'gpt-x' }, allowPrivateCustomUrls: false, encryptionSecret: 'a-long-server-secret' };
  let db: MemoryDb, ai: MemoryAiStore, registry: AiRegistry, app: ReturnType<typeof createApp>, claude: ReturnType<typeof fakeProvider>, gpt: ReturnType<typeof fakeProvider>;

  function build(env: AiEnv = baseEnv, scripts?: { claude?: Script; gpt?: Script }) {
    db = new MemoryDb(); ai = new MemoryAiStore();
    claude = fakeProvider('anthropic', scripts?.claude ?? okScript(['Hello', ' world']));
    gpt = fakeProvider('openai', scripts?.gpt ?? okScript(['from gpt']));
    registry = { anthropic: claude, openai: gpt, gemini: fakeProvider('gemini', okScript(['g'])), custom: fakeProvider('custom', okScript(['c'])) };
    app = createApp({ config: { corsOrigins: [] }, authenticate: async (t) => (tokens[t] ? { id: tokens[t]!, email: null } : null), storeFor: (_t, u) => db.forUser(u), ai: { store: ai, registry, env } });
  }
  beforeEach(() => build());
  const newConv = async (h = A) => (await request(app).post('/api/conversations').set(h).send({})).body.conversation.id as string;
  const chat = async (id: string, content = 'hello', h: Record<string, string> = A, extra: object = {}) =>
    request(app).post(`/api/conversations/${id}/chat`).set(h).send({ content, ...extra }).buffer(true).parse((res, cb) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => cb(null, d)); });

  it('streams start → model → deltas → done, persists both messages with provider/model, logs usage', async () => {
    await request(app).put('/api/ai/settings').set(A).send({ provider: 'anthropic', model: 'claude-x', temperature: 0.3, max_tokens: 500 }).expect(200);
    const id = await newConv();
    const r = await chat(id, 'Explain Malayalam grammar');
    expect(r.headers['content-type']).toMatch(/text\/event-stream/);
    const ev = parseSse(r.body);
    expect(ev.map((e) => e.ev)).toEqual(['start', 'model', 'delta', 'delta', 'done']);
    expect(ev[2]!.data.text + ev[3]!.data.text).toBe('Hello world');
    expect(ev[4]!.data.message).toMatchObject({ role: 'assistant', content: 'Hello world', provider: 'anthropic', model: 'claude-x' });
    expect(claude.calls[0].p).toMatchObject({ model: 'claude-x', temperature: 0.3, maxTokens: 500 });
    expect(claude.calls[0].p.system).toMatch(/MY AI/);
    const got = await request(app).get(`/api/conversations/${id}`).set(A);
    expect(got.body.messages.map((m: any) => m.role)).toEqual(['user', 'assistant']);
    expect(got.body.conversation.title).toBe('Explain Malayalam grammar');
    expect(ai.usage[0]).toMatchObject({ provider: 'anthropic', model: 'claude-x', tokens_in: 10, tokens_out: 4, status: 'ok', estimated: false });
  });

  it('follow-up questions include prior turns as context', async () => {
    await request(app).put('/api/ai/settings').set(A).send({ provider: 'anthropic', model: 'claude-x' });
    const id = await newConv();
    await chat(id, 'My name is Asha'); await chat(id, 'What is my name?');
    expect(claude.calls[1].p.messages.map((m: any) => m.content)).toEqual(['My name is Asha', 'Hello world', 'What is my name?']);
  });

  it('falls back to the next provider when the first fails before any text', async () => {
    build(baseEnv, { claude: failScript(502, 'Anthropic is down') });
    await request(app).put('/api/ai/settings').set(A).send({ provider: 'anthropic', model: 'claude-x', fallback: [{ provider: 'openai', model: 'gpt-x' }] }).expect(200);
    const id = await newConv();
    const ev = parseSse((await chat(id)).body);
    expect(ev.map((e) => e.ev)).toEqual(['start', 'model', 'fallback', 'model', 'delta', 'done']);
    expect(ev[2]!.data).toMatchObject({ from: 'anthropic', to: 'openai', reason: 'Anthropic is down' });
    expect(ev.at(-1)!.data.provider).toBe('openai');
    expect(ai.usage.map((u) => u.status)).toEqual(['error', 'ok']);
  });

  it('does NOT switch providers mid-answer: keeps the partial and reports it', async () => {
    build(baseEnv, { claude: async function* () { yield { type: 'text', text: 'Half an ans' }; throw new AiError(502, 'stream broke'); } });
    await request(app).put('/api/ai/settings').set(A).send({ provider: 'anthropic', model: 'claude-x', fallback: [{ provider: 'openai', model: 'gpt-x' }] });
    const id = await newConv();
    const ev = parseSse((await chat(id)).body);
    expect(ev.at(-1)).toMatchObject({ ev: 'error', data: { partial: true } });
    expect(gpt.calls).toHaveLength(0);
    expect((await request(app).get(`/api/conversations/${id}`).set(A)).body.messages.at(-1).content).toBe('Half an ans');
  });

  it('reports an error event when every provider fails, and keeps the user message for retry', async () => {
    build(baseEnv, { claude: failScript(502, 'a down'), gpt: failScript(429, 'b quota') });
    await request(app).put('/api/ai/settings').set(A).send({ provider: 'anthropic', model: 'claude-x', fallback: [{ provider: 'openai', model: 'gpt-x' }] });
    const id = await newConv();
    const ev = parseSse((await chat(id)).body);
    expect(ev.at(-1)).toMatchObject({ ev: 'error', data: { error: 'b quota', partial: false } });
    expect((await request(app).get(`/api/conversations/${id}`).set(A)).body.messages).toHaveLength(1);
  });

  it('estimates usage when the provider reports none', async () => {
    build(baseEnv, { claude: async function* () { yield { type: 'text', text: 'abcdefgh' }; } });
    await request(app).put('/api/ai/settings').set(A).send({ provider: 'anthropic', model: 'claude-x' });
    await chat(await newConv(), 'hi');
    expect(ai.usage[0]).toMatchObject({ estimated: true, tokens_out: 2 });
  });

  it('503 with a clear code when no provider is ready; 404 for other users\' conversations', async () => {
    build({ ...baseEnv, keys: {}, defaultModels: {} });
    const id = await newConv();
    const r = await request(app).post(`/api/conversations/${id}/chat`).set(A).send({ content: 'x' }).expect(503);
    expect(r.body.code).toBe('no_ai_provider');
    expect((await request(app).get(`/api/conversations/${id}`).set(A)).body.messages).toHaveLength(0); // nothing saved on failure to start
    build();
    const mine = await newConv();
    await request(app).post(`/api/conversations/${mine}/chat`).set(B).send({ content: 'x' }).expect(404);
    await request(app).post(`/api/conversations/${mine}/chat`).set(A).send({ content: '' }).expect(400);
    await request(app).post(`/api/conversations/${mine}/chat`).set(A).send({ content: 'x', extra: 1 }).expect(400);
    await request(app).post(`/api/conversations/${mine}/chat`).send({ content: 'x' }).expect(401);
  });

  it('per-request provider/model override', async () => {
    const id = await newConv();
    const ev = parseSse((await chat(id, 'hi', A, { provider: 'openai', model: 'gpt-special' })).body);
    expect(ev.find((e) => e.ev === 'model')!.data).toEqual({ provider: 'openai', model: 'gpt-special' });
  });

  it('keeps partial text and logs "aborted" when the client disconnects mid-stream', async () => {
    let upstreamAborted = false;
    build(baseEnv, { claude: async function* (signal) { yield { type: 'text', text: 'partial ' }; await new Promise<void>((res) => signal.addEventListener('abort', () => { upstreamAborted = true; res(); })); throw new Error('aborted'); } });
    await request(app).put('/api/ai/settings').set(A).send({ provider: 'anthropic', model: 'claude-x' });
    const id = await newConv();
    const server = http.createServer(app).listen(0);
    const port = (server.address() as any).port;
    await new Promise<void>((resolve) => {
      const req = http.request({ port, path: `/api/conversations/${id}/chat`, method: 'POST', headers: { ...A, 'Content-Type': 'application/json' } }, (res) => {
        res.on('data', (d) => { if (String(d).includes('event: delta')) { req.destroy(); resolve(); } });
      });
      req.on('error', () => {}); req.end(JSON.stringify({ content: 'long question' }));
    });
    await wait(150); server.close();
    expect(upstreamAborted).toBe(true);
    expect(ai.usage[0]).toMatchObject({ status: 'aborted' });
    expect((await request(app).get(`/api/conversations/${id}`).set(A)).body.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'partial ' });
  });

  describe('keys, settings, usage', () => {
    it('stores user keys encrypted, masks them, and prefers them over env keys', async () => {
      const id = await newConv();
      await request(app).put('/api/ai/settings').set(A).send({ provider: 'anthropic', model: 'claude-x' });
      const put = await request(app).put('/api/ai/keys/anthropic').set(A).send({ api_key: 'sk-ant-user-secret-9999' }).expect(200);
      expect(put.body.key_hint).toBe('…9999');
      expect(ai.keys[0]!.encrypted_key).not.toContain('secret');
      await chat(id);
      expect(claude.calls[0].creds.apiKey).toBe('sk-ant-user-secret-9999');
      const list = await request(app).get('/api/ai/providers').set(A).expect(200);
      expect(JSON.stringify(list.body)).not.toContain('user-secret');
      expect(list.body.providers.find((p: any) => p.id === 'anthropic')).toMatchObject({ configured: true, source: 'user', key_hint: '…9999' });
      // another user is unaffected and uses the env key
      await request(app).put('/api/ai/settings').set(B).send({ provider: 'anthropic', model: 'claude-x' });
      await chat(await newConv(B), 'hi', B);
      expect(claude.calls.at(-1).creds.apiKey).toBe('env-anthropic');
      await request(app).delete('/api/ai/keys/anthropic').set(A).expect(204);
      expect(ai.keys).toHaveLength(0);
    });
    it('refuses key storage without an encryption secret, and validates custom URLs (SSRF)', async () => {
      await request(app).put('/api/ai/keys/openai').set(A).send({ api_key: 'sk-12345678' }).expect(200);
      build({ ...baseEnv, encryptionSecret: undefined });
      await request(app).put('/api/ai/keys/openai').set(A).send({ api_key: 'sk-12345678' }).expect(503).expect((r) => expect(r.body.code).toBe('key_storage_disabled'));
      build();
      for (const base_url of ['http://evil.example', 'https://169.254.169.254/', 'https://127.0.0.1/v1'])
        await request(app).put('/api/ai/keys/custom').set(A).send({ base_url }).expect(400);
      await request(app).put('/api/ai/keys/custom').set(A).send({}).expect(400);
      await request(app).put('/api/ai/keys/openai').set(A).send({}).expect(400);
      await request(app).put('/api/ai/keys/bogus').set(A).send({ api_key: 'sk-12345678' }).expect(400);
    });
    it('validates settings and lists live models', async () => {
      await request(app).put('/api/ai/settings').set(A).send({ temperature: 3 }).expect(400);
      await request(app).put('/api/ai/settings').set(A).send({ max_tokens: 5 }).expect(400);
      await request(app).put('/api/ai/settings').set(A).send({ fallback: [{ provider: 'nope', model: 'x' }] }).expect(400);
      await request(app).put('/api/ai/settings').set(A).send({}).expect(400);
      await request(app).put('/api/ai/settings').set(A).send({ provider: 'openai', model: 'gpt-x', temperature: 1.2 }).expect(200);
      expect((await request(app).get('/api/ai/settings').set(A)).body.settings).toMatchObject({ provider: 'openai', temperature: 1.2 });
      expect((await request(app).get('/api/ai/models?provider=openai').set(A).expect(200)).body.models).toEqual(['openai-m1']);
      await request(app).get('/api/ai/models?provider=gemini').set(A).expect(503);
    });
    it('aggregates usage per model and day, per user', async () => {
      await request(app).put('/api/ai/settings').set(A).send({ provider: 'anthropic', model: 'claude-x' });
      const id = await newConv(); await chat(id, 'one'); await chat(id, 'two');
      const u = (await request(app).get('/api/ai/usage?days=7').set(A).expect(200)).body;
      expect(u).toMatchObject({ total_requests: 2, total_tokens_in: 20, total_tokens_out: 8, errors: 0 });
      expect(u.models[0]).toMatchObject({ provider: 'anthropic', requests: 2 });
      expect(u.daily).toHaveLength(1);
      expect((await request(app).get('/api/ai/usage').set(B)).body.total_requests).toBe(0);
    });
  });

  it('503s cleanly when AI is disabled', async () => {
    const off = createApp({ config: { corsOrigins: [] }, authenticate: async () => ({ id: 'u', email: null }), storeFor: (_t, u) => new MemoryDb().forUser(u) });
    await request(off).get('/api/ai/providers').set(A).expect(503).expect((r) => expect(r.body.code).toBe('ai_disabled'));
    await request(off).post('/api/conversations/11111111-1111-1111-1111-111111111111/chat').set(A).send({ content: 'x' }).expect(503);
    await request(off).get('/api/conversations').set(A).expect(200); // rest of the API unaffected
  });
});
