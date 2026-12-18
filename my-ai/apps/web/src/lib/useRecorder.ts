import { useCallback, useEffect, useRef, useState } from 'react';
import { analyzeAudio, encodeWav, type Quality } from './audioQuality';

const WORKLET = `class Cap extends AudioWorkletProcessor{process(i){const c=i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('cap',Cap)`;

export type Recording = { blob: Blob; quality: Quality; name: string };

/** Records raw mono PCM (no browser noise suppression/AGC, so quality checks reflect reality) and returns a WAV. */
export function useRecorder(deviceId?: string) {
  const [state, setState] = useState<'idle' | 'requesting' | 'recording' | 'denied' | 'error'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunks = useRef<Float32Array[]>([]);
  const timer = useRef<number>();

  const cleanup = useCallback(() => {
    clearInterval(timer.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    void ctxRef.current?.close().catch(() => {});
    streamRef.current = null; ctxRef.current = null; setAnalyser(null);
  }, []);
  useEffect(() => cleanup, [cleanup]);

  const start = useCallback(async () => {
    setError(null); setSeconds(0); chunks.current = [];
    if (!navigator.mediaDevices?.getUserMedia) { setState('error'); setError('This browser cannot record audio.'); return; }
    setState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ctx = new AudioContext();
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
      const src = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, 'cap');
      node.port.onmessage = (e) => chunks.current.push(e.data as Float32Array);
      const an = ctx.createAnalyser(); an.fftSize = 1024;
      src.connect(an); src.connect(node);
      ctxRef.current = ctx; streamRef.current = stream; setAnalyser(an);
      const t0 = Date.now(); timer.current = window.setInterval(() => setSeconds((Date.now() - t0) / 1000), 200);
      setState('recording');
    } catch (e) {
      cleanup();
      const name = (e as DOMException).name;
      if (name === 'NotAllowedError' || name === 'SecurityError') { setState('denied'); setError('Microphone permission was denied. Allow it in your browser/site settings and try again.'); }
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') { setState('error'); setError('No matching microphone found.'); }
      else { setState('error'); setError('Could not start recording.'); }
    }
  }, [deviceId, cleanup]);

  const stop = useCallback((): Recording | null => {
    const sr = ctxRef.current?.sampleRate ?? 44100;
    const data = chunks.current; chunks.current = [];
    cleanup(); setState('idle');
    if (!data.length) return null;
    const all = new Float32Array(data.reduce((n, c) => n + c.length, 0));
    let o = 0; for (const c of data) { all.set(c, o); o += c.length; }
    return { blob: encodeWav(data, sr), quality: analyzeAudio(all, sr), name: `recording-${Date.now()}.wav` };
  }, [cleanup]);

  return { state, seconds, error, analyser, start, stop };
}

/** Decode an uploaded WAV/MP3 in the browser so it gets the same quality report as a live recording. */
export async function analyzeFile(file: File): Promise<Quality> {
  const ctx = new AudioContext();
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    return analyzeAudio(buf.getChannelData(0), buf.sampleRate);
  } finally { void ctx.close().catch(() => {}); }
}
