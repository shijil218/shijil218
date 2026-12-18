import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { AiError } from './types.js';

const keyOf = (secret: string) => createHash('sha256').update(secret).digest();

/** AES-256-GCM. Output: base64(iv[12] | tag[16] | ciphertext). */
export function encryptSecret(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
export function decryptSecret(enc: string, secret: string): string {
  const b = Buffer.from(enc, 'base64');
  const d = createDecipheriv('aes-256-gcm', keyOf(secret), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
export const keyHint = (k: string) => (k.length > 4 ? `…${k.slice(-4)}` : '…');

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const l = ip.toLowerCase();
  if (l.startsWith('::ffff:')) return isPrivateIp(l.slice(7));
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80');
}

/**
 * SSRF guard for user-supplied custom endpoints: https only, and the host must not resolve to a
 * private, loopback or link-local address (blocks cloud metadata, internal services).
 * `allowPrivate` (dev only, e.g. local Ollama) permits http and private hosts.
 */
export async function assertSafeBaseUrl(raw: string, allowPrivate = false, lookup: (h: string) => Promise<string[]> = async (h) => (await dns.lookup(h, { all: true })).map((r) => r.address)): Promise<string> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new AiError(400, 'Custom base URL is not a valid URL.', 'bad_url'); }
  if (u.username || u.password) throw new AiError(400, 'Custom base URL must not contain credentials.', 'bad_url');
  if (!allowPrivate) {
    if (u.protocol !== 'https:') throw new AiError(400, 'Custom base URL must use https.', 'bad_url');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const ips = net.isIP(host) ? [host] : await lookup(host).catch(() => { throw new AiError(400, 'Custom base URL host could not be resolved.', 'bad_url'); });
    if (ips.length === 0 || ips.some(isPrivateIp)) throw new AiError(400, 'Custom base URL must point to a public host.', 'bad_url');
  } else if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new AiError(400, 'Unsupported URL scheme.', 'bad_url');
  return raw.replace(/\/$/, '');
}
