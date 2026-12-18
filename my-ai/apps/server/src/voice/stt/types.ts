import type { ProviderId, SupportLevel } from '../types.js';

export type Transcript = { text: string; language: string | null };
export type SttRequest = { audio: Buffer; mime: string; ext: string; language?: string };

export interface SttProvider {
  id: ProviderId;
  configured: boolean;
  languageSupport: Record<string, SupportLevel>;
  transcribe(req: SttRequest): Promise<Transcript>;
}
export type SttRegistry = Map<ProviderId, SttProvider>;

export type SpeechFormat = 'webm' | 'ogg' | 'wav' | 'mp3' | 'm4a' | 'flac';
/** Magic-byte check: the upload must really be audio of a format providers accept. */
export function sniffSpeech(b: Buffer): SpeechFormat | null {
  if (b.length < 12) return null;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  const s4 = b.toString('ascii', 0, 4);
  if (s4 === 'OggS') return 'ogg';
  if (s4 === 'fLaC') return 'flac';
  if (s4 === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (b.toString('ascii', 4, 8) === 'ftyp') return 'm4a';
  if (b.toString('ascii', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)) return 'mp3';
  return null;
}
export const MIME: Record<SpeechFormat, string> = { webm: 'audio/webm', ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac' };
