import { Router, type Request } from 'express';
import { z } from 'zod';
import { sensitiveReason, norm } from './logic.js';
import { MEMORY_CATEGORIES, MEMORY_LIMIT } from './types.js';

const content = z.string().trim().min(1).max(500);
const category = z.enum(MEMORY_CATEGORIES);
const createBody = z.object({ content, category: category.optional(), pinned: z.boolean().optional(), source: z.enum(['user', 'chat_message']).default('user'), source_conversation_id: z.string().uuid().optional() }).strict();
const patchBody = z.object({ content: content.optional(), category: category.optional(), pinned: z.boolean().optional() }).strict();
const id = z.string().uuid();

/** Memory CRUD. User-scoped store (RLS): users only ever see and change their own notes. */
export function memoryRouter(): Router {
  const r = Router();
  const s = (req: Request) => req.store!;
  const blocked = (res: import('express').Response, why: string) =>
    res.status(422).json({ error: `That looks like ${why}. MY AI won't store secrets — keep those in a password manager.`, code: 'sensitive_content' });

  r.get('/', async (req, res) => {
    const [memories, profile] = await Promise.all([s(req).listMemories(), s(req).getProfile()]);
    res.json({ memories, enabled: profile?.memory_enabled ?? true, auto_save: profile?.memory_auto_save ?? true, limit: MEMORY_LIMIT });
  });

  r.post('/', async (req, res) => {
    const b = createBody.parse(req.body);
    const why = sensitiveReason(b.content); if (why) return blocked(res, why);
    const existing = await s(req).listMemories();
    if (existing.length >= MEMORY_LIMIT) return res.status(409).json({ error: `Memory is full (${MEMORY_LIMIT}). Delete something first.`, code: 'memory_full' });
    const dup = existing.find((m) => norm(m.content) === norm(b.content));
    if (dup) return res.status(200).json({ memory: dup, duplicate: true });
    const memory = await s(req).createMemory(b);
    await s(req).audit('memory.create', { source: b.source });
    res.status(201).json({ memory });
  });

  r.patch('/:id', async (req, res) => {
    const mid = id.parse(req.params.id); const b = patchBody.parse(req.body);
    if (Object.keys(b).length === 0) return res.status(400).json({ error: 'No fields to update' });
    if (b.content) { const why = sensitiveReason(b.content); if (why) return blocked(res, why); }
    const memory = await s(req).updateMemory(mid, b);
    if (!memory) return res.status(404).json({ error: 'Memory not found' });
    await s(req).audit('memory.update', {});
    res.json({ memory });
  });

  r.get('/export', async (req, res) => {
    const memories = await s(req).listMemories();
    res.set({ 'Content-Disposition': 'attachment; filename="my-ai-memory.json"', 'Cache-Control': 'no-store' });
    res.json({ exported_at: new Date().toISOString(), memories });
  });

  r.delete('/:id', async (req, res) => {
    const ok = await s(req).deleteMemory(id.parse(req.params.id));
    if (!ok) return res.status(404).json({ error: 'Memory not found' });
    await s(req).audit('memory.delete', {});
    res.status(204).end();
  });

  r.delete('/', async (req, res) => {
    if (req.query.confirm !== 'all') return res.status(400).json({ error: 'Add ?confirm=all to delete every memory.' });
    const deleted = await s(req).deleteAllMemories();
    await s(req).audit('memory.delete_all', { deleted });
    res.json({ deleted });
  });
  return r;
}
