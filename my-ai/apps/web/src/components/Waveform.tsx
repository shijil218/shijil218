import { useEffect, useRef } from 'react';

/** Animated waveform. Live from an AnalyserNode when given one; otherwise a calm idle/"speaking" shimmer. */
export function Waveform({ analyser, active, bars = 32, className = '' }: { analyser?: AnalyserNode | null; active?: boolean; bars?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const g = c.getContext('2d'); if (!g) return;
    const data = analyser ? new Uint8Array(analyser.fftSize) : null;
    let raf = 0, t = 0;
    const draw = () => {
      const w = c.width, h = c.height, bw = w / bars;
      g.clearRect(0, 0, w, h);
      const grad = g.createLinearGradient(0, 0, w, 0); grad.addColorStop(0, '#8b5cf6'); grad.addColorStop(1, '#d946ef');
      g.fillStyle = grad;
      let levels: number[];
      if (analyser && data) {
        analyser.getByteTimeDomainData(data);
        const step = Math.floor(data.length / bars);
        levels = Array.from({ length: bars }, (_, i) => { let m = 0; for (let j = 0; j < step; j++) m = Math.max(m, Math.abs(data[i * step + j]! - 128) / 128); return Math.min(1, m * 2.2); });
      } else { t += 0.08; levels = Array.from({ length: bars }, (_, i) => (active ? 0.25 + 0.35 * Math.abs(Math.sin(t + i * 0.45)) : 0.06)); }
      levels.forEach((l, i) => { const bh = Math.max(3, l * h); g.beginPath(); g.roundRect(i * bw + bw * 0.2, (h - bh) / 2, bw * 0.6, bh, bw * 0.3); g.fill(); });
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [analyser, active, bars]);
  return <canvas ref={ref} width={bars * 10} height={64} className={`h-16 w-full ${className}`} aria-hidden />;
}
