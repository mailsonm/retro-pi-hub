import { FastifyInstance } from 'fastify';
import { TvLockService } from '../services/tv-lock.service.js';
import { SaveSyncService } from '../services/save-sync.service.js';
import { SavePromoteRequestDTO, SaveSyncRequestDTO } from '@retro-pi-hub/shared';

export interface SaveRoutesOptions {
  tvLockService: TvLockService;
  saveSyncService?: SaveSyncService;
}

export async function saveRoutes(app: FastifyInstance, options: SaveRoutesOptions) {
  // Global TV Lock Status for Hub Header Badge
  app.get('/api/saves/tv_lock_status', async (_request, reply) => {
    const status = await options.tvLockService.getGlobalTvStatus();
    return reply.status(200).send(status);
  });

  // Lock status check
  app.get<{
    Params: { system: string; rom: string };
  }>('/api/saves/:system/:rom/lock-status', async (request, reply) => {
    const { system, rom } = request.params;
    if (options.saveSyncService) {
      const ctx = options.saveSyncService.resolveRomContext(system, rom);
      if (!ctx.ok) {
        return reply.status(ctx.statusCode).send(ctx.body);
      }
      const status = await options.tvLockService.getLockStatus(system, ctx.stem);
      return reply.status(200).send(status);
    }

    const status = await options.tvLockService.getLockStatus(system, rom);
    return reply.status(200).send(status);
  });

  // Binary SRAM download (defaults to ?slot=tv_shared)
  app.get<{
    Params: { system: string; rom: string };
    Querystring: { slot?: string };
  }>('/api/saves/:system/:rom', async (request, reply) => {
    if (!options.saveSyncService) {
      return reply.status(500).send({ error: 'SaveSyncService not initialized' });
    }

    const { system, rom } = request.params;
    const slot = request.query.slot ?? 'tv_shared';
    const result = await options.saveSyncService.getSaveFile(system, rom, slot);

    if (result.statusCode !== 200 || !result.data) {
      return reply.status(result.statusCode).send(result.body);
    }

    reply.header('Content-Type', 'application/octet-stream');
    reply.header('X-Save-Sha256', result.sha256 ?? '');
    reply.header('Cache-Control', 'no-store');
    reply.header('Content-Length', String(result.data.length));
    return reply.status(200).send(result.data);
  });

  // Save sync
  app.post<{
    Params: { system: string; rom: string };
    Body: SaveSyncRequestDTO;
  }>('/api/saves/:system/:rom/sync', async (request, reply) => {
    if (!options.saveSyncService) {
      return reply.status(500).send({ error: 'SaveSyncService not initialized' });
    }

    const { system, rom } = request.params;
    const result = await options.saveSyncService.syncSave(
      system,
      rom,
      request.body,
      options.tvLockService
    );

    return reply.status(result.statusCode).send(result.body);
  });

  // Promote a save slot to tv_shared
  app.post<{
    Params: { system: string; rom: string };
    Body: SavePromoteRequestDTO;
  }>('/api/saves/:system/:rom/promote', async (request, reply) => {
    if (!options.saveSyncService) {
      return reply.status(500).send({ error: 'SaveSyncService not initialized' });
    }

    const { system, rom } = request.params;
    const sourceSlot = request.body && typeof request.body === 'object' ? request.body.sourceSlot : '';
    const result = await options.saveSyncService.promoteSave(
      system,
      rom,
      sourceSlot,
      options.tvLockService
    );

    return reply.status(result.statusCode).send(result.body);
  });

  // Slots listing
  app.get<{
    Params: { system: string; rom: string };
  }>('/api/saves/:system/:rom/slots', async (request, reply) => {
    if (!options.saveSyncService) {
      return reply.status(500).send({ error: 'SaveSyncService not initialized' });
    }

    const { system, rom } = request.params;
    const result = await options.saveSyncService.getSlots(system, rom);
    return reply.status(result.statusCode).send(result.body);
  });
}
