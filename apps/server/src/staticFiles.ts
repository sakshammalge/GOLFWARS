import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompress, gzip } from 'node:zlib';
import { promisify } from 'node:util';

const gzipAsync = promisify(gzip);
const brotliAsync = promisify(brotliCompress);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};
const COMPRESSIBLE = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.wasm',
  '.svg',
  '.json',
  '.txt',
  '.map',
]);

/** Client build output: `CLIENT_DIST`, else `apps/client/dist` next to the server package. */
export function defaultClientDist(): string {
  return process.env.CLIENT_DIST ?? fileURLToPath(new URL('../../client/dist', import.meta.url));
}

export type StaticHandler = (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;

/**
 * Serves the built client. Returns null when the folder has no index.html (dev: the Vite dev
 * server serves the client instead). The handler resolves true when it answered the request.
 */
export function createStaticHandler(distDir: string): StaticHandler | null {
  const root = resolve(distDir);
  if (!existsSync(join(root, 'index.html'))) return null;

  /** Maps a URL path to a file inside `root`, or null when it escapes the root or is not a file. */
  const locate = (urlPath: string): string | null => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(urlPath);
    } catch {
      return null;
    }
    if (decoded.includes('\0')) return null;
    const full = normalize(join(root, decoded));
    if (full !== root && !full.startsWith(root + sep)) return null;
    try {
      return statSync(full).isFile() ? full : null;
    } catch {
      return null;
    }
  };

  return async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const urlPath = (req.url ?? '/').split('?')[0] ?? '/';
    // Paths that look like a file but are missing or unsafe get a real 404 (not the SPA page).
    let file = urlPath === '/' ? join(root, 'index.html') : locate(urlPath);
    if (!file) {
      if (extname(urlPath) !== '' || urlPath.includes('..') || urlPath.includes('%')) {
        return false;
      }
      file = join(root, 'index.html');
    }
    const ext = extname(file).toLowerCase();
    const isIndex = file === join(root, 'index.html');
    let body: Buffer = await readFile(file);
    const headers: Record<string, string | number> = {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control':
        !isIndex && urlPath.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : isIndex
            ? 'no-cache'
            : 'public, max-age=3600',
      Vary: 'Accept-Encoding',
    };
    const accept = String(req.headers['accept-encoding'] ?? '');
    if (COMPRESSIBLE.has(ext) && body.length > 1024) {
      if (/\bbr\b/.test(accept)) {
        body = await brotliAsync(body);
        headers['Content-Encoding'] = 'br';
      } else if (/\bgzip\b/.test(accept)) {
        body = await gzipAsync(body);
        headers['Content-Encoding'] = 'gzip';
      }
    }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  };
}
