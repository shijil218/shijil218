import { describe, it, expect } from 'vitest';
import { conversationChanged, deviceName } from '../src/lib/sync';

describe('deviceName', () => {
  it('labels common browsers', () => {
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36')).toBe('Chrome on Windows');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/126.0 Safari/537.36 Edg/126.0')).toBe('Edge on Windows');
    expect(deviceName('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36')).toBe('Chrome on Android');
    expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15')).toBe('Safari on macOS');
    expect(deviceName('Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0')).toBe('Firefox on Linux');
  });
});
describe('conversationChanged', () => {
  const m = (id: string) => ({ id, content: id });
  it('detects new messages from another device', () => expect(conversationChanged([m('1'), m('2')], [m('1'), m('2'), m('3')])).toBe(true));
  it('is stable when nothing changed', () => expect(conversationChanged([m('1'), m('2')], [m('1'), m('2')])).toBe(false));
  it('ignores in-flight temp messages', () => expect(conversationChanged([m('1'), m('pending-user'), m('stream-9')], [m('1')])).toBe(false));
  it('detects a deleted/replaced message', () => expect(conversationChanged([m('1'), m('2')], [m('1'), m('9')])).toBe(true));
});
