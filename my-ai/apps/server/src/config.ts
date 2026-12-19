import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().default(8787),
  // Number of reverse-proxy hops in front of the server (nginx/Render/Fly = 1). 0 = none. Needed for correct client IPs in rate limits.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_MODEL_ID: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  GOOGLE_TTS_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  CUSTOM_AI_BASE_URL: z.string().optional(),
  CUSTOM_AI_API_KEY: z.string().optional(),
  OPENAI_DEFAULT_MODEL: z.string().optional(),
  ANTHROPIC_DEFAULT_MODEL: z.string().default('claude-sonnet-5-5'),
  GEMINI_DEFAULT_MODEL: z.string().optional(),
  CUSTOM_AI_DEFAULT_MODEL: z.string().optional(),
  AI_KEY_ENCRYPTION_SECRET: z.string().min(16).optional(),
  ALLOW_PRIVATE_CUSTOM_URLS: z.enum(['true', 'false']).default('false'),
});

export type Config = {
  production: boolean;
  trustProxy: number;
  logRequests: boolean;
  port: number;
  supabaseUrl: string;
  supabaseAnonKey: string;
  corsOrigins: string[];
  ai: { keys: Partial<Record<'openai' | 'anthropic' | 'gemini' | 'custom', string>>; customBaseUrl?: string; defaultModels: Partial<Record<'openai' | 'anthropic' | 'gemini' | 'custom', string>>; encryptionSecret?: string; allowPrivateCustomUrls: boolean };
  voice: { serviceRoleKey?: string; elevenlabsKey?: string; elevenlabsModel?: string; openaiKey?: string; googleKey?: string };
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid server configuration (${missing}). See apps/server/.env.example`);
  }
  const e = parsed.data;
  const production = e.NODE_ENV === 'production';
  if (production) {
    const problems: string[] = [];
    const origins = e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
    if (e.CORS_ORIGINS === 'http://localhost:5173' || origins.length === 0) problems.push('CORS_ORIGINS must list your real web origin(s) (comma-separated), not the localhost default');
    if (origins.some((o) => o === '*' || !/^https?:\/\//.test(o))) problems.push('CORS_ORIGINS entries must be full origins like https://app.example.com');
    if (origins.some((o) => /^http:\/\/(?!localhost|127\.0\.0\.1)/.test(o))) problems.push('CORS_ORIGINS must use https:// in production');
    if (!/^https:\/\//.test(e.SUPABASE_URL)) problems.push('SUPABASE_URL must be https:// in production');
    if (e.SUPABASE_SERVICE_ROLE_KEY && !e.AI_KEY_ENCRYPTION_SECRET) problems.push('AI_KEY_ENCRYPTION_SECRET (≥16 random chars) is required so users\' saved API keys are encrypted');
    if (e.ALLOW_PRIVATE_CUSTOM_URLS === 'true') problems.push('ALLOW_PRIVATE_CUSTOM_URLS=true is unsafe in production (SSRF)');
    if (problems.length) throw new Error(`Refusing to start in production:\n - ${problems.join('\n - ')}`);
  }
  return {
    production, trustProxy: e.TRUST_PROXY, logRequests: production,
    port: e.PORT,
    supabaseUrl: e.SUPABASE_URL,
    supabaseAnonKey: e.SUPABASE_ANON_KEY,
    corsOrigins: e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    ai: {
      keys: { openai: e.OPENAI_API_KEY || undefined, anthropic: e.ANTHROPIC_API_KEY || undefined, gemini: e.GEMINI_API_KEY || undefined, custom: e.CUSTOM_AI_API_KEY || undefined },
      customBaseUrl: e.CUSTOM_AI_BASE_URL || undefined,
      defaultModels: { openai: e.OPENAI_DEFAULT_MODEL || undefined, anthropic: e.ANTHROPIC_DEFAULT_MODEL, gemini: e.GEMINI_DEFAULT_MODEL || undefined, custom: e.CUSTOM_AI_DEFAULT_MODEL || undefined },
      encryptionSecret: e.AI_KEY_ENCRYPTION_SECRET || undefined,
      allowPrivateCustomUrls: e.ALLOW_PRIVATE_CUSTOM_URLS === 'true',
    },
    voice: { serviceRoleKey: e.SUPABASE_SERVICE_ROLE_KEY || undefined, elevenlabsKey: e.ELEVENLABS_API_KEY || undefined, elevenlabsModel: e.ELEVENLABS_MODEL_ID || undefined, openaiKey: e.OPENAI_API_KEY || undefined, googleKey: e.GOOGLE_TTS_API_KEY || undefined },
  };
}
