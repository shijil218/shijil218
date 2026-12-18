import { useCallback, useEffect, useRef, useState } from 'react';
import { Vad } from './vad';
import { voiceApi } from './voiceApi';

export type ConvState = 'off' | 'starting' | 'listening' | 'hearing' | 'transcribing' | 'thinking' | 'speaking' | 'denied' | 'error';

type Deps = {
  language: string;                                   // 'auto' | primary subtag
  /** Send the user's words to the AI; resolve with the reply text (or null on failure). */
  onUtterance: (text: string) => Promise<string | null>;
  /** Speak the reply; resolve when playback ends or is interrupted. */
  speak: (text: string) => Promise<void>;
  stopSpeaking: () => void;
  cancelReply: () => void;                            // abort an in-flight AI generation (barge-in)
};

function pickMime(): string | undefined {
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m));
}
const rmsOf = (buf: Float32Array) => { let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i]! * buf[i]!; return Math.sqrt(s / buf.length); };

/**
 * Live voice conversation: listen → transcribe → AI → speak → listen, with interruption.
 * hands-free: voice-activity detection decides when you start/stop talking.
 * push-to-talk: you decide (hold the button); no VAD involved.
 * Echo cancellation is enabled so the assistant's own voice is not heard as you (best on headphones).
 */
