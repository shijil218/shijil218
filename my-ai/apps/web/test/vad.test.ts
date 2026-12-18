import { describe, it, expect } from 'vitest';
import { Vad } from '../src/lib/vad';

function run(v: Vad, frames: [number, number][]) { // [rms, ms]
  const ev: [string, number][] = []; let t = 0;
  for (const [rms, ms] of frames) for (let i = 0; i < ms / 50; i++) { t += 50; const e = v.push(rms, t); if (e) ev.push([e, t]); }
  return ev;
}

describe('Vad', () => {
  it('detects start and end of an utterance', () => {
    const ev = run(new Vad(), [[0.003, 500], [0.2, 1000], [0.003, 1500]]);
    expect(ev.map((e) => e[0])).toEqual(['start', 'end']);
    expect(ev[1]![1] - 1500).toBeGreaterThanOrEqual(900);
  });
  it('ignores short clicks', () => {
    expect(run(new Vad(), [[0.003, 300], [0.4, 100], [0.003, 2000]])).toEqual([]);
  });
  it('does not end during a short pause between words', () => {
    const ev = run(new Vad(), [[0.2, 600], [0.003, 500], [0.2, 600], [0.003, 1500]]);
    expect(ev.map((e) => e[0])).toEqual(['start', 'end']);
  });
  it('does not trigger on steady background hum below the threshold', () => {
    expect(run(new Vad(), [[0.012, 4000]])).toEqual([]);
  });
  it('force-ends an endless utterance', () => {
    const ev = run(new Vad({ maxUtteranceMs: 3000 }), [[0.3, 5000]]);
    expect(ev.slice(0, 2).map((e) => e[0])).toEqual(['start', 'end']);
  });
});
