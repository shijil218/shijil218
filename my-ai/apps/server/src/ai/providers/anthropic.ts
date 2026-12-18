import { sseData } from '../sse.js';
import { AiError, type AiProvider, type Chunk, type Creds, type GenParams, type ChatMsg } from '../types.js';
import { ensureOk, type FetchFn } from './http.js';

const BASE = 'https://api.anthropic.com/v1';

/** Anthropic requires strictly alternating roles starting with "user": merge consecutive same-role turns. */
export function normalizeForAnthropic(msgs: ChatMsg[]): ChatMsg[] {
  const out: ChatMsg[] = [];
  for (const m of msgs) {
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += `\n\n${m.content}`;
    else out.push({ ...m });
  }
  while (out[0] && out[0].role !== 'user') out.shift();
  return out;
}

export function anthropic(fetchFn: FetchFn = fetch): AiProvider {
  const h = (c: Creds) => ({ 'x-api-key': c.apiKey, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' });
  return {
    id: 'anthropic', label: 'Anthropic Claude',
    async *stream(p: GenParams, creds: Creds, signal: AbortSignal): AsyncGenerator<Chunk> {
      const res = await ensureOk(await fetchFn(`${BASE}/messages`, {
        method: 'POST', headers: h(creds), signal,
        body: JSON.stringify({
          model: p.model, max_tokens: p.maxTokens, temperature: Math.min(1, Math.max(0, p.temperature)), stream: true,
          ...(p.system ? { system: p.system } : {}), messages: normalizeForAnthropic(p.messages),
        }),
      }), 'Anthropic');
      if (!res.body) throw new AiError(502, 'Anthropic returned no stream');
      let input = 0, output = 0;
      for await (const data of sseData(res.body)) {
        let j: any; try { j = JSON.parse(data); } catch { continue; }
        if (j.type === 'error') throw new AiError(502, `Anthropic: ${String(j.error?.message ?? 'stream error').slice(0, 200)}`);
        if (j.type === 'message_start') input = j.message?.usage?.input_tokens ?? 0;
        else if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta' && j.delta.text) yield { type: 'text', text: j.delta.text };
        else if (j.type === 'message_delta') output = j.usage?.output_tokens ?? output;
        else if (j.type === 'message_stop') break;
      }
      yield { type: 'usage', input, output };
    },
    async listModels(creds, signal) {
      const res = await ensureOk(await fetchFn(`${BASE}/models?limit=100`, { headers: h(creds), signal }), 'Anthropic');
      return ((await res.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? [];
    },
  };
}
