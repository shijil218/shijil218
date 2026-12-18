// Harness (not vitest): real Express app + in-memory stores, a scripted model, scripted STT and a fake TTS that returns
// a real WAV, so a browser with a fake microphone can drive the whole live-conversation loop. Run: npx tsx test/e2e-conversation-server.ts
import { createApp } from '../src/app.js';
import { MemoryDb } from '../src/store/memory.js';
import { MemoryAiStore } from '../src/ai/store.js';
import { MemoryVoiceStore } from '../src/voice/store.js';
import type { AiProvider } from '../src/ai/types.js';
import type { Registry } from '../src/voice/engine.js';
import type { SttProvider } from '../src/voice/stt/types.js';

const sleep = (ms: number, s: AbortSignal) => new Promise<void>((res, rej) => { const t = setTimeout(res, ms); s.addEventListener('abort', () => { clearTimeout(t); rej(new Error('aborted')); }); });
const model: AiProvider = {
  id: 'anthropic', label: 'Claude',
  async *stream(p, _c, signal) {
    const last = p.messages.at(-1)!.content;
    for (const w of `Claude heard: ${last}. `.concat('and here is a slightly longer answer. '.repeat(3)).split(/(?<= )/)) { await sleep(40, signal); yield { type: 'text', text: w }; }
    yield { type: 'usage', input: 5, output: 20 };
  },
  listModels: async () => ['claude-x'],
};

function wav(seconds: number): Uint8Array { // quiet 220Hz tone; a real, playable file
  const rate = 8000, n = Math.floor(rate * seconds), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 3000), 44 + i * 2);
  return new Uint8Array(b);
}
const ttsSeconds = Number(process.env.TTS_SECONDS ?? 2);
const tts = {
  id: 'openai', configured: true, capabilities: { clone: false, pitch: false, streaming: false, speed: [0.7, 1.2] }, languageSupport: { en: 'native' },
  listVoices: async () => [{ provider: 'openai', id: 'nova', name: 'Nova', gender: 'female', languages: [] }],
  synthesize: async () => ({ body: wav(ttsSeconds), contentType: 'audio/wav' }),
} as never;

let n = 0;
const stt: SttProvider = {
  id: 'openai', configured: true, languageSupport: { en: 'native' },
  async transcribe({ audio }) { n++; console.log(`STT call ${n}: ${audio.length} bytes`); await new Promise((r) => setTimeout(r, 150)); return { text: `utterance number ${n}`, language: 'en' }; },
};

const db = new MemoryDb(), ai = new MemoryAiStore();
await ai.saveSettings('u1', { provider: 'anthropic', model: 'claude-x', fallback: [] });
const vstore = new MemoryVoiceStore();
if (process.env.PTT) await vstore.savePrefs('u1', { push_to_talk: true });
const app = createApp({
  config: { corsOrigins: ['http://localhost:5173'] },
  authenticate: async (t) => (t === 't' ? { id: 'u1', email: 'me@x.dev' } : null),
  storeFor: (_t, u) => db.forUser(u),
  ai: { store: ai, registry: { anthropic: model, openai: model, gemini: model, custom: model }, env: { keys: { anthropic: 'k' }, defaultModels: { anthropic: 'claude-x' }, allowPrivateCustomUrls: false, encryptionSecret: 'a-long-server-secret' } },
  voice: { store: vstore, registry: new Map([['openai', tts]]) as Registry, stt: new Map([['openai', stt]]) },
});
app.listen(8787, () => console.log('harness on :8787'));
