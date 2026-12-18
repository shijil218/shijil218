import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { MemoryDb } from '../src/store/memory.js';
import { MemoryAiStore } from '../src/ai/store.js';
import type { AiRegistry } from '../src/ai/service.js';
import type { AiProvider } from '../src/ai/types.js';
import { formatMemories, parseRememberRequest, sensitiveReason } from '../src/memory/logic.js';
import type { Memory } from '../src/memory/types.js';

const mem = (content: string, o: Partial<Memory> = {}): Memory => ({ id: content, content, category: 'other', pinned: false, source: 'user', source_conversation_id: null, created_at: '2026-01-01', updated_at: '2026-01-01', ...o });

describe('sensitiveReason', () => {
  it('blocks secrets', () => {
    expect(sensitiveReason('my key is sk-abcdefghijklmnopqrstuvwx')).toMatch(/API key/);
    expect(sensitiveReason('AKIAABCDEFGHIJKLMNOP')).toMatch(/API key/);
    expect(sensitiveReason('my password is hunter2')).toMatch(/password/);
    expect(sensitiveReason('otp: 482913')).toMatch(/password|code/);
    expect(sensitiveReason('card 4539 1488 0343 6467')).toMatch(/card/);
    expect(sensitiveReason('-----BEGIN RSA PRIVATE KEY-----\nabc')).toMatch(/private key/);
    expect(sensitiveReason('Aadhaar 1234 5678 9012')).toMatch(/ID/);
  });
  it('allows ordinary notes (including numbers that are not cards)', () => {
    expect(sensitiveReason('I prefer short answers, and I live in Kannur')).toBeNull();
    expect(sensitiveReason('My birthday is 12 March 1994, phone ends 4521')).toBeNull();
    expect(sensitiveReason('Order number 1234567890123')).toBeNull(); // fails Luhn
    expect(sensitiveReason('എനിക്ക് ചായ ഇഷ്ടമാണ്')).toBeNull();
  });
});

describe('parseRememberRequest', () => {
  it('extracts explicit requests only', () => {
    expect(parseRememberRequest('Remember that I am vegetarian.')).toBe('I am vegetarian');
    expect(parseRememberRequest('please remember: my cat is Mia')).toBe('my cat is Mia');
    expect(parseRememberRequest('Can you remember I prefer Malayalam replies')).toBe('I prefer Malayalam replies');
  });
  it('ignores everything else', () => {
    expect(parseRememberRequest('Do you remember what I said yesterday?')).toBeNull();
    expect(parseRememberRequest('I remember that day well')).toBeNull();
    expect(parseRememberRequest('What should I remember for the exam?')).toBeNull();
    expect(parseRememberRequest('remember')).toBeNull();
  });
});

describe('formatMemories', () => {
  it('puts pinned first, respects the budget, and is empty with no memories', () => {
    const f = formatMemories([mem('old', { updated_at: '2025' }), mem('new'), mem('pinned', { pinned: true, updated_at: '2020' })]);
    expect(f.text.split('\n').slice(1)).toEqual(['- pinned', '- new', '- old']);
    expect(formatMemories([mem('a'.repeat(30)), mem('b'.repeat(30))], 40).count).toBe(1);
    expect(formatMemories([])).toEqual({ text: '', count: 0 });
  });
});

const parseSse = (t: string) => t.split('\n\n').filter(Boolean).map((b) => ({ ev: /^event: (.*)$/m.exec(b)?.[1], data: JSON.parse(/^data: (.*)$/m.exec(b)?.[1] ?? 'null') }));

