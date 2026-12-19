export type PlanRow = {
  id: string; name: string;
  daily_messages: number | null; monthly_tokens: number | null; monthly_tts_chars: number | null; max_voice_clones: number | null;
};
export type Counters = { messages_today: number; tokens_month: number; tts_chars_month: number; voice_clones: number };
export type LimitKey = 'daily_messages' | 'monthly_tokens' | 'monthly_tts_chars' | 'max_voice_clones';
export type Standing = { plan: PlanRow; status: string; current_period_end: string | null; counters: Counters };

export const FALLBACK_FREE: PlanRow = { id: 'free', name: 'Free', daily_messages: 30, monthly_tokens: 200_000, monthly_tts_chars: 20_000, max_voice_clones: 1 };

export class QuotaError extends Error {
  status = 429; code = 'quota_exceeded';
  constructor(public limit: LimitKey, public used: number, public max: number, public plan: string) {
    super(MESSAGES[limit](max, plan));
  }
}
const MESSAGES: Record<LimitKey, (n: number, p: string) => string> = {
  daily_messages: (n, p) => `You have used all ${n} messages for today on the ${p} plan. It resets at 00:00 UTC — or add your own API key in AI Settings to keep chatting.`,
  monthly_tokens: (n, p) => `You have used this month's ${n.toLocaleString('en-US')} tokens on the ${p} plan. It resets on the 1st (UTC) — or add your own API key in AI Settings.`,
  monthly_tts_chars: (n, p) => `You have used this month's ${n.toLocaleString('en-US')} voice characters on the ${p} plan.`,
  max_voice_clones: (n, p) => `The ${p} plan allows ${n} cloned voice${n === 1 ? '' : 's'}. Delete one or upgrade.`,
};
