import { describe, expect, it } from 'vitest';
import { resolveServerUrl, type ServerUrlInput } from './serverUrl.js';

const base: ServerUrlInput = {
  dev: false,
  protocol: 'https:',
  hostname: 'golfwars-server.onrender.com',
  host: 'golfwars-server.onrender.com',
  port: '',
};

describe('resolveServerUrl', () => {
  it('prefers VITE_SERVER_URL', () => {
    expect(resolveServerUrl({ ...base, envUrl: 'wss://example.com' })).toBe('wss://example.com');
    expect(resolveServerUrl({ ...base, dev: true, envUrl: 'ws://x:1' })).toBe('ws://x:1');
  });
  it('uses page host on :2567 for the Vite dev server (LAN play)', () => {
    const lan = { ...base, protocol: 'http:', hostname: '192.168.1.7', host: '192.168.1.7:5173' };
    expect(resolveServerUrl({ ...lan, dev: true, port: '5173' })).toBe('ws://192.168.1.7:2567');
    expect(resolveServerUrl({ ...lan, port: '5173' })).toBe('ws://192.168.1.7:2567');
  });
  it('falls back to localhost when there is no hostname', () => {
    expect(resolveServerUrl({ ...base, dev: true, hostname: '' })).toBe('ws://localhost:2567');
  });
  it('uses the same origin otherwise, wss on https', () => {
    expect(resolveServerUrl(base)).toBe('wss://golfwars-server.onrender.com');
    expect(
      resolveServerUrl({
        ...base,
        protocol: 'http:',
        host: 'localhost:10000',
        hostname: 'localhost',
        port: '10000',
      }),
    ).toBe('ws://localhost:10000');
  });
});
