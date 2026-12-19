import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { MemoryDb } from '../src/store/memory.js';
import { escapeLike } from '../src/store/supabase.js';
import { loadConfig } from '../src/config.js';

const tokens: Record<string, string> = { 'tok-a': 'user-a', 'tok-b': 'user-b' };
let db: MemoryDb;
let app: ReturnType<typeof createApp>;
const A = { Authorization: 'Bearer tok-a' };
const B = { Authorization: 'Bearer tok-b' };

beforeEach(() => {
  db = new MemoryDb();
  app = createApp({
    config: { corsOrigins: ['http://localhost:5173'] },
    authenticate: async (t) => (tokens[t] ? { id: tokens[t]!, email: `${tokens[t]}@x.dev` } : null),
    storeFor: (_t, uid) => db.forUser(uid),
  });
});

describe('auth', () => {
  it('rejects missing and bad tokens', async () => {
    await request(app).get('/api/me').expect(401);
    await request(app).get('/api/me').set('Authorization', 'Bearer nope').expect(401);
  });
  it('health is public', async () => {
    await request(app).get('/health').expect(200);
  });
});

describe('conversations', () => {
  it('create / rename / list / search / delete', async () => {
    const c = await request(app).post('/api/conversations').set(A).send({}).expect(201);
    const id = c.body.conversation.id;
    expect(c.body.conversation.title).toBe('New chat');
    await request(app).patch(`/api/conversations/${id}`).set(A).send({ title: 'Trip to Kannur' }).expect(200);
    const list = await request(app).get('/api/conversations?q=kannur').set(A).expect(200);
    expect(list.body.conversations).toHaveLength(1);
    const none = await request(app).get('/api/conversations?q=zzz').set(A).expect(200);
    expect(none.body.conversations).toHaveLength(0);
    await request(app).delete(`/api/conversations/${id}`).set(A).expect(204);
    await request(app).get(`/api/conversations/${id}`).set(A).expect(404);
    expect(db.audits.map((a) => a.action)).toContain('conversation.delete');
  });

  it('isolates users', async () => {
    const c = await request(app).post('/api/conversations').set(A).send({}).expect(201);
    const id = c.body.conversation.id;
    await request(app).get(`/api/conversations/${id}`).set(B).expect(404);
    await request(app).patch(`/api/conversations/${id}`).set(B).send({ title: 'hack' }).expect(404);
    await request(app).delete(`/api/conversations/${id}`).set(B).expect(404);
    await request(app).post(`/api/conversations/${id}/messages`).set(B).send({ content: 'hi' }).expect(404);
    expect((await request(app).get('/api/conversations').set(B)).body.conversations).toHaveLength(0);
  });

  it('stores messages and auto-titles the first one', async () => {
    const id = (await request(app).post('/api/conversations').set(A).send({})).body.conversation.id;
    const r = await request(app).post(`/api/conversations/${id}/messages`).set(A).send({ content: '  Explain   quantum computing  ' }).expect(201);
    expect(r.body.message.role).toBe('user');
    expect(r.body.conversation.title).toBe('Explain quantum computing');
    await request(app).post(`/api/conversations/${id}/messages`).set(A).send({ content: 'more' }).expect(201);
    const got = await request(app).get(`/api/conversations/${id}`).set(A).expect(200);
    expect(got.body.messages).toHaveLength(2);
    expect(got.body.conversation.title).toBe('Explain quantum computing');
  });

  it('validates input', async () => {
    await request(app).get('/api/conversations/not-a-uuid').set(A).expect(400);
    const id = (await request(app).post('/api/conversations').set(A).send({})).body.conversation.id;
    await request(app).post(`/api/conversations/${id}/messages`).set(A).send({ content: '   ' }).expect(400);
    await request(app).post(`/api/conversations/${id}/messages`).set(A).send({ content: 'x', role: 'assistant' }).expect(400);
    await request(app).patch(`/api/conversations/${id}`).set(A).send({ title: '' }).expect(400);
  });
});

describe('profile', () => {
  it('reads and updates, rejects unknown fields', async () => {
    const me = await request(app).get('/api/me').set(A).expect(200);
    expect(me.body.profile.theme).toBe('system');
    const up = await request(app).patch('/api/me').set(A).send({ theme: 'dark', chat_language: 'ml' }).expect(200);
    expect(up.body.profile.theme).toBe('dark');
    await request(app).patch('/api/me').set(A).send({ id: 'x' }).expect(400);
    await request(app).patch('/api/me').set(A).send({ theme: 'neon' }).expect(400);
    await request(app).patch('/api/me').set(A).send({}).expect(400);
  });
});

describe('cors + config', () => {
  it('blocks unknown origins', async () => {
    await request(app).get('/health').set('Origin', 'https://evil.example').expect(403);
    await request(app).get('/health').set('Origin', 'http://localhost:5173').expect(200);
  });
  it('config requires supabase settings', () => {
    expect(() => loadConfig({})).toThrow(/SUPABASE_URL/);
    expect(loadConfig({ SUPABASE_URL: 'https://a.supabase.co', SUPABASE_ANON_KEY: 'k' }).port).toBe(8787);
  });
  it('escapes ilike wildcards', () => {
    expect(escapeLike('50%_off')).toBe('50\\%\\_off');
  });
});

describe('operational endpoints', () => {
  it('/health and /ready are public, and /ready exposes only booleans', async () => {
    const app = createApp({ config: { corsOrigins: [] }, authenticate: async () => null, storeFor: () => { throw new Error('unused'); } });
    expect((await request(app).get('/health')).body).toEqual({ ok: true });
    const r = await request(app).get('/ready');
    expect(r.body).toEqual({ ok: true, features: { voice: false, speech_to_text: false, ai: false, sign_out_others: false } });
  });
});
