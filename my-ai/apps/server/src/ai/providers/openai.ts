import { sseData } from '../sse.js';
import { AiError, type AiProvider, type AiProviderId, type Chunk, type Creds, type GenParams } from '../types.js';
import { ensureOk, type FetchFn } from './http.js';

const NON_CHAT = /(embed|whisper|tts|dall-e|moderation|image|transcribe|realtime|audio|davinci|babbage)/i;

/** OpenAI Chat Completions. Also serves any OpenAI-compatible endpoint (id 'custom') via baseUrl. */
export function openAiCompatible(id: AiProviderId, label: string, fetchFn: FetchFn = fetch): AiProvider {
  const official = id === 'openai';
  const base = (c: Creds) => (c.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const headers = (c: Creds) => ({ 'Content-Type': 'application/json', ...(c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {}) });
  return {
    id, label,
    async *stream(p: GenParams, creds: Creds, signal: AbortSignal): AsyncGenerator<Chunk> {
      const messages = [...(p.system ? [{ role: 'system', content: p.system }] : []), ...p.messages];
      const res = await ensureOk(await fetchFn(`${base(creds)}/chat/completions`, {
        method: 'POST', headers: headers(creds), signal,
        body: JSON.stringify({
          model: p.model, messages, stream: true, stream_options: { include_usage: true }, temperature: p.temperature,
          // Official reasoning-era models require max_completion_tokens; generic servers expect max_tokens.
          ...(official ? { max_completion_tokens: p.maxTokens } : { max_tokens: p.maxTokens }),
        }),
      }), label);
      if (!res.body) throw new AiError(502, `${label} returned no stream`);
      for await (const data of sseData(res.body)) {
        if (data === '[DONE]') break;
        let j: any; try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw new AiError(502, `${label}: ${String(j.error.message ?? 'stream error').slice(0, 200)}`);
        const text = j.choices?.[0]?.delta?.content;
        if (typeof text === 'string' && text) yield { type: 'text', text };
        if (j.usage) yield { type: 'usage', input: j.usage.prompt_tokens ?? 0, output: j.usage.completion_tokens ?? 0 };
      }
    },
    async listModels(creds, signal) {
      const res = await ensureOk(await fetchFn(`${base(creds)}/models`, { headers: headers(creds), signal }), label);
      const j = (await res.json()) as { data?: { id: string }[] };
      return (j.data ?? []).map((m) => m.id).filter((m) => !NON_CHAT.test(m)).sort();
    },
  };
}
