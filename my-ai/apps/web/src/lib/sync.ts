import { useEffect, useRef, useState } from 'react';

/** "Chrome on Windows" style label from a user-agent string. Best effort; users can rename devices. */
export function deviceName(ua: string): string {
  const os = /Windows/i.test(ua) ? 'Windows' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Mac OS X|Macintosh/i.test(ua) ? 'macOS' : /CrOS/i.test(ua) ? 'ChromeOS' : /Linux/i.test(ua) ? 'Linux' : 'Unknown OS';
  const browser = /Edg\//i.test(ua) ? 'Edge' : /OPR\/|Opera/i.test(ua) ? 'Opera' : /Firefox\//i.test(ua) ? 'Firefox' : /Chrome\/|CriOS/i.test(ua) ? 'Chrome' : /Safari\//i.test(ua) ? 'Safari' : 'Browser';
  return `${browser} on ${os}`;
}

type M = { id: string; content: string };
/** True when the server's copy of a conversation differs from what this device shows (ignores in-flight temp messages). */
export function conversationChanged(local: M[], remote: M[]): boolean {
  const l = local.filter((m) => !m.id.startsWith('stream-') && m.id !== 'pending-user');
  if (l.length !== remote.length) return true;
  return remote.some((m, i) => m.id !== l[i]!.id);
}

/** Runs `fn` every `ms` while the tab is visible, and immediately when it becomes visible/focused or the network returns. */
export function usePolling(fn: () => void, ms: number, enabled = true) {
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const tick = () => { if (document.visibilityState === 'visible' && navigator.onLine) ref.current(); };
    const id = window.setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick); window.addEventListener('focus', tick); window.addEventListener('online', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); window.removeEventListener('focus', tick); window.removeEventListener('online', tick); };
  }, [ms, enabled]);
}

export function useOnline(): boolean {
  const [on, setOn] = useState(() => navigator.onLine);
  useEffect(() => { const u = () => setOn(true), d = () => setOn(false); window.addEventListener('online', u); window.addEventListener('offline', d); return () => { window.removeEventListener('online', u); window.removeEventListener('offline', d); }; }, []);
  return on;
}
