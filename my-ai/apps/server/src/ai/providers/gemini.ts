import { sseData } from '../sse.js';
import { AiError, type AiProvider, type Chunk, type Creds, type GenParams } from '../types.js';
import { ensureOk, type FetchFn } from './http.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

export function gemini(fetchFn: FetchFn = fetch): AiProvider {
  const h = (c: Creds) => ({ 'x-goog-api-key': c.apiKey, 'Content-Type': 'application/json' });
  return {
    id: 'gemini', label: 'Google Gemini',
    async *stream(p: GenParams, creds: Creds, signal: AbortSignal): AsyncGenerator<Chunk> {
      const model = p.model.replace(/^models\//, '');
      const res = await ensureOk(await fetchFn(`${BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
        method: 'POST', headers: h(creds), signal,
        body: JSON.stringify({
          contents: p.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          ...(p.system ? { systemInstruction: { parts: [{ text: p.system }] } } : {}),
          generationConfig: { temperature: Math.min(2, Math.max(0, p.temperature)), maxOutputTokens: p.maxTokens },
        }),
      }), 'Gemini');
      if (!res.body) throw new AiError(502, 'Gemini returned no stream');
      let input = 0, output = 0;
      for await (const data of sseData(res.body)) {
        let j: any; try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw new AiError(502, `Gemini: ${String(j.error.message ?? 'stream error').slice(0, 200)}`);
        if (j.promptFeedback?.blockReason) throw new AiError(422, `Gemini blocked the prompt (${j.promptFeedback.blockReason}).`, 'ai_blocked');
        for (const part of j.candidates?.[0]?.content?.parts ?? []) if (typeof part.text === 'string' && part.text) yield { type: 'text', text: part.text };
        if (j.usageMetadata) { input = j.usageMetadata.promptTokenCount ?? input; output = j.usageMetadata.candidatesTokenCount ?? output; }
      }
      yield { type: 'usage', input, output };
    },
    async listModels(creds, signal) {
      const res = await ensureOk(await fetchFn(`${BASE}/models?pageSize=100`, { headers: h(creds), signal }), 'Gemini');
      const j = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
      return (j.models ?? []).filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
    },
  };
}
