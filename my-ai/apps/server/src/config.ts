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
});

export type Config = {
  port: number;
  supabaseUrl: string;
  supabaseAnonKey: string;
  corsOrigins: string[];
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
    voice: { serviceRoleKey: e.SUPABASE_SERVICE_ROLE_KEY || undefined, elevenlabsKey: e.ELEVENLABS_API_KEY || undefined, elevenlabsModel: e.ELEVENLABS_MODEL_ID || undefined, openaiKey: e.OPENAI_API_KEY || undefined, googleKey: e.GOOGLE_TTS_API_KEY || undefined },
  };
}
