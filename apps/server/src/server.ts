import { createServer, type Server as HttpServer } from 'node:http';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { GOLF_ROOM, PROTOCOL_VERSION, type HealthResponse } from '@golfwars/shared';
import { GolfRoom, type GolfRoomConfig } from './GolfRoom.js';
import { createStaticHandler, defaultClientDist } from './staticFiles.js';

export interface GameServer {
  http: HttpServer;
  colyseus: Server;
  listen(port: number): Promise<void>;
  stop(): Promise<void>;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

export interface GameServerOptions {
  /** Folder with the built client to serve over HTTP (default: `CLIENT_DIST` or apps/client/dist). */
  clientDist?: string;
}

export function createGameServer(
  config: Partial<GolfRoomConfig> = {},
  options: GameServerOptions = {},
): GameServer {
  const serveStatic = createStaticHandler(options.clientDist ?? defaultClientDist());
  const notFound = (res: import('node:http').ServerResponse): void => {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false }));
  };
  const http = createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS).end();
    } else if (req.method === 'GET' && path === '/health') {
      const body: HealthResponse = { ok: true, protocol: PROTOCOL_VERSION };
      res.writeHead(200, { 'Content-Type': 'application/json', ...CORS_HEADERS });
      res.end(JSON.stringify(body));
    } else if (serveStatic) {
      serveStatic(req, res)
        .then((handled) => {
          if (!handled) notFound(res);
        })
        .catch(() => {
          if (!res.headersSent) res.writeHead(500);
          res.end();
        });
    } else {
      notFound(res);
    }
  });

  const colyseus = new Server({
    transport: new WebSocketTransport({ server: http }),
    gracefullyShutdown: false,
  });
  // The config is bound into the room class (not passed as define() options) so that a client
  // can never override it through its join options.
  colyseus.define(GOLF_ROOM, GolfRoom.withConfig(config));

  return {
    http,
    colyseus,
    listen: (port) => colyseus.listen(port),
    stop: () => colyseus.gracefullyShutdown(false),
  };
}
