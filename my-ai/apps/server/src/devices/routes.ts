import { Router, type Request } from 'express';
import { z } from 'zod';

export type Sessions = { signOutOthers(accessToken: string): Promise<void> };
export type Device = { id: string; name: string; platform: 'web' | 'android' | 'windows' | 'other'; last_seen_at: string; created_at: string };
export const MAX_DEVICES = 20;

const name = z.string().trim().min(1).max(100);
const register = z.object({ id: z.string().uuid().optional(), name, platform: z.enum(['web', 'android', 'windows', 'other']) }).strict();
const id = z.string().uuid();

/** The user's signed-in devices. User-scoped store (RLS): nobody sees anyone else's devices. */
export function devicesRouter(deps: { sessions?: Sessions }): Router {
  const r = Router();
  const s = (req: Request) => req.store!;

  r.get('/', async (req, res) => res.json({ devices: await s(req).listDevices() }));

  // Idempotent: a client calls this on start-up and periodically. Same id → refresh last_seen (and name); unknown id → new device.
  r.post('/register', async (req, res) => {
    const b = register.parse(req.body);
    const store = s(req);
    let device = b.id ? await store.touchDevice(b.id, b.name) : null;
    let created = false;
    if (!device) { device = await store.createDevice({ name: b.name, platform: b.platform }); created = true; }
    const all = await store.listDevices(); // newest-seen first
    for (const old of all.slice(MAX_DEVICES)) if (old.id !== device.id) await store.deleteDevice(old.id); // bounded
    if (created) await store.audit('device.register', { platform: b.platform });
    res.status(created ? 201 : 200).json({ device });
  });

  r.patch('/:id', async (req, res) => {
    const d = await s(req).renameDevice(id.parse(req.params.id), z.object({ name }).strict().parse(req.body).name);
    if (!d) return res.status(404).json({ error: 'Device not found' });
    res.json({ device: d });
  });

  r.delete('/:id', async (req, res) => {
    if (!(await s(req).deleteDevice(id.parse(req.params.id)))) return res.status(404).json({ error: 'Device not found' });
    await s(req).audit('device.remove', {});
    res.status(204).end();
  });

  // Revokes refresh tokens of every other session (Supabase admin API). Other devices' short-lived access tokens
  // stay valid until they expire (≈1 h by default) but cannot be renewed.
  r.post('/sign-out-others', async (req, res) => {
    const { keep_device_id } = z.object({ keep_device_id: z.string().uuid().optional() }).strict().parse(req.body ?? {});
    if (!deps.sessions) return res.status(501).json({ error: 'Signing out other devices needs SUPABASE_SERVICE_ROLE_KEY on the server.', code: 'sessions_unavailable' });
    await deps.sessions.signOutOthers(req.token!);
    let removed = 0;
    for (const d of await s(req).listDevices()) if (d.id !== keep_device_id) { if (await s(req).deleteDevice(d.id)) removed++; }
    await s(req).audit('device.sign_out_others', { removed });
    res.json({ ok: true, removed });
  });
  return r;
}
