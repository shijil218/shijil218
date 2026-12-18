/**
 * Energy-based voice activity detector with an adaptive noise floor.
 * Pure (no audio APIs): feed it RMS levels and timestamps; it reports when speech starts and ends.
 * It detects *loudness*, not words — music or a TV nearby can trigger it.
 */
export type VadOptions = {
  minSpeechMs: number;   // loudness must persist this long to count as speech (rejects clicks/coughs)
  endSilenceMs: number;  // this much quiet after speech ends the utterance
  maxUtteranceMs: number;
  minThreshold: number;  // absolute RMS floor for "loud"
  floorFactor: number;   // threshold = max(minThreshold, noiseFloor * floorFactor)
};
export const VAD_DEFAULTS: VadOptions = { minSpeechMs: 200, endSilenceMs: 900, maxUtteranceMs: 60_000, minThreshold: 0.02, floorFactor: 3 };

export type VadEvent = 'start' | 'end' | null;

export class Vad {
  private o: VadOptions;
  private floor = 0.004;
  private candidateAt: number | null = null;
  private speaking = false;
  private startedAt = 0;
  private lastLoud = 0;

  constructor(opts: Partial<VadOptions> = {}) { this.o = { ...VAD_DEFAULTS, ...opts }; }

  get inSpeech() { return this.speaking; }
  get threshold() { return Math.max(this.o.minThreshold, this.floor * this.o.floorFactor); }
  reset() { this.candidateAt = null; this.speaking = false; }

  push(rms: number, now: number): VadEvent {
    const loud = rms > this.threshold;
    if (!this.speaking) {
      if (loud) {
        this.candidateAt ??= now;
        if (now - this.candidateAt >= this.o.minSpeechMs) { this.speaking = true; this.startedAt = this.candidateAt; this.lastLoud = now; return 'start'; }
      } else {
        this.candidateAt = null;
        this.floor = this.floor * 0.95 + rms * 0.05; // learn the room's background level only while quiet
      }
      return null;
    }
    if (loud) this.lastLoud = now;
    if (now - this.lastLoud >= this.o.endSilenceMs || now - this.startedAt >= this.o.maxUtteranceMs) { this.speaking = false; this.candidateAt = null; return 'end'; }
    return null;
  }
}
