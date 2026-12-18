import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { MemoryDb } from '../src/store/memory.js';
import type { Sessions } from '../src/devices/routes.js';

const A = { Authorization: 'Bearer a' }, B = { Authorization: 'Bearer b' };
describe('devices API', () => {
  let db: MemoryDb, app: ReturnType<typeof createApp>, sessions: Sessions & { signOutOthers: ReturnType<typeof vi.fn> };
  const build = (withSessions = true) => {
    db = new MemoryDb(); sessions = { signOutOthers: vi.fn(async () => {}) };
    app = createApp({ config: { corsOrigins: [] }, authenticate: async (t) => ({ a: 'ua', b: 'ub' } as Record<string, string>)[t] ? { id: ({ a: 'ua', b: 'ub' } as Record<string, string>)[t]!, email: null } : null, storeFor: (_t, u) => db.forUser(u), sessions: withSessions ? sessions : undefined });
  };
  beforeEach(() => build());
  const reg = (b: object, h = A) => request(app).post('/api/devices/register').set(h).send(b);

  it('registers a device, then refreshes the same one (idempotent, name updates)', async () => {
    const r1 = await reg({ name: 'Pixel 8', platform: 'android' }).expect(201);
    const id = r1.body.device.id;
    const r2 = await reg({ id, name: 'Pixel 8 Pro', platform: 'android' }).expect(200);
    expect(r2.body.device).toMatchObject({ id, name: 'Pixel 8 Pro' });
    expect((await request(app).get('/api/devices').set(A)).body.devices).toHaveLength(1);
  });
  it('an unknown id (e.g. removed from another device) re-registers as a new device', async () => {
    const r = await reg({ id: '11111111-1111-4111-8111-111111111111', name: 'Chrome', platform: 'web' }).expect(201);
    expect(r.body.device.id).not.toBe('11111111-1111-4111-8111-111111111111');
  });
  it('is isolated per user and cannot touch/rename/remove another user\'s device', async () => {
    const id = (await reg({ name: 'Mine', platform: 'web' })).body.device.id;
    expect((await request(app).get('/api/devices').set(B)).body.devices).toEqual([]);
    await request(app).patch(`/api/devices/${id}`).set(B).send({ name: 'x' }).expect(404);
    await request(app).delete(`/api/devices/${id}`).set(B).expect(404);
    const stolen = await reg({ id, name: 'Hijack', platform: 'web' }, B).expect(201); // B cannot adopt A's id: gets its own
    expect(stolen.body.device.id).not.toBe(id);
    expect((await request(app).get('/api/devices').set(A)).body.devices[0].name).toBe('Mine');
  });
  it('validates input and requires auth', async () => {
    await reg({ name: '', platform: 'web' }).expect(400);
    await reg({ name: 'x', platform: 'toaster' }).expect(400);
    await request(app).get('/api/devices').expect(401);
  });
  it('rename and delete', async () => {
    const id = (await reg({ name: 'Old', platform: 'web' })).body.device.id;
    expect((await request(app).patch(`/api/devices/${id}`).set(A).send({ name: 'Laptop' })).body.device.name).toBe('Laptop');
    await request(app).delete(`/api/devices/${id}`).set(A).expect(204);
    await request(app).delete(`/api/devices/${id}`).set(A).expect(404);
  });
  it('keeps at most 20 devices (drops the least recently seen)', async () => {
    for (let i = 0; i < 22; i++) { await reg({ name: `d${i}`, platform: 'web' }); await new Promise((r) => setTimeout(r, 2)); }
    const list = (await request(app).get('/api/devices').set(A)).body.devices;
    expect(list).toHaveLength(20); expect(list.map((d: any) => d.name)).not.toContain('d0');
  });
  it('sign-out-others revokes other sessions with the caller\'s token and removes other device records', async () => {
    const keep = (await reg({ name: 'This', platform: 'web' })).body.device.id;
    await reg({ name: 'Other', platform: 'android' });
    const r = await request(app).post('/api/devices/sign-out-others').set(A).send({ keep_device_id: keep }).expect(200);
    expect(r.body.removed).toBe(1);
    expect(sessions.signOutOthers).toHaveBeenCalledWith('a');
    expect((await request(app).get('/api/devices').set(A)).body.devices.map((d: any) => d.id)).toEqual([keep]);
  });
  it('sign-out-others says so when the server has no service role', async () => {
    build(false);
    expect((await request(app).post('/api/devices/sign-out-others').set(A).send({})).body.code).toBe('sessions_unavailable');
  });
});
