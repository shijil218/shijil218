// Harness (not vitest): real Express app on in-memory stores. The model echoes the memory notes it was given,
// so a browser can prove memory reaches the model only when allowed. Run: npx tsx test/e2e-memory-server.ts
import { createApp } from '../src/app.js';
import { MemoryDb } from '../src/store/memory.js';
import { MemoryAiStore } from '../src/ai/store.js';
import type { AiProvider } from '../src/ai/types.js';

const model: AiProvider = {
  id: 'anthropic', label: 'Claude',
  async *stream(p) {
    const notes = (p.system ?? '').split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
    yield { type: 'text', text: notes.length ? `I know: ${notes.join(' | ')}` : 'I know nothing about you yet.' };
    yield { type: 'usage', input: 5, output: 5 };
  },
  listModels: async () => ['claude-x'],
};
const db = new MemoryDb(), ai = new MemoryAiStore();
await ai.saveSettings('u1', { provider: 'anthropic', model: 'claude-x', fallback: [] });
const app = createApp({
  config: { corsOrigins: ['http://localhost:5173'] },
  authenticate: async (t) => (t === 't' ? { id: 'u1', email: 'me@x.dev' } : null),
  storeFor: (_t, u) => db.forUser(u),
  sessions: { signOutOthers: async () => { console.log('signOutOthers called'); } },
  ai: { store: ai, registry: { anthropic: model, openai: model, gemini: model, custom: model }, env: { keys: { anthropic: 'k' }, defaultModels: { anthropic: 'claude-x' }, allowPrivateCustomUrls: false, encryptionSecret: 'a-long-server-secret' } },
});
app.listen(8787, () => console.log('harness on :8787'));
