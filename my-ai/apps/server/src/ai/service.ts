import { assertSafeBaseUrl, decryptSecret } from './crypto.js';
import type { AiStore } from './store.js';
import { AI_PROVIDER_IDS, AiError, type AiProvider, type AiProviderId, type AiSettings, type ChatMsg, type Creds } from './types.js';
import type { Config } from '../config.js';

export type AiRegistry = Record<AiProviderId, AiProvider>;
export type AiEnv = Config['ai'];

export const DEFAULT_SYSTEM_PROMPT =
  'You are MY AI, a warm, concise personal assistant. Reply in the language the user writes in — including Malayalam, ' +
  'Manglish (Malayalam in English letters), Hindi and Tamil — unless asked otherwise. Use Markdown for code and structure. ' +
  'If you are unsure, say so instead of guessing.';

export type Resolved = { creds: Creds; source: 'user' | 'env' };

/** Per-user encrypted key first, server environment second. Plaintext keys exist only inside this call. */
export async function resolveCreds(uid: string, provider: AiProviderId, env: AiEnv, store: AiStore): Promise<Resolved | null> {
  const row = (await store.listKeys(uid)).find((k) => k.provider === provider);
  const userKey = row?.encrypted_key && env.encryptionSecret ? decryptSecret(row.encrypted_key, env.encryptionSecret) : null;
  const apiKey = userKey ?? env.keys[provider] ?? '';
  if (provider === 'custom') {
    const baseUrl = row?.base_url ?? env.customBaseUrl;
    if (!baseUrl) return null;
    return { creds: { apiKey, baseUrl: await assertSafeBaseUrl(baseUrl, env.allowPrivateCustomUrls) }, source: userKey || row?.base_url ? 'user' : 'env' };
  }
  return apiKey ? { creds: { apiKey }, source: userKey ? 'user' : 'env' } : null;
}

export type Plan = { provider: AiProvider; model: string; creds: Creds };

/** Ordered attempt list: requested/primary first, then configured fallbacks. Only providers with credentials and a model. */
export async function planProviders(a: { uid: string; settings: AiSettings; env: AiEnv; store: AiStore; registry: AiRegistry; override?: { provider?: AiProviderId; model?: string } }): Promise<Plan[]> {
  const wanted: { provider: AiProviderId; model: string | undefined }[] = [];
  const primary = a.override?.provider ?? a.settings.provider;
  if (primary) wanted.push({ provider: primary, model: a.override?.model ?? (primary === a.settings.provider ? a.settings.model ?? undefined : undefined) ?? a.env.defaultModels[primary] });
  for (const f of a.settings.fallback) wanted.push({ provider: f.provider, model: f.model });
  if (wanted.length === 0) for (const p of AI_PROVIDER_IDS) wanted.push({ provider: p, model: a.env.defaultModels[p] }); // nothing chosen yet: any configured default
  const plans: Plan[] = [];
  const seen = new Set<string>();
  for (const w of wanted) {
    if (!w.model || seen.has(w.provider)) continue;
    const r = await resolveCreds(a.uid, w.provider, a.env, a.store).catch(() => null);
    if (!r) continue;
    seen.add(w.provider);
    plans.push({ provider: a.registry[w.provider], model: w.model, creds: r.creds });
  }
  if (plans.length === 0) throw new AiError(503, 'No AI provider is ready. Add an API key and choose a model in AI Settings (or set server keys).', 'no_ai_provider');
  return plans;
}

/** Keeps the newest messages that fit a character budget (~4 chars/token). The latest message is always kept. */
export function buildContext(history: { role: string; content: string }[], budgetChars = 48_000): ChatMsg[] {
  const msgs = history.filter((m) => m.role === 'user' || m.role === 'assistant') as ChatMsg[];
  const out: ChatMsg[] = [];
  let used = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i]!;
    if (out.length > 0 && used + m.content.length > budgetChars) break;
    out.push(m); used += m.content.length;
  }
  return out.reverse();
}

export const estimateTokens = (chars: number) => Math.ceil(chars / 4);
