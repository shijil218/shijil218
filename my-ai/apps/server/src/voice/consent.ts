export const CONSENT_VERSION = 'v1-2026-12';
export const CONSENT_TEXT =
  'I confirm that the voice in the recordings I am uploading is either (a) my own voice, or (b) the voice of a named person ' +
  'who has given me explicit written permission to create and use a synthetic copy of their voice. I understand that cloning ' +
  'someone else\'s voice without their permission, or using a cloned voice to deceive or impersonate a person, is prohibited. ' +
  'I allow MY AI to send these recordings to the selected voice provider for the sole purpose of creating this voice, and I ' +
  'can delete the voice at any time.';

/** Magic-byte validation: the file must really be WAV or MP3, whatever its name or MIME type claims. */
export function sniffAudio(buf: Buffer): 'wav' | 'mp3' | null {
  if (buf.length < 12) return null;
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (buf.toString('ascii', 0, 3) === 'ID3') return 'mp3';
  if (buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0) return 'mp3';
  return null;
}
