// Test harness (not a vitest file): the REAL Express app on in-memory stores, with a slow scripted model,
// so a browser can exercise true SSE streaming, Stop and fallback. Run: npx tsx test/e2e-server.ts
import { createApp } from '../src/app.js';
import { MemoryDb } from '../src/store/memory.js';
import { MemoryAiStore } from '../src/ai/store.js';
import { AiError, type AiProvider } from '../src/ai/types.js';

const sleep = (ms: number, s: AbortSignal) => new Promise<void>((res, rej) => { const t = setTimeout(res, ms); s.addEventListener('abort', () => { clearTimeout(t); rej(new Error('aborted')); }); });
const model = (id: any, label: string): AiProvider => ({
  id, label,
  async *stream(p, _c, signal) {
    const last = p.messages.at(-1)!.content;
    if (id === 'anthropic' && last.includes('FAIL')) throw new AiError(502, 'primary model is down');
    const reply = `**${label}** says: ${last.includes('കോഡ്') ? 'ഇതാ ഒരു ഉദാഹരണം' : 'here is a streamed answer'}.\n\n\`\`\`js\nconsole.log("hello")\n\`\`\`\n` + 'word '.repeat(40);
    for (const w of reply.split(/(?<= )/)) { await sleep(60, signal); yield { type: 'text', text: w }; }
    yield { type: 'usage', input: 12, output: 50 };
  },
  listModels: async () => [`${id}-model-1`, `${id}-model-2`],
});
const db = new MemoryDb(), ai = new MemoryAiStore();
await ai.saveSettings('u1', { provider: 'anthropic', model: 'claude-x', fallback: [{ provider: 'openai', model: 'gpt-x' }] });
const app = createApp({
  config: { corsOrigins: ['http://localhost:5173'] },
  authenticate: async (t) => (t === 't' ? { id: 'u1', email: 'me@x.dev' } : null),
  storeFor: (_t, u) => db.forUser(u),
  ai: { store: ai, registry: { anthropic: model('anthropic', 'Claude'), openai: model('openai', 'GPT'), gemini: model('gemini', 'Gemini'), custom: model('custom', 'Custom') }, env: { keys: { anthropic: 'k', openai: 'k' }, defaultModels: { anthropic: 'claude-x', openai: 'gpt-x' }, allowPrivateCustomUrls: false, encryptionSecret: 'a-long-server-secret' } },
});
app.listen(8787, () => console.log('harness on :8787'));
