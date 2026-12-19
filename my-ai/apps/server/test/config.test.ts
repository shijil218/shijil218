import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/config.js';

const base = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon' };
describe('production config checks', () => {
  const prod = (o: Record<string, string> = {}) => () => loadConfig({ ...base, NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example.com', ...o } as never);
  it('accepts a sane production config', () => { expect(prod()().production).toBe(true); expect(prod()().logRequests).toBe(true); });
  it('rejects the localhost CORS default, wildcards and plain http', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' } as never)).toThrow(/CORS_ORIGINS/);
    expect(prod({ CORS_ORIGINS: '*' })).toThrow(/full origins/);
    expect(prod({ CORS_ORIGINS: 'http://app.example.com' })).toThrow(/https/);
  });
  it('requires https Supabase, an encryption secret with the service role, and no private custom URLs', () => {
    expect(prod({ SUPABASE_URL: 'http://x.supabase.co' })).toThrow(/SUPABASE_URL/);
    expect(prod({ SUPABASE_SERVICE_ROLE_KEY: 'srk' })).toThrow(/AI_KEY_ENCRYPTION_SECRET/);
    expect(prod({ SUPABASE_SERVICE_ROLE_KEY: 'srk', AI_KEY_ENCRYPTION_SECRET: 'x'.repeat(24) })().ai.encryptionSecret).toBeTruthy();
    expect(prod({ ALLOW_PRIVATE_CUSTOM_URLS: 'true' })).toThrow(/SSRF/);
  });
  it('lists every problem at once and never echoes secret values', () => {
    try { prod({ CORS_ORIGINS: '*', SUPABASE_SERVICE_ROLE_KEY: 'super-secret-srk', SUPABASE_URL: 'http://x' })(); } catch (e) { const m = (e as Error).message; expect(m).toMatch(/CORS_ORIGINS/); expect(m).toMatch(/SUPABASE_URL/); expect(m).not.toMatch(/super-secret-srk/); return; }
    throw new Error('should have thrown');
  });
  it('development stays permissive', () => { const c = loadConfig({ ...base } as never); expect(c.production).toBe(false); expect(c.corsOrigins).toEqual(['http://localhost:5173']); });
});
