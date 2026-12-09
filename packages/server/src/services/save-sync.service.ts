import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  SaveSyncRequestDTO,
  SaveSyncResponseDTO,
  SavePromoteResponseDTO,
  SaveSlotDTO,
  validateSaveSyncRequest,
  isValidSystem,
  isValidSlotName,
  canonicalRomStem
} from '@retro-pi-hub/shared';
import { TvLockService } from './tv-lock.service.js';

export interface SaveErrorBody {
  error: string;
  message?: string;
  currentSha256?: string;
}

export interface SaveSyncResult {
  statusCode: number;
  body: SaveSyncResponseDTO | SaveErrorBody;
}

export interface SavePromoteResult {
  statusCode: number;
  body: SavePromoteResponseDTO | SaveErrorBody;
}

export interface SaveDownloadResult {
  statusCode: number;
  data?: Buffer;
  sha256?: string;
  body?: SaveErrorBody;
}

export interface SaveSlotsResult {
  statusCode: number;
  body: SaveSlotDTO[] | SaveErrorBody;
}

type RomContext =
  | { ok: true; systemDir: string; stem: string }
  | { ok: false; statusCode: number; body: SaveErrorBody };

export class SaveSyncService {
  private readonly savesDir: string;
  private revisionCounters: Map<string, number> = new Map();

  constructor(savesDir: string) {
    this.savesDir = savesDir;
  }

  resolveRomContext(system: string, rom: string): RomContext {
    if (!isValidSystem(system)) {
      return {
        ok: false,
        statusCode: 400,
        body: { error: 'INVALID_SYSTEM', message: `Unknown system: ${system}` }
      };
    }

    const systemDir = path.resolve(this.savesDir, system);
    const normalizedRaw = (rom ?? '').replace(/\\/g, '/');

    if (
      !normalizedRaw ||
      normalizedRaw.includes('/') ||
      normalizedRaw === '.' ||
      normalizedRaw === '..'
    ) {
      return {
        ok: false,
        statusCode: 403,
        body: { error: 'FORBIDDEN', message: 'Path traversal detected' }
      };
    }

    const rawResolved = path.resolve(systemDir, normalizedRaw);
    if (!rawResolved.startsWith(systemDir + path.sep)) {
      return {
        ok: false,
        statusCode: 403,
        body: { error: 'FORBIDDEN', message: 'Path traversal detected' }
      };
    }

    const stem = canonicalRomStem(path.basename(rom));
    if (!stem || stem === '.' || stem === '..') {
      return {
        ok: false,
        statusCode: 403,
        body: { error: 'FORBIDDEN', message: 'Invalid ROM identifier' }
      };
    }

    const probePath = path.resolve(systemDir, `${stem}.srm`);
    if (!probePath.startsWith(systemDir + path.sep)) {
      return {
        ok: false,
        statusCode: 403,
        body: { error: 'FORBIDDEN', message: 'Path traversal detected' }
      };
    }

    return { ok: true, systemDir, stem };
  }

  async syncSave(
    system: string,
    romName: string,
    req: SaveSyncRequestDTO,
    tvLockService: TvLockService
  ): Promise<SaveSyncResult> {
    const ctx = this.resolveRomContext(system, romName);
    if (!ctx.ok) {
      return { statusCode: ctx.statusCode, body: ctx.body };
    }

    const validation = validateSaveSyncRequest(req);
    if (!validation.valid) {
      return {
        statusCode: 400,
        body: { error: 'INVALID_PAYLOAD', message: validation.errors.join(', ') }
      };
    }

    if (!isValidSlotName(req.slot)) {
      return {
        statusCode: 400,
        body: { error: 'INVALID_SLOT', message: `Invalid slot name: ${req.slot}` }
      };
    }

    if (req.system !== system) {
      return {
        statusCode: 400,
        body: { error: 'PARAM_MISMATCH', message: 'URL system does not match payload system' }
      };
    }

    if (canonicalRomStem(req.romName) !== ctx.stem) {
      return {
        statusCode: 400,
        body: { error: 'PARAM_MISMATCH', message: 'URL rom does not match payload romName' }
      };
    }

    // Verify SHA-256 integrity
    const buffer = Buffer.from(req.sramBase64, 'base64');
    const computedHash = crypto.createHash('sha256').update(buffer).digest('hex');
    if (computedHash.toLowerCase() !== req.sha256.toLowerCase()) {
      return {
        statusCode: 400,
        body: { error: 'HASH_MISMATCH', message: 'Calculated SHA-256 does not match payload' }
      };
    }

    // Check TV session lock
    if (req.slot === 'tv_shared') {
      const lockStatus = await tvLockService.getLockStatus(system, ctx.stem);
      if (lockStatus.isLocked) {
        return {
          statusCode: 409,
          body: {
            error: 'LOCKED_BY_TV',
            message: 'Game is actively running on the TV. Direct overwrite to tv_shared is locked.'
          }
        };
      }
    }

    const fileName = req.slot === 'tv_shared' ? `${ctx.stem}.srm` : `${ctx.stem}.${req.slot}.srm`;
    const targetPath = path.resolve(ctx.systemDir, fileName);
    if (!targetPath.startsWith(ctx.systemDir + path.sep)) {
      return {
        statusCode: 403,
        body: { error: 'FORBIDDEN', message: 'Path traversal detected' }
      };
    }

    const existing = await this.readFileIfExists(targetPath);

    // Optimistic concurrency check when baseSha256 is supplied
    if (req.baseSha256 !== undefined && existing !== null) {
      const currentSha256 = crypto.createHash('sha256').update(existing).digest('hex');
      if (currentSha256.toLowerCase() !== req.baseSha256.toLowerCase()) {
        return {
          statusCode: 409,
          body: {
            error: 'CONFLICT_STALE_BASE',
            currentSha256,
            message: 'Save file on disk has changed since last fetch'
          }
        };
      }
    }

    const currentRevision = await this.getOrSeedRevision(system, ctx.stem, req.slot, existing !== null);
    const nextRevision = currentRevision + 1;

    if (existing !== null) {
      await this.createBackupSnapshot(system, ctx.stem, req.slot, existing, nextRevision);
    }

    await this.writeFileAtomically(ctx.systemDir, targetPath, buffer);
    this.revisionCounters.set(`${system}:${ctx.stem}:${req.slot}`, nextRevision);

    return {
      statusCode: 200,
      body: {
        success: true,
        revision: nextRevision,
        slot: req.slot,
        savedAt: new Date().toISOString()
      }
    };
  }

