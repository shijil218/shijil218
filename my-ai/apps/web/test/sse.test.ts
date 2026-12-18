import { describe, it, expect } from 'vitest';
import { SseParser } from '../src/lib/sse';

describe('SseParser', () => {
  it('parses events split across chunks, CRLF and unicode', () => {
    const p = new SseParser();
    expect(p.push('event: delta\ndata: {"text":"നമ')).toEqual([]);
    expect(p.push('സ്കാരം"}\n\nevent: done\r\ndata: {"ok":true}\r\n\r\n')).toEqual([
      { event: 'delta', data: { text: 'നമസ്കാരം' } }, { event: 'done', data: { ok: true } }]);
  });
  it('ignores malformed json and comment lines', () => {
    const p = new SseParser();
    expect(p.push(': keepalive\n\nevent: x\ndata: {bad\n\nevent: y\ndata: 1\n\n')).toEqual([{ event: 'y', data: 1 }]);
  });
});
