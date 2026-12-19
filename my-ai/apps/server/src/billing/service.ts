import { createClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';
import { FALLBACK_FREE, QuotaError, type Counters, type LimitKey, type PlanRow, type Standing } from './types.js';

export const startOfDayUtc = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
export const startOfMonthUtc = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();

/** Backend-only (service role). Reads plan + subscription and measures usage. */
export interface BillingStore {
  getPlanFor(uid: string): Promise<{ plan: PlanRow; status: string; current_period_end: string | null }>;
  listPlans(): Promise<PlanRow[]>;
  counters(uid: string): Promise<Counters>;
}

const COLS = 'id,name,daily_messages,monthly_tokens,monthly_tts_chars,max_voice_clones';
const fail = (e: { message: string } | null, w: string): never => { throw new Error(`${w}: ${e?.message ?? 'unknown'}`); };
const num = (v: unknown) => (v == null ? null : Number(v));
const plan = (p: any): PlanRow => ({ id: p.id, name: p.name, daily_messages: num(p.daily_messages), monthly_tokens: num(p.monthly_tokens), monthly_tts_chars: num(p.monthly_tts_chars), max_voice_clones: num(p.max_voice_clones) });

export function supabaseBillingStore(cfg: Config): BillingStore | null {
  if (!cfg.voice.serviceRoleKey) return null;
  const db = createClient(cfg.supabaseUrl, cfg.voice.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const listPlans = async () => {
    const { data, error } = await db.from('plans').select(COLS).order('sort_order');
    if (error) fail(error, 'listPlans');
    return (data ?? []).map(plan);
  };
  return {
    listPlans,
    async getPlanFor(uid) {
      const { data: sub, error } = await db.from('subscriptions').select('plan_id,status,current_period_end').eq('user_id', uid).maybeSingle();
      if (error) fail(error, 'getSubscription');
      const plans = await listPlans();
      const free = plans.find((p) => p.id === 'free') ?? FALLBACK_FREE;
      // Only an active (or still-in-period past_due) subscription grants its plan; anything else falls back to Free.
      const live = sub && sub.status !== 'canceled' && (!sub.current_period_end || new Date(sub.current_period_end) > new Date());
      const chosen = live ? plans.find((p) => p.id === sub.plan_id) : undefined;
      return { plan: chosen ?? free, status: sub?.status ?? 'free', current_period_end: sub?.current_period_end ?? null };
    },
    async counters(uid) {
      const day = startOfDayUtc(), month = startOfMonthUtc();
      const [msgs, toks, tts, clones] = await Promise.all([
        db.from('usage_logs').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('byok', false).in('status', ['ok', 'aborted']).gte('created_at', day),
        db.from('usage_logs').select('tokens_in,tokens_out').eq('user_id', uid).eq('byok', false).gte('created_at', month).limit(50_000),
        db.from('voice_generation_history').select('characters').eq('user_id', uid).gte('created_at', month).limit(50_000),
        db.from('voice_profiles').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('voice_type', 'cloned'),
      ]);
      for (const [r, w] of [[msgs, 'messages'], [toks, 'tokens'], [tts, 'tts'], [clones, 'clones']] as const) if (r.error) fail(r.error, `counters.${w}`);
      return {
        messages_today: msgs.count ?? 0,
        tokens_month: (toks.data ?? []).reduce((n, r: any) => n + r.tokens_in + r.tokens_out, 0),
        tts_chars_month: (tts.data ?? []).reduce((n, r: any) => n + r.characters, 0),
        voice_clones: clones.count ?? 0,
      };
    },
  };
}

export class MemoryBillingStore implements BillingStore {
  plans: PlanRow[] = [FALLBACK_FREE, { id: 'pro', name: 'Pro', daily_messages: 1000, monthly_tokens: 5_000_000, monthly_tts_chars: 500_000, max_voice_clones: 5 }];
  subs = new Map<string, { plan_id: string; status: string; current_period_end: string | null }>();
  counts = new Map<string, Partial<Counters>>();
  fail = false;
  async listPlans() { return this.plans; }
  async getPlanFor(uid: string) {
    if (this.fail) throw new Error('db down');
    const s = this.subs.get(uid);
    const live = s && s.status !== 'canceled' && (!s.current_period_end || new Date(s.current_period_end) > new Date());
    return { plan: (live && this.plans.find((p) => p.id === s.plan_id)) || this.plans[0]!, status: s?.status ?? 'free', current_period_end: s?.current_period_end ?? null };
  }
  async counters(uid: string) { return { messages_today: 0, tokens_month: 0, tts_chars_month: 0, voice_clones: 0, ...this.counts.get(uid) }; }
}

const LIMITS: [LimitKey, keyof Counters][] = [['daily_messages', 'messages_today'], ['monthly_tokens', 'tokens_month'], ['monthly_tts_chars', 'tts_chars_month'], ['max_voice_clones', 'voice_clones']];

export class Billing {
  constructor(readonly store: BillingStore, readonly enabled: boolean) {}

  async standing(uid: string): Promise<Standing> {
    const [p, counters] = await Promise.all([this.store.getPlanFor(uid), this.store.counters(uid)]);
    return { ...p, counters };
  }

  /** Throws QuotaError when `keys` are already at their limit (+`extra` about to be consumed). Fails OPEN if billing data is unreachable. */
  async check(uid: string, keys: LimitKey[], extra: Partial<Counters> = {}): Promise<void> {
    if (!this.enabled) return;
    let s: Standing;
    try { s = await this.standing(uid); } catch (e) { console.error('billing unavailable (allowing):', (e as Error).message); return; }
    for (const [k, c] of LIMITS) {
      if (!keys.includes(k)) continue;
      const max = s.plan[k];
      if (max == null) continue;
      const used = s.counters[c];
      const after = used + (extra[c] ?? 0);
      // Counting limits block once reached; the clone cap blocks when one more would exceed it.
      if (k === 'max_voice_clones' ? after >= max + 0 && used >= max : used >= max || after > max) throw new QuotaError(k, used, max, s.plan.name);
    }
  }
}