  async getSaveFile(system: string, romName: string, slot: string): Promise<SaveDownloadResult> {
    const ctx = this.resolveRomContext(system, romName);
    if (!ctx.ok) {
      return { statusCode: ctx.statusCode, body: ctx.body };
    }

    if (!isValidSlotName(slot)) {
      return {
        statusCode: 400,
        body: { error: 'INVALID_SLOT', message: `Invalid slot name: ${slot}` }
      };
    }

    const candidates =
      slot === 'tv_shared' ? [`${ctx.stem}.srm`, `${ctx.stem}.sav`] : [`${ctx.stem}.${slot}.srm`];

    for (const fileName of candidates) {
      const resolvedPath = path.resolve(ctx.systemDir, fileName);
      if (!resolvedPath.startsWith(ctx.systemDir + path.sep)) {
        return {
          statusCode: 403,
          body: { error: 'FORBIDDEN', message: 'Path traversal detected' }
        };
      }
      const data = await this.readFileIfExists(resolvedPath);
      if (data !== null) {
        const sha256 = crypto.createHash('sha256').update(data).digest('hex');
        return { statusCode: 200, data, sha256 };
      }
    }

    return {
      statusCode: 404,
      body: { error: 'NOT_FOUND', message: 'Save file not found' }
    };
  }

  async promoteSave(
    system: string,
    romName: string,
    sourceSlot: string,
    tvLockService: TvLockService
  ): Promise<SavePromoteResult> {
    const ctx = this.resolveRomContext(system, romName);
    if (!ctx.ok) {
      return { statusCode: ctx.statusCode, body: ctx.body };
    }

    if (typeof sourceSlot !== 'string' || !isValidSlotName(sourceSlot)) {
      return {
        statusCode: 400,
        body: { error: 'INVALID_SLOT', message: `Invalid slot name: ${sourceSlot}` }
      };
    }

    const lockStatus = await tvLockService.getLockStatus(system, ctx.stem);
    if (lockStatus.isLocked) {
      return {
        statusCode: 409,
        body: {
          error: 'LOCKED_BY_TV',
          message: 'Game is actively running on the TV. Cannot promote to tv_shared while locked.'
        }
      };
    }

    const sourceFileName = sourceSlot === 'tv_shared' ? `${ctx.stem}.srm` : `${ctx.stem}.${sourceSlot}.srm`;
    const sourcePath = path.resolve(ctx.systemDir, sourceFileName);
    if (!sourcePath.startsWith(ctx.systemDir + path.sep)) {
      return {
        statusCode: 403,
        body: { error: 'FORBIDDEN', message: 'Path traversal detected' }
      };
    }

    const sourceData = await this.readFileIfExists(sourcePath);
    if (sourceData === null) {
      return {
        statusCode: 404,
        body: { error: 'NOT_FOUND', message: `Source save slot "${sourceSlot}" not found` }
      };
    }

    const tvTargetPath = path.resolve(ctx.systemDir, `${ctx.stem}.srm`);
    const existingTv = await this.readFileIfExists(tvTargetPath);
    const currentRevision = await this.getOrSeedRevision(system, ctx.stem, 'tv_shared', existingTv !== null);
    const nextRevision = currentRevision + 1;

    if (existingTv !== null) {
      await this.createBackupSnapshot(system, ctx.stem, 'tv_shared', existingTv, nextRevision);
    }

    await this.writeFileAtomically(ctx.systemDir, tvTargetPath, sourceData);
    this.revisionCounters.set(`${system}:${ctx.stem}:tv_shared`, nextRevision);

    const sha256 = crypto.createHash('sha256').update(sourceData).digest('hex');
    return {
      statusCode: 200,
      body: {
        success: true,
        promotedFrom: sourceSlot,
        sha256,
        savedAt: new Date().toISOString()
      }
    };
  }

