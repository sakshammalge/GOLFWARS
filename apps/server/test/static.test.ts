import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '@golfwars/shared';
import { createGameServer, type GameServer } from '../src/server.js';

let server: GameServer;
let noDist: GameServer;
let port: number;
let port2: number;

/** Raw request so `..` segments are not normalised away by fetch. */
function raw(p: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: 'localhost', port: p, path, method: 'GET' }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gw-dist-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>GW</title>');
  writeFileSync(join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  writeFileSync(join(dir, 'assets', 'engine.wasm'), 'wasm');
  // A secret next to the dist folder that traversal must not reach.
  writeFileSync(join(dir, '..', 'gw-secret.txt'), 'secret');
  server = createGameServer({}, { clientDist: dir });
  noDist = createGameServer({}, { clientDist: join(dir, 'missing') });
  port = 20000 + Math.floor(Math.random() * 15000);
  port2 = port + 15000;
  await server.listen(port);
  await noDist.listen(port2);
});

afterAll(async () => {
  await server.stop();
  await noDist.stop();
});

describe('static client serving', () => {
  it('serves index.html at / with no-cache', async () => {
    const res = await fetch(`http://localhost:${port}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(await res.text()).toContain('<title>GW</title>');
  });

  it('serves hashed assets with long immutable caching and the right type', async () => {
    const res = await fetch(`http://localhost:${port}/assets/app-abc123.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('cache-control')).toContain('max-age=31536000');
    const wasm = await fetch(`http://localhost:${port}/assets/engine.wasm`);
    expect(wasm.headers.get('content-type')).toBe('application/wasm');
  });

  it('falls back to index.html for unknown non-file paths (room links)', async () => {
    const res = await fetch(`http://localhost:${port}/room/ABCD?x=1`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<title>GW</title>');
  });

  it('404s for a missing file with an extension', async () => {
    const res = await fetch(`http://localhost:${port}/assets/nope.js`);
    expect(res.status).toBe(404);
  });

  it('blocks path traversal', async () => {
    for (const p of [
      '/../gw-secret.txt',
      '/assets/../../gw-secret.txt',
      '/..%2fgw-secret.txt',
      '/%2e%2e/gw-secret.txt',
      '/assets/%2e%2e%2f%2e%2e%2fgw-secret.txt',
      '/%00',
    ]) {
      const r = await raw(port, p);
      expect(r.body, p).not.toContain('secret');
      expect(r.status, p).not.toBe(200);
    }
  });

  it('keeps /health as JSON', async () => {
    const res = await fetch(`http://localhost:${port}/health`);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ ok: true, protocol: PROTOCOL_VERSION });
  });

  it('skips static serving when the dist folder is missing', async () => {
    const res = await fetch(`http://localhost:${port2}/`);
    expect(res.status).toBe(404);
    const health = await fetch(`http://localhost:${port2}/health`);
    expect(health.status).toBe(200);
  });
});
