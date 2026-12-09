import Fastify, { FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import { CatalogService } from './services/catalog.service.js';
import { catalogRoutes } from './routes/catalog.routes.js';
import { RomStreamService } from './services/rom-stream.service.js';
import { romRoutes } from './routes/rom.routes.js';
import { TvLockService } from './services/tv-lock.service.js';
import { SaveSyncService } from './services/save-sync.service.js';
import { saveRoutes } from './routes/save.routes.js';
import { mediaRoutes } from './routes/media.routes.js';
import { NetplaySignalingManager } from './signaling/netplay-signaling.js';

export interface AppOptions {
  romsDir: string;
  savesDir?: string;
  emulatorJsDir?: string;
  clientDistDir?: string;
  tvLockFilePath?: string;
  checkPidLiveness?: boolean;
  isProcessAlive?: (pid: number) => boolean;
  cacheTtlMs?: number;
  https?: {
    key: string | Buffer;
    cert: string | Buffer;
  };
  caCertPath?: string;
}

export function buildApp(options: AppOptions): FastifyInstance {
  const app = (
    options.https
      ? Fastify({ logger: false, https: options.https })
      : Fastify({ logger: false })
  ) as unknown as FastifyInstance;

  app.register(cors, {
    origin: true
  });

  if (options.emulatorJsDir) {
    app.register(fastifyStatic, {
      root: options.emulatorJsDir,
      prefix: '/emulatorjs/',
      setHeaders: (res, filePath) => {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        if (filePath.endsWith('.wasm')) {
          res.setHeader('Content-Type', 'application/wasm');
        }
      }
    });
  }

  if (options.clientDistDir) {
    app.register(fastifyStatic, {
      root: options.clientDistDir,
      prefix: '/',
      decorateReply: false
    });
  }

  app.register(websocket);

  // Services
  const catalogService = new CatalogService({
    romsDir: options.romsDir,
    savesDir: options.savesDir,
    cacheTtlMs: options.cacheTtlMs ?? 0
  });

  const romStreamService = new RomStreamService(options.romsDir);

  const tvLockService = new TvLockService({
    lockFilePath: options.tvLockFilePath,
    checkPidLiveness: options.checkPidLiveness ?? false,
    isProcessAlive: options.isProcessAlive
  });

  const saveSyncService = new SaveSyncService(options.savesDir || options.romsDir);

  const signalingManager = new NetplaySignalingManager();

  // Routes
  app.register(catalogRoutes, { catalogService });
  app.register(romRoutes, { romStreamService });
  app.register(saveRoutes, { tvLockService, saveSyncService });
  app.register(mediaRoutes, { romsDir: options.romsDir });

  app.register(async (instance) => {
    instance.get('/ws/netplay', { websocket: true }, (socket) => {
      signalingManager.handleConnection(socket);
    });
  });

  app.get('/cert/retro-pi-hub-ca.crt', async (_request, reply) => {
    if (!options.caCertPath) {
      return reply.status(404).send({
        error: 'CA_NOT_CONFIGURED',
        message: 'Local CA certificate is not configured on this server.'
      });
    }

    try {
      const pem = await fs.readFile(options.caCertPath);
      return reply
        .status(200)
        .header('Content-Type', 'application/x-x509-ca-cert')
        .header('Content-Disposition', 'attachment; filename="retro-pi-hub-ca.crt"')
        .header('Cache-Control', 'no-store')
        .send(pem);
    } catch {
      return reply.status(404).send({
        error: 'CA_NOT_FOUND',
        message: 'Local CA certificate file was not found.'
      });
    }
  });

  return app;
}
