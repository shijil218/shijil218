export type AiProviderId = 'openai' | 'anthropic' | 'gemini' | 'custom';
export const AI_PROVIDER_IDS: AiProviderId[] = ['openai', 'anthropic', 'gemini', 'custom'];

export type ChatMsg = { role: 'user' | 'assistant'; content: string };
export type GenParams = { model: string; messages: ChatMsg[]; system?: string; temperature: number; maxTokens: number };
export type Creds = { apiKey: string; baseUrl?: string };
export type Chunk = { type: 'text'; text: string } | { type: 'usage'; input: number; output: number };

export interface AiProvider {
  id: AiProviderId;
  label: string;
  stream(p: GenParams, creds: Creds, signal: AbortSignal): AsyncGenerator<Chunk>;
  listModels(creds: Creds, signal?: AbortSignal): Promise<string[]>;
}

export class AiError extends Error {
  constructor(public status: number, message: string, public code = 'ai_error') { super(message); }
}

export type AiSettings = {
  provider: AiProviderId | null; model: string | null; temperature: number; max_tokens: number;
  system_prompt: string | null; fallback: { provider: AiProviderId; model: string }[];
};
export const DEFAULT_AI_SETTINGS: AiSettings = { provider: null, model: null, temperature: 0.7, max_tokens: 2048, system_prompt: null, fallback: [] };

export type UsageRow = {
  conversation_id: string | null; provider: string; model: string; tokens_in: number; tokens_out: number;
  estimated: boolean; latency_ms: number; status: 'ok' | 'error' | 'aborted'; error?: string | null;
};
