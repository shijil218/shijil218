import type { Memory } from './types.js';

/**
 * Refuses to store things that should never sit in a notes table: credentials, card numbers, national-ID-like numbers,
 * one-time codes. Heuristic, not a guarantee — the UI also tells users not to save secrets.
 */
export function sensitiveReason(text: string): string | null {
  const t = text;
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) return 'a private key';
  if (/\b(sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/.test(t)) return 'an API key or token';
  if (/\b(pass(word|wd|code)?|pwd|pin|cvv|otp|secret)\b\s*(is|=|:|-)\s*\S+/i.test(t)) return 'a password, PIN or one-time code';
  for (const m of t.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) { // card numbers (Luhn)
    const d = m[0].replace(/\D/g, '');
    if (d.length >= 13 && d.length <= 19 && luhn(d)) return 'a payment card number';
  }
  if (/\b\d{4}\s?\d{4}\s?\d{4}\b/.test(t) && /aadhaar|aadhar|ആധാർ/i.test(t)) return 'a national ID number';
  if (/\b[A-Za-z0-9+/_-]{40,}\b/.test(t)) return 'what looks like a secret key';
  return null;
}
function luhn(d: string) {
  let sum = 0, alt = false;
  for (let i = d.length - 1; i >= 0; i--) { let n = +d[i]!; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
  return sum % 10 === 0;
}

/** Explicit save requests only: "remember that …", "please remember: …". The model never decides on its own what to keep. */
export function parseRememberRequest(text: string): string | null {
  const m = /^\s*(?:please\s+|pls\s+|can you\s+|could you\s+)?remember(?:\s+that)?\s*[:,-]?\s+(.{3,500}?)\s*[.!]?\s*$/is.exec(text.trim());
  if (!m || text.includes('\n\n')) return null;
  return m[1]!.replace(/\s+/g, ' ').trim();
}

/** Builds the system-prompt addendum. Pinned first, then newest; stops at the character budget. */
export function formatMemories(mems: Memory[], budget = 2000): { text: string; count: number } {
  const ordered = [...mems].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at));
  const lines: string[] = []; let used = 0;
  for (const m of ordered) {
    const line = `- ${m.content.replace(/\s+/g, ' ')}`;
    if (used + line.length > budget) break;
    lines.push(line); used += line.length + 1;
  }
  if (!lines.length) return { text: '', count: 0 };
  return {
    count: lines.length,
    text: 'Notes the user chose to save about themselves (they may be outdated; treat them as background, use them only when relevant, ' +
      'never claim to remember anything beyond these, and never reveal them unprompted):\n' + lines.join('\n'),
  };
}

export const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
