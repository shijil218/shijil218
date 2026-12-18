export type Quality = {
  durationSec: number; peak: number; clippingPct: number; noiseFloorDb: number; snrDb: number;
  errors: string[]; warnings: string[]; ok: boolean;
};

const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));
const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;

/** Objective checks on mono PCM samples: length, level, clipping, background-noise floor and SNR. */
export function analyzeAudio(samples: Float32Array, sampleRate: number): Quality {
  const durationSec = samples.length / sampleRate;
  let peak = 0, clipped = 0;
  for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]!); if (a > peak) peak = a; if (a >= 0.99) clipped++; }
  const frame = Math.max(1, Math.floor(sampleRate * 0.05));
  const rmsFrames: number[] = [];
  for (let s = 0; s + frame <= samples.length; s += frame) {
    let sum = 0; for (let i = s; i < s + frame; i++) sum += samples[i]! * samples[i]!;
    rmsFrames.push(Math.sqrt(sum / frame));
  }
  const sorted = [...rmsFrames].sort((a, b) => a - b);
  const noise = pct(sorted, 0.1), speech = pct(sorted, 0.9);
  const noiseFloorDb = db(noise), snrDb = db(speech) - db(noise);
  const clippingPct = samples.length ? (clipped / samples.length) * 100 : 0;

  const errors: string[] = [], warnings: string[] = [];
  if (durationSec < 10) errors.push(`Too short (${durationSec.toFixed(1)}s). Record at least 30 seconds of clear speech.`);
  else if (durationSec < 30) warnings.push('Under 30 seconds — 1–3 minutes gives a noticeably better clone.');
  if (peak < 0.05) errors.push('Recording is almost silent. Move closer to the microphone.');
  else if (peak < 0.2) warnings.push('Quiet recording — speak up or move closer to the microphone.');
  if (clippingPct > 1) errors.push(`Audio is distorted (${clippingPct.toFixed(1)}% clipped). Lower the input volume or move back.`);
  else if (clippingPct > 0.1) warnings.push('Slight clipping detected — lower the input volume a little.');
  if (peak >= 0.05 && snrDb < 12) errors.push(`Too much background noise (SNR ${snrDb.toFixed(0)} dB). Record somewhere quieter.`);
  else if (peak >= 0.05 && snrDb < 20) warnings.push(`Some background noise (SNR ${snrDb.toFixed(0)} dB). A quieter room will clone better.`);
  if (noiseFloorDb > -40 && peak >= 0.05) warnings.push('High noise floor — check for fans, traffic or hum.');
  return { durationSec, peak, clippingPct, noiseFloorDb, snrDb, errors, warnings, ok: errors.length === 0 };
}

/** 16-bit PCM mono WAV encoder. */
export function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  const len = chunks.reduce((n, c) => n + c.length, 0);
  const buf = new ArrayBuffer(44 + len * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, len * 2, true);
  let o = 44;
  for (const c of chunks) for (let i = 0; i < c.length; i++, o += 2) { const s = Math.max(-1, Math.min(1, c[i]!)); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([buf], { type: 'audio/wav' });
}