export function useConversation(d: Deps, pushToTalk: boolean) {
  const [state, setState] = useState<ConvState>('off');
  const [error, setError] = useState<string | null>(null);
  const [heard, setHeard] = useState<string | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const deps = useRef(d); deps.current = d;
  const stateRef = useRef<ConvState>('off');
  const set = (s: ConvState) => { stateRef.current = s; setState(s); };

  const stream = useRef<MediaStream | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const vad = useRef(new Vad());
  const bargeVad = useRef(new Vad({ minSpeechMs: 350, minThreshold: 0.05 })); // stricter while the assistant talks
  const run = useRef(0);             // session token: stale async work from a stopped session is ignored
  const ptt = useRef(false);
  const abortStt = useRef<AbortController | null>(null);

  const startSegment = useCallback(() => {
    const s = stream.current; if (!s) return;
    if (pushToTalk && !ptt.current) return; // push-to-talk only records while the button is held
    const old = rec.current; if (old && old.state !== 'inactive') { old.onstop = null; try { old.stop(); } catch { /* already stopped */ } }
    chunks.current = [];
    const r = new MediaRecorder(s, { mimeType: pickMime() });
    r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    r.start(250); rec.current = r;
  }, [pushToTalk]);

  const endSegment = useCallback((): Promise<Blob | null> => new Promise((resolve) => {
    const r = rec.current; rec.current = null;
    if (!r || r.state === 'inactive') return resolve(null);
    r.onstop = () => { const b = new Blob(chunks.current, { type: r.mimeType || 'audio/webm' }); chunks.current = []; resolve(b.size > 800 ? b : null); };
    r.stop();
  }), []);

  const shutdown = useCallback(() => {
    run.current++;
    abortStt.current?.abort(); abortStt.current = null;
    const r = rec.current; if (r && r.state !== 'inactive') { r.onstop = null; try { r.stop(); } catch { /* already stopped */ } }
    rec.current = null; chunks.current = [];
    stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null;
    void ctx.current?.close().catch(() => {}); ctx.current = null; setAnalyser(null);
    vad.current.reset(); bargeVad.current.reset();
  }, []);

  const turn = useCallback(async (blob: Blob) => {
    const me = run.current;
    const alive = () => run.current === me;
    set('transcribing');
    const ac = new AbortController(); abortStt.current = ac;
    let text = '';
    try {
      const lang = deps.current.language;
      text = (await voiceApi.transcribe(blob, lang === 'auto' ? undefined : lang, ac.signal)).text;
    } catch (e) {
      if (!alive() || (e as Error).name === 'AbortError') return;
      setError((e as Error).message); set('listening'); startSegment(); return;
    } finally { abortStt.current = null; }
    if (!alive()) return;
    if (!text.trim()) { set('listening'); startSegment(); return; } // nothing intelligible: keep listening
    setHeard(text); setError(null);
    set('thinking'); startSegment(); // keep the mic open so the user can interrupt the thinking/speaking phases
    const reply = await deps.current.onUtterance(text);
    if (!alive()) return;
    if (reply && stateRef.current === 'thinking') {
      set('speaking');
      await deps.current.speak(reply);
      if (!alive()) return;
    }
    if (stateRef.current === 'speaking' || stateRef.current === 'thinking') { set('listening'); if (!rec.current) startSegment(); }
  }, [startSegment]);

  const finishUtterance = useCallback(async () => {
    const me = run.current;
    const blob = await endSegment();
    if (run.current !== me) return;
    if (!blob) { set('listening'); startSegment(); return; }
    void turn(blob);
  }, [endSegment, startSegment, turn]);

  const tick = useCallback(() => {
    const an = ctx.current && analyserRef.current; if (!an) return;
    const buf = new Float32Array(an.fftSize); an.getFloatTimeDomainData(buf);
    const level = rmsOf(buf), now = performance.now(), st = stateRef.current;
    if (pushToTalk) return;
    if (st === 'listening' || st === 'hearing') {
      const ev = vad.current.push(level, now);
      if (ev === 'start') { set('hearing'); }
      else if (ev === 'end') void finishUtterance();
      else if (st === 'listening' && !vad.current.inSpeech && rec.current && chunks.current.length > 32) { // ~8s of nothing: don't accumulate silence
        void endSegment().then(() => { if (stateRef.current === 'listening') startSegment(); });
      }
    } else if (st === 'thinking' || st === 'speaking') {
      if (bargeVad.current.push(level, now) === 'start') { // user talks over the assistant → interrupt it
        deps.current.stopSpeaking(); deps.current.cancelReply();
        run.current++; // abandon the in-flight turn; a new one starts when this utterance ends
        vad.current.reset(); bargeVad.current.reset(); set('hearing');
      }
    }
  }, [endSegment, finishUtterance, pushToTalk, startSegment]);
  const start = useCallback(async () => {
    if (stateRef.current !== 'off' && stateRef.current !== 'denied' && stateRef.current !== 'error') return;
    setError(null); setHeard(null); set('starting');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { set('error'); setError('This browser cannot record audio for live conversation.'); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const c = new AudioContext(); const an = c.createAnalyser(); an.fftSize = 1024;
      c.createMediaStreamSource(s).connect(an);
      stream.current = s; ctx.current = c; analyserRef.current = an; setAnalyser(an);
      vad.current = new Vad(); bargeVad.current = new Vad({ minSpeechMs: 350, minThreshold: 0.05 });
      startSegment(); set('listening');
    } catch (e) {
      shutdown();
      const n = (e as DOMException).name;
      if (n === 'NotAllowedError' || n === 'SecurityError') { set('denied'); setError('Microphone permission was denied. Allow it in your browser/site settings and try again.'); }
      else if (n === 'NotFoundError') { set('error'); setError('No microphone found.'); }
      else { set('error'); setError('Could not start the microphone.'); }
    }
  }, [shutdown, startSegment, tick]);

  // One interval per active session, always calling the latest tick closure.
  const tickRef = useRef(tick); tickRef.current = tick;
  const active = state !== 'off' && state !== 'denied' && state !== 'error';
  useEffect(() => { if (!active) return; const id = window.setInterval(() => tickRef.current(), 50); return () => clearInterval(id); }, [active]);

  const stop = useCallback(() => { deps.current.stopSpeaking(); deps.current.cancelReply(); shutdown(); set('off'); }, [shutdown]);
  useEffect(() => () => { shutdown(); }, [shutdown]);

  /** Push-to-talk: begin/end capture explicitly. */
  const holdStart = useCallback(() => {
    if (stateRef.current !== 'listening') return;
    deps.current.stopSpeaking(); ptt.current = true; startSegment(); set('hearing');
  }, [startSegment]);
  const holdEnd = useCallback(() => { if (!ptt.current) return; ptt.current = false; if (stateRef.current === 'hearing') void finishUtterance(); }, [finishUtterance]);

  return { state, error, heard, analyser, start, stop, holdStart, holdEnd };
}
