import { ProviderError } from '../types.js';

export type FetchFn = typeof fetch;

/** Maps provider HTTP failures to safe errors. Never echoes request headers (they hold API keys). */
export async function ensureOk(res: Response, who: string): Promise<Response> {
  if (res.ok) return res;
  let detail = '';
  try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
  const status = res.status === 401 || res.status === 403 ? 502 : res.status === 429 ? 429 : res.status >= 500 ? 502 : 400;
  const msg =
    res.status === 401 || res.status === 403 ? `${who} rejected the server's credentials. Check the API key and plan.`
    : res.status === 429 ? `${who} rate limit or quota reached. Try again later.`
    : `${who} request failed (${res.status}). ${detail}`.trim();
  throw new ProviderError(status, msg, res.status === 429 ? 'provider_quota' : 'provider_error');
}

export function noKey(who: string): never {
  throw new ProviderError(503, `${who} is not configured on the server.`, 'provider_not_configured');
}
