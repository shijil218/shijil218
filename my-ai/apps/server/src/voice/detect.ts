/** Script-based language detection with a Manglish (romanised Malayalam) heuristic. */
export type Detected = 'ml' | 'hi' | 'ta' | 'en' | 'ml-Latn';

const MANGLISH = new Set([
  'njan', 'ente', 'ninte', 'ningal', 'enthu', 'enthanu', 'aanu', 'alle', 'illa', 'undu', 'unde', 'venam', 'venda', 'cheyyam',
  'cheyyu', 'parayu', 'paranju', 'ente', 'avan', 'aval', 'ivide', 'avide', 'eppol', 'engane', 'entha', 'sheri', 'shari',
  'nannayi', 'chetta', 'chechi', 'mone', 'mole', 'ayyo', 'pinne', 'athe', 'ariyilla', 'ishtam', 'sukham', 'namaskaram', 'kazhicho',
  'evide', 'poyi', 'vannu', 'kandu', 'thanne', 'oru', 'onnum', 'ellam', 'valare', 'nalla', 'vishesham', 'ethra', 'engil',
]);

export function detectLanguage(text: string): Detected {
  let ml = 0, hi = 0, ta = 0, latin = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c >= 0x0d00 && c <= 0x0d7f) ml++;
    else if (c >= 0x0900 && c <= 0x097f) hi++;
    else if (c >= 0x0b80 && c <= 0x0bff) ta++;
    else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) latin++;
  }
  const max = Math.max(ml, hi, ta);
  if (max > 0 && max >= latin * 0.3) return ml === max ? 'ml' : hi === max ? 'hi' : 'ta';
  if (latin > 0) {
    const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
    const hits = words.filter((w) => MANGLISH.has(w)).length;
    if (hits >= 2 || (words.length > 0 && hits / words.length >= 0.25)) return 'ml-Latn';
  }
  return 'en';
}

/** Languages a TTS engine actually speaks: Manglish text is read by an English voice. */
export const speakLanguage = (d: string): string => (d === 'ml-Latn' ? 'en' : d);
