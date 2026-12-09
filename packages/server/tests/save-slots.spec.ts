import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import crypto from 'node:crypto';
import { buildApp } from '../src/app.js';
import { SavePromoteResponseDTO, SaveSlotDTO, SaveSyncRequestDTO } from '@retro-pi-hub/shared';

describe('Seam: Save Slots, Binary Download, Promote & Optimistic Concurrency', () => {
  let tempDir: string;
  let savesDir: string;
  let lockFilePath: string;
  let app: ReturnType<typeof buildApp>;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'retro-pi-hub-slots-'));
    savesDir = path.join(tempDir, 'saves');
    lockFilePath = path.join(tempDir, 'retroarch_active.json');
    await fs.mkdir(path.join(savesDir, 'snes'), { recursive: true });

    app = buildApp({
      romsDir: tempDir,
      savesDir,
      tvLockFilePath: lockFilePath
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe('GET /api/saves/:system/:rom (Binary Download)', () => {
    it('should return tv_shared .srm by default with X-Save-Sha256 and Cache-Control: no-store', async () => {
      const payload = Buffer.from('tv-shared-sram-bytes');
      const expectedSha = crypto.createHash('sha256').update(payload).digest('hex');
      await fs.writeFile(path.join(savesDir, 'snes', 'Chrono Trigger (USA).srm'), payload);

      const res = await app.inject({
        method: 'GET',
        url: '/api/saves/snes/Chrono%20Trigger%20(USA).sfc'
      });

      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('application/octet-stream');
      expect(res.headers['x-save-sha256']).toBe(expectedSha);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.rawPayload).toEqual(payload);
    });

    it('should fallback to .sav for tv_shared when .srm is absent', async () => {
      const payload = Buffer.from('legacy-sav-bytes');
      const expectedSha = crypto.createHash('sha256').update(payload).digest('hex');
      await fs.writeFile(path.join(savesDir, 'snes', 'EarthBound.sav'), payload);

      const res = await app.inject({
        method: 'GET',
        url: '/api/saves/snes/EarthBound?slot=tv_shared'
      });

      expect(res.statusCode).toBe(200);
      expect(res.headers['x-save-sha256']).toBe(expectedSha);
      expect(res.rawPayload).toEqual(payload);
    });

    it('should return binary save for a named custom slot', async () => {
      const payload = Buffer.from('guest-slot-bytes');
      await fs.writeFile(path.join(savesDir, 'snes', 'Mario.guest_1.srm'), payload);

      const res = await app.inject({
        method: 'GET',
        url: '/api/saves/snes/Mario?slot=guest_1'
      });

      expect(res.statusCode).toBe(200);
      expect(res.rawPayload).toEqual(payload);
    });

    it('should return 404 when save file does not exist', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/saves/snes/NonExistent'
      });
      expect(res.statusCode).toBe(404);
    });

    it('should validate system, slot, and reject path traversal', async () => {
      const badSys = await app.inject({ method: 'GET', url: '/api/saves/invalid/Mario' });
      expect(badSys.statusCode).toBe(400);
      expect(badSys.json().error).toBe('INVALID_SYSTEM');

      const badSlot = await app.inject({ method: 'GET', url: '/api/saves/snes/Mario?slot=../bad' });
      expect(badSlot.statusCode).toBe(400);
      expect(badSlot.json().error).toBe('INVALID_SLOT');

      const traversal = await app.inject({ method: 'GET', url: '/api/saves/snes/..%2F..%2Fsecret' });
      expect(traversal.statusCode).toBe(403);
      expect(traversal.json().error).toBe('FORBIDDEN');
    });
  });

  describe('GET /api/saves/:system/:rom/slots', () => {
    it('should parse dotted ROM stems without truncating slot names and canonicalize extensions', async () => {
      await fs.writeFile(path.join(savesDir, 'snes', 'Super.Mario.World.srm'), Buffer.alloc(64));
      await fs.writeFile(path.join(savesDir, 'snes', 'Super.Mario.World.player-2_save.srm'), Buffer.alloc(128));

      const res = await app.inject({
        method: 'GET',
        url: '/api/saves/snes/Super.Mario.World.sfc/slots'
      });

      expect(res.statusCode).toBe(200);
      const slots = res.json<SaveSlotDTO[]>();
      expect(slots).toHaveLength(2);
      expect(slots.some((s) => s.slot === 'tv_shared' && s.isTvShared)).toBe(true);
      expect(slots.some((s) => s.slot === 'player-2_save' && !s.isTvShared)).toBe(true);
    });

    it('should reject invalid system and path traversal on /slots', async () => {
      const badSys = await app.inject({ method: 'GET', url: '/api/saves/atari/Pong/slots' });
      expect(badSys.statusCode).toBe(400);
      expect(badSys.json().error).toBe('INVALID_SYSTEM');

      const traversal = await app.inject({ method: 'GET', url: '/api/saves/snes/..%2F..%2Fsecret/slots' });
      expect(traversal.statusCode).toBe(403);
      expect(traversal.json().error).toBe('FORBIDDEN');
    });
  });

  describe('POST /api/saves/:system/:rom/promote', () => {
    it('should promote sourceSlot to tv_shared and snapshot previous tv_shared', async () => {
      const oldTv = Buffer.from('old-tv-progress');
      const slotData = Buffer.from('new-mobile-progress');
      const expectedSha = crypto.createHash('sha256').update(slotData).digest('hex');

      await fs.writeFile(path.join(savesDir, 'snes', 'DKC.srm'), oldTv);
      await fs.writeFile(path.join(savesDir, 'snes', 'DKC.mobile_1.srm'), slotData);

      const res = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/DKC.sfc/promote',
        payload: { sourceSlot: 'mobile_1' }
      });

      expect(res.statusCode).toBe(200);
      const body = res.json<SavePromoteResponseDTO>();
      expect(body.success).toBe(true);
      expect(body.promotedFrom).toBe('mobile_1');
      expect(body.sha256).toBe(expectedSha);
      expect(typeof body.savedAt).toBe('string');

      const diskTv = await fs.readFile(path.join(savesDir, 'snes', 'DKC.srm'));
      expect(diskTv).toEqual(slotData);

      const snapshotDir = path.join(savesDir, 'snapshots', 'snes');
      const snapshots = await fs.readdir(snapshotDir);
      expect(snapshots.some((f) => f.startsWith('DKC.tv_shared.') && f.endsWith('.srm.bak'))).toBe(true);
    });

    it('should reject promote with 409 LOCKED_BY_TV when TV lock is active', async () => {
      await fs.writeFile(
        lockFilePath,
        JSON.stringify({ system: 'snes', romName: 'DKC', pid: 4321 })
      );
      await fs.writeFile(path.join(savesDir, 'snes', 'DKC.mobile_1.srm'), Buffer.from('data'));

      const res = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/DKC/promote',
        payload: { sourceSlot: 'mobile_1' }
      });

      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe('LOCKED_BY_TV');
    });

    it('should return 404 when sourceSlot file is missing', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/DKC/promote',
        payload: { sourceSlot: 'missing_slot' }
      });

      expect(res.statusCode).toBe(404);
    });

    it('should validate system, slot, and path traversal on /promote', async () => {
      const badSys = await app.inject({
        method: 'POST',
        url: '/api/saves/nope/DKC/promote',
        payload: { sourceSlot: 'user1' }
      });
      expect(badSys.statusCode).toBe(400);
      expect(badSys.json().error).toBe('INVALID_SYSTEM');

      const badSlot = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/DKC/promote',
        payload: { sourceSlot: 'bad.slot' }
      });
      expect(badSlot.statusCode).toBe(400);
      expect(badSlot.json().error).toBe('INVALID_SLOT');

      const traversal = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/..%2Fsecret/promote',
        payload: { sourceSlot: 'user1' }
      });
      expect(traversal.statusCode).toBe(403);
      expect(traversal.json().error).toBe('FORBIDDEN');
    });
  });

  describe('baseSha256 optimistic concurrency & parameter validation on /sync', () => {
    it('should return 409 CONFLICT_STALE_BASE when baseSha256 differs from disk .srm', async () => {
      const existing = Buffer.from('server-newer-save');
      const existingSha = crypto.createHash('sha256').update(existing).digest('hex');
      await fs.writeFile(path.join(savesDir, 'snes', 'StarFox.srm'), existing);

      const newData = Buffer.from('client-overwrite');
      const newSha = crypto.createHash('sha256').update(newData).digest('hex');
      const staleBaseSha = crypto.createHash('sha256').update('old-base').digest('hex');

      const payload: SaveSyncRequestDTO = {
        system: 'snes',
        romName: 'StarFox.sfc',
        slot: 'tv_shared',
        sramBase64: newData.toString('base64'),
        sha256: newSha,
        baseSha256: staleBaseSha,
        timestamp: Date.now()
      };

      const res = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/StarFox/sync',
        payload
      });

      expect(res.statusCode).toBe(409);
      const body = res.json();
      expect(body.error).toBe('CONFLICT_STALE_BASE');
      expect(body.currentSha256).toBe(existingSha);
      expect(typeof body.message).toBe('string');
    });

    it('should succeed when baseSha256 matches existing disk .srm', async () => {
      const existing = Buffer.from('initial-save');
      const existingSha = crypto.createHash('sha256').update(existing).digest('hex');
      await fs.writeFile(path.join(savesDir, 'snes', 'StarFox.srm'), existing);

      const nextData = Buffer.from('updated-save');
      const nextSha = crypto.createHash('sha256').update(nextData).digest('hex');

      const res = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/StarFox.sfc/sync',
        payload: {
          system: 'snes',
          romName: 'StarFox',
          slot: 'tv_shared',
          sramBase64: nextData.toString('base64'),
          sha256: nextSha,
          baseSha256: existingSha,
          timestamp: Date.now()
        }
      });

      expect(res.statusCode).toBe(200);
      expect(await fs.readFile(path.join(savesDir, 'snes', 'StarFox.srm'))).toEqual(nextData);
    });

    it('should reject URL vs payload mismatch, invalid system, invalid slot, and path traversal', async () => {
      const data = Buffer.from('abc');
      const sha = crypto.createHash('sha256').update(data).digest('hex');

      const sysMismatch = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/Mario/sync',
        payload: {
          system: 'gba',
          romName: 'Mario',
          slot: 'tv_shared',
          sramBase64: data.toString('base64'),
          sha256: sha,
          timestamp: Date.now()
        }
      });
      expect(sysMismatch.statusCode).toBe(400);

      const romMismatch = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/Mario/sync',
        payload: {
          system: 'snes',
          romName: 'Luigi',
          slot: 'tv_shared',
          sramBase64: data.toString('base64'),
          sha256: sha,
          timestamp: Date.now()
        }
      });
      expect(romMismatch.statusCode).toBe(400);

      const badSlot = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/Mario/sync',
        payload: {
          system: 'snes',
          romName: 'Mario',
          slot: 'bad.slot!',
          sramBase64: data.toString('base64'),
          sha256: sha,
          timestamp: Date.now()
        }
      });
      expect(badSlot.statusCode).toBe(400);
      expect(badSlot.json().error).toBe('INVALID_SLOT');

      const traversal = await app.inject({
        method: 'POST',
        url: '/api/saves/snes/..%2F..%2Fevil/sync',
        payload: {
          system: 'snes',
          romName: 'evil',
          slot: 'tv_shared',
          sramBase64: data.toString('base64'),
          sha256: sha,
          timestamp: Date.now()
        }
      });
      expect(traversal.statusCode).toBe(403);
      expect(traversal.json().error).toBe('FORBIDDEN');
    });
  });
});
