/** Single-voice audio output with instant interruption, volume and output-device routing. */
export class Player {
  private audio: HTMLAudioElement | null = null;
  private url: string | null = null;
  volume = 1;
  sinkId = '';
  private waiters: (() => void)[] = [];
  /** Resolves when nothing is playing (finished or stopped). */
  whenIdle(): Promise<void> { return this.audio ? new Promise((r) => this.waiters.push(r)) : Promise.resolve(); }
  onState: (s: 'idle' | 'playing' | 'paused') => void = () => {};

  async play(blob: Blob): Promise<void> {
    this.stop();
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    this.audio = a; this.url = url;
    a.volume = this.volume;
    const sink = a as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (this.sinkId && sink.setSinkId) await sink.setSinkId(this.sinkId).catch(() => {});
    a.onended = () => { if (this.audio === a) this.stop(); };
    a.onpause = () => { if (this.audio === a && !a.ended) this.onState('paused'); };
    a.onplay = () => this.onState('playing');
    await a.play();
  }
  pause() { this.audio?.pause(); }
  resume() { void this.audio?.play(); }
  setVolume(v: number) { this.volume = v; if (this.audio) this.audio.volume = v; }
  stop() {
    if (this.audio) { this.audio.onended = this.audio.onpause = this.audio.onplay = null; this.audio.pause(); }
    if (this.url) URL.revokeObjectURL(this.url);
    this.audio = null; this.url = null; this.onState('idle');
    const w = this.waiters; this.waiters = []; w.forEach((r) => r());
  }
}
