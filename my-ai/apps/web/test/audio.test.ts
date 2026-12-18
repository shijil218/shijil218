import { describe, it, expect } from 'vitest';
import { analyzeAudio, encodeWav } from '../src/lib/audioQuality';

const SR = 16000;
/** Speech-like bursts (sine, 50% duty) over a constant noise floor. */
function synth(sec: number, amp: number, noise: number, clip = false) {
  const n = SR * sec, out = new Float32Array(n);
  let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < n; i++) {
    const on = Math.floor(i / (SR * 0.3)) % 2 === 0;
    let s = (on ? amp * Math.sin((2 * Math.PI * 220 * i) / SR) : 0) + noise * rnd();
    if (clip) s = Math.max(-1, Math.min(1, s * 6));
    out[i] = s;
  }
  return out;
}

describe('analyzeAudio', () => {
  it('accepts clean, long speech', () => {
    const q = analyzeAudio(synth(40, 0.5, 0.002), SR);
    expect(q.ok).toBe(true);
    expect(q.errors).toEqual([]);
    expect(q.snrDb).toBeGreaterThan(25);
  });
  it('rejects too-short clips', () => {
    const q = analyzeAudio(synth(3, 0.5, 0.002), SR);
    expect(q.ok).toBe(false);
    expect(q.errors[0]).toMatch(/Too short/);
  });
  it('flags background noise', () => {
    const q = analyzeAudio(synth(40, 0.3, 0.2), SR);
    expect(q.ok).toBe(false);
    expect(q.errors.join()).toMatch(/background noise/);
  });
  it('flags clipping', () => {
    const q = analyzeAudio(synth(40, 0.5, 0.002, true), SR);
    expect(q.clippingPct).toBeGreaterThan(1);
    expect(q.errors.join()).toMatch(/distorted/);
  });
  it('flags silence', () => {
    const q = analyzeAudio(new Float32Array(SR * 40), SR);
    expect(q.ok).toBe(false);
    expect(q.errors.join()).toMatch(/silent/);
  });
});

describe('encodeWav', () => {
  it('writes a valid 16-bit mono WAV header and size', async () => {
    const blob = encodeWav([new Float32Array([0, 0.5, -0.5, 1])], 22050);
    const ab = await new Promise<ArrayBuffer>((res) => { const r = new FileReader(); r.onload = () => res(r.result as ArrayBuffer); r.readAsArrayBuffer(blob); });
    const v = new DataView(ab);
    const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    expect([tag(0), tag(8), tag(36)]).toEqual(['RIFF', 'WAVE', 'data']);
    expect(v.getUint32(24, true)).toBe(22050);
    expect(v.getUint16(22, true)).toBe(1);
    expect(blob.size).toBe(44 + 8);
    expect(v.getInt16(46, true)).toBeGreaterThan(0);
    expect(v.getInt16(48, true)).toBeLessThan(0);
  });
});
