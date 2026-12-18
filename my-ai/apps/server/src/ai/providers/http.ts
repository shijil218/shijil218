import { AiError } from '../types.js';

export type FetchFn = typeof fetch;

/** Safe provider errors: never include request headers or keys. */
export async function ensureOk(res: Response, who: string): Promise<Response> {
  if (res.ok) return res;
  let detail = '';
  try { const t = await res.text(); try { const j = JSON.parse(t); detail = j?.error?.message ?? j?.message ?? t; } catch { detail = t; } } catch { /* ignore */ }
  detail = String(detail).slice(0, 300);
  if (res.status === 401 || res.status === 403) throw new AiError(502, `${who} rejected the API key. Check it in AI Settings.`, 'ai_auth');
  if (res.status === 429) throw new AiError(429, `${who} rate limit or quota reached.`, 'ai_quota');
  if (res.status === 404) throw new AiError(400, `${who}: model or endpoint not found. ${detail}`.trim(), 'ai_model');
  throw new AiError(res.status >= 500 ? 502 : 400, `${who} error (${res.status}). ${detail}`.trim());
}