describe('memory API + chat', () => {
  const tokens: Record<string, string> = { a: 'user-a', b: 'user-b' };
  const A = { Authorization: 'Bearer a' }, B = { Authorization: 'Bearer b' };
  let db: MemoryDb, app: ReturnType<typeof createApp>, systems: string[];
  beforeEach(() => {
    db = new MemoryDb(); systems = [];
    const model: AiProvider = { id: 'anthropic', label: 'c', async *stream(p) { systems.push(p.system ?? ''); yield { type: 'text', text: 'ok' }; yield { type: 'usage', input: 1, output: 1 }; }, listModels: async () => ['m'] };
    const ai = new MemoryAiStore(); void ai.saveSettings('user-a', { provider: 'anthropic', model: 'm' }); void ai.saveSettings('user-b', { provider: 'anthropic', model: 'm' });
    app = createApp({ config: { corsOrigins: [] }, authenticate: async (t) => (tokens[t] ? { id: tokens[t]!, email: null } : null), storeFor: (_t, u) => db.forUser(u),
      ai: { store: ai, registry: { anthropic: model, openai: model, gemini: model, custom: model } as AiRegistry, env: { keys: { anthropic: 'k' }, defaultModels: { anthropic: 'm' }, allowPrivateCustomUrls: false, encryptionSecret: 'a-long-server-secret' } } });
  });
  const add = (c: string, h = A, extra: object = {}) => request(app).post('/api/memory').set(h).send({ content: c, ...extra });
  const conv = async (h = A, body: object = {}) => (await request(app).post('/api/conversations').set(h).send(body)).body.conversation.id as string;
  const chat = (id: string, content: string, h = A, extra: object = {}) =>
    request(app).post(`/api/conversations/${id}/chat`).set(h).send({ content, ...extra }).buffer(true).parse((res, cb) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => cb(null, d)); });

  it('CRUD, dedupe, export, isolation between users', async () => {
    const created = await add('I live in Kannur', A, { category: 'fact', pinned: true }).expect(201);
    expect((await add('  i live   in kannur ')).body.duplicate).toBe(true);
    const id = created.body.memory.id;
    await request(app).patch(`/api/memory/${id}`).set(A).send({ content: 'I live in Kochi' }).expect(200);
    const list = await request(app).get('/api/memory').set(A);
    expect(list.body).toMatchObject({ enabled: true, auto_save: true, memories: [{ content: 'I live in Kochi', pinned: true, category: 'fact' }] });
    expect((await request(app).get('/api/memory').set(B)).body.memories).toEqual([]);
    await request(app).patch(`/api/memory/${id}`).set(B).send({ content: 'hijack' }).expect(404);
    await request(app).delete(`/api/memory/${id}`).set(B).expect(404);
    const ex = await request(app).get('/api/memory/export').set(A);
    expect(ex.headers['content-disposition']).toMatch(/attachment/); expect(ex.body.memories).toHaveLength(1);
    await request(app).delete(`/api/memory/${id}`).set(A).expect(204);
    expect((await request(app).get('/api/memory').set(A)).body.memories).toEqual([]);
  });
  it('rejects secrets, blank and oversize input; requires auth', async () => {
    expect((await add('password is hunter2')).body.code).toBe('sensitive_content');
    await add('   ').expect(400); await add('x'.repeat(501)).expect(400);
    await request(app).post('/api/memory').send({ content: 'x' }).expect(401);
    const id = (await add('ok note')).body.memory.id;
    expect((await request(app).patch(`/api/memory/${id}`).set(A).send({ content: 'sk-abcdefghijklmnopqrstuvwx' })).status).toBe(422);
  });
  it('delete-all needs explicit confirmation', async () => {
    await add('one'); await add('two');
    await request(app).delete('/api/memory').set(A).expect(400);
    expect((await request(app).delete('/api/memory?confirm=all').set(A)).body.deleted).toBe(2);
  });
  it('enforces the 200 limit', async () => {
    for (let i = 0; i < 200; i++) await db.forUser('user-a').createMemory({ content: `m${i}`, source: 'user' });
    expect((await add('one more')).body.code).toBe('memory_full');
  });

  it('injects saved memories into the system prompt and reports how many were used', async () => {
    await add('I prefer Malayalam replies'); await add('My cat is Mia');
    const ev = parseSse((await chat(await conv(), 'hi')).body);
    expect(systems[0]).toMatch(/I prefer Malayalam replies/); expect(systems[0]).toMatch(/My cat is Mia/);
    expect(ev.find((e) => e.ev === 'memory')!.data).toEqual({ used: 2 });
  });
  it("never leaks another user's memories into a prompt", async () => {
    await add('A-only secret-ish fact', A);
    await chat(await conv(B), 'hi', B);
    expect(systems[0]).not.toMatch(/A-only/);
  });
  it('memory off (profile), private chat, or per-message opt-out → nothing injected', async () => {
    await add('remember-me-note');
    await request(app).patch('/api/me').set(A).send({ memory_enabled: false });
    await chat(await conv(), 'hi');
    await request(app).patch('/api/me').set(A).send({ memory_enabled: true });
    await chat(await conv(A, { is_private: true }), 'hi');
    await chat(await conv(), 'hi', A, { memory: false });
    expect(systems).toHaveLength(3);
    for (const s of systems) expect(s).not.toMatch(/remember-me-note/);
    await chat(await conv(), 'hi'); expect(systems[3]).toMatch(/remember-me-note/);
  });
  it('"remember that …" saves explicitly, visibly, once, and uses it immediately', async () => {
    const id = await conv();
    const ev = parseSse((await chat(id, 'Remember that my sister is called Devi.')).body);
    expect(ev.find((e) => e.ev === 'memory')!.data).toMatchObject({ used: 1, saved: { content: 'my sister is called Devi', source: 'chat_request', source_conversation_id: id } });
    expect(systems[0]).toMatch(/my sister is called Devi/);
    await chat(id, 'remember that my sister is called Devi');
    expect((await request(app).get('/api/memory').set(A)).body.memories).toHaveLength(1);
  });
  it('does not save secrets or save when auto-save / memory is off; says so', async () => {
    const ev = parseSse((await chat(await conv(), 'remember that my password is hunter2')).body);
    expect(ev.find((e) => e.ev === 'memory')!.data.blocked).toMatch(/password/);
    await request(app).patch('/api/me').set(A).send({ memory_auto_save: false });
    await chat(await conv(), 'remember that I like tea');
    await request(app).patch('/api/me').set(A).send({ memory_auto_save: true, memory_enabled: false });
    await chat(await conv(), 'remember that I like coffee');
    expect((await request(app).get('/api/memory').set(A)).body.memories).toEqual([]);
  });
  it('a failure in memory never breaks chat', async () => {
    const orig = db.forUser.bind(db);
    db.forUser = (u: string) => { const s = orig(u); s.listMemories = async () => { throw new Error('db down'); }; return s; };
    const ev = parseSse((await chat(await conv(), 'hi')).body);
    expect(ev.at(-1)!.ev).toBe('done');
  });
});