  async getSlots(system: string, romName: string): Promise<SaveSlotsResult> {
    const ctx = this.resolveRomContext(system, romName);
    if (!ctx.ok) {
      return { statusCode: ctx.statusCode, body: ctx.body };
    }

    let files: string[] = [];
    try {
      files = await fs.readdir(ctx.systemDir);
    } catch {
      return { statusCode: 200, body: [] };
    }

    const slots: SaveSlotDTO[] = [];
    const prefix = ctx.stem;

    for (const file of files) {
      const ext = file.endsWith('.srm') ? '.srm' : file.endsWith('.sav') ? '.sav' : null;
      if (!ext) {
        continue;
      }

      const filePath = path.resolve(ctx.systemDir, file);
      if (!filePath.startsWith(ctx.systemDir + path.sep)) {
        continue;
      }

      const stat = await fs.stat(filePath);
      if (!stat.isFile()) {
        continue;
      }

      if (file === `${prefix}.srm` || file === `${prefix}.sav`) {
        slots.push({
          slot: 'tv_shared',
          isTvShared: true,
          lastModified: stat.mtime.toISOString(),
          fileSizeBytes: stat.size
        });
      } else if (file.startsWith(`${prefix}.`)) {
        // Strip "<prefix>." and ".srm"/".sav" without split('.') truncation
        const slotName = file.slice(prefix.length + 1, file.length - ext.length);
        if (slotName && slotName !== 'tv_shared' && isValidSlotName(slotName)) {
          slots.push({
            slot: slotName,
            isTvShared: false,
            lastModified: stat.mtime.toISOString(),
            fileSizeBytes: stat.size
          });
        }
      }
    }

    return { statusCode: 200, body: slots };
  }

  private async readFileIfExists(filePath: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(filePath);
    } catch {
      return null;
    }
  }

  private async writeFileAtomically(dir: string, targetPath: string, data: Buffer): Promise<void> {
    await fs.mkdir(dir, { recursive: true });
    const tmpName = `.${path.basename(targetPath)}.${process.pid}.${Date.now()}.${crypto.randomUUID()}.tmp`;
    const tmpPath = path.join(dir, tmpName);
    await fs.writeFile(tmpPath, data);
    await fs.rename(tmpPath, targetPath);
  }

  private async getOrSeedRevision(
    system: string,
    stem: string,
    slot: string,
    targetExisted: boolean
  ): Promise<number> {
    const key = `${system}:${stem}:${slot}`;
    const existing = this.revisionCounters.get(key);
    if (existing !== undefined) {
      return existing;
    }

    const snapshotDir = path.join(this.savesDir, 'snapshots', system);
    const prefix = `${stem}.${slot}.`;
    let maxParsedRev = 0;
    let relevantCount = 0;

    try {
      const files = await fs.readdir(snapshotDir);
      for (const f of files) {
        if (f.startsWith(prefix) && f.endsWith('.srm.bak')) {
          relevantCount++;
          const revMatch = f.match(/-r(\d+)\.srm\.bak$/);
          if (revMatch) {
            const parsed = parseInt(revMatch[1], 10);
            if (parsed > maxParsedRev) {
              maxParsedRev = parsed;
            }
          }
        }
      }
    } catch {
      // snapshots directory may not exist yet
    }

    const countBased = targetExisted ? relevantCount + 1 : relevantCount;
    const seeded = Math.max(maxParsedRev, countBased);
    this.revisionCounters.set(key, seeded);
    return seeded;
  }

  private async createBackupSnapshot(
    system: string,
    stem: string,
    slot: string,
    content: Buffer,
    revision: number
  ): Promise<void> {
    const snapshotDir = path.join(this.savesDir, 'snapshots', system);
    await fs.mkdir(snapshotDir, { recursive: true });

    const timestamp = Date.now();
    const revTag = `r${String(revision).padStart(6, '0')}`;
    const snapshotFile = path.join(snapshotDir, `${stem}.${slot}.${timestamp}-${revTag}.srm.bak`);
    await fs.writeFile(snapshotFile, content);

    // Prune snapshots older than 5 most recent
    const files = await fs.readdir(snapshotDir);
    const prefix = `${stem}.${slot}.`;
    const relevantSnapshots = files
      .filter((f) => f.startsWith(prefix) && f.endsWith('.srm.bak'))
      .sort();

    if (relevantSnapshots.length > 5) {
      const toDelete = relevantSnapshots.slice(0, relevantSnapshots.length - 5);
      for (const oldFile of toDelete) {
        await fs.rm(path.join(snapshotDir, oldFile), { force: true });
      }
    }
  }
}
