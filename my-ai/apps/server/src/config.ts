import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().default(8787),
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
  return {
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
