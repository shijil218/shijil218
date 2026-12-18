import { Router, type Request } from 'express';
import { z } from 'zod';

const uuid = z.string().uuid();
const title = z.string().trim().min(1).max(120);

const profilePatch = z
  .object({
    display_name: z.string().trim().max(80).nullable(),
    theme: z.enum(['system', 'light', 'dark']),
    chat_language: z.string().min(2).max(16),
    voice_input_language: z.string().min(2).max(16),
    speak_language: z.string().min(2).max(16),
    memory_enabled: z.boolean(),
    memory_auto_save: z.boolean(),
    private_mode: z.boolean(),
  })
  .partial()
  .strict();

const createConv = z.object({ title: title.optional(), is_private: z.boolean().optional() }).strict();
const renameConv = z.object({ title }).strict();
const newMessage = z.object({ content: z.string().trim().min(1).max(32000) }).strict();

const store = (req: Request) => req.store!;

export function apiRouter(): Router {
  const r = Router();

  r.get('/me', async (req, res) => {
    const profile = await store(req).getProfile();
    res.json({ user: req.user, profile });
  });

  r.patch('/me', async (req, res) => {
    const patch = profilePatch.parse(req.body);
    if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'No fields to update' });
    const profile = await store(req).updateProfile(patch);
    await store(req).audit('profile.update', { fields: Object.keys(patch) });
    res.json({ profile });
  });

  r.get('/conversations', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    res.json({ conversations: await store(req).listConversations(q || undefined) });
  });

  r.post('/conversations', async (req, res) => {
    const body = createConv.parse(req.body ?? {});
    res.status(201).json({ conversation: await store(req).createConversation(body) });
  });

  r.get('/conversations/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const conversation = await store(req).getConversation(id);
    if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
    res.json({ conversation, messages: await store(req).listMessages(id) });
  });

  r.patch('/conversations/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { title: t } = renameConv.parse(req.body);
    const conversation = await store(req).renameConversation(id, t);
    if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
    res.json({ conversation });
  });

  r.delete('/conversations/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const ok = await store(req).deleteConversation(id);
    if (!ok) return res.status(404).json({ error: 'Conversation not found' });
    await store(req).audit('conversation.delete', { id });
    res.status(204).end();
  });

  // Phase 1: persists the user's message. Phase 2 will extend this to stream the AI reply.
  r.post('/conversations/:id/messages', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { content } = newMessage.parse(req.body);
    const s = store(req);
    const conv = await s.getConversation(id);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    const message = await s.addMessage({ conversation_id: id, role: 'user', content });
    let conversation = conv;
    if (conv.title === 'New chat') {
      const auto = content.replace(/\s+/g, ' ').slice(0, 60);
      conversation = (await s.renameConversation(id, auto)) ?? conv;
    }
    res.status(201).json({ message, conversation });
  });

  return r;
}
