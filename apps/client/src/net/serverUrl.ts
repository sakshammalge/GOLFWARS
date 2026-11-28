import { DEFAULT_SERVER_PORT } from '@golfwars/shared';

export interface ServerUrlInput {
  /** `VITE_SERVER_URL`, when set at build time. */
  envUrl?: string;
  /** True for the Vite dev server (`import.meta.env.DEV`). */
  dev: boolean;
  protocol: string;
  hostname: string;
  /** `location.host` (hostname plus port, if any). */
  host: string;
  port: string;
}

/**
 * Where the Colyseus server is. Order: an explicit `VITE_SERVER_URL`; the Vite dev server
 * (port 5173 or a dev build) talks to the game server on :2567 of the same host, so LAN play
 * works; otherwise the page was served by the game server itself, so use the same origin.
 */
export function resolveServerUrl(i: ServerUrlInput): string {
  if (i.envUrl) return i.envUrl;
  if (i.dev || i.port === '5173') return `ws://${i.hostname || 'localhost'}:${DEFAULT_SERVER_PORT}`;
  return `${i.protocol === 'https:' ? 'wss' : 'ws'}://${i.host}`;
}
