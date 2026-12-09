import fs from 'node:fs/promises';
import { TvLockStatusDTO } from '@retro-pi-hub/shared';

export interface TvSessionHookData {
  system: string;
  romName: string;
  romPath?: string;
  pid?: number;
  startedAt?: string;
}

export interface TvLockServiceOptions {
  lockFilePath?: string;
  checkPidLiveness?: boolean;
  isProcessAlive?: (pid: number) => boolean;
}

function defaultIsProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    return code === 'EPERM';
  }
}

export class TvLockService {
  private readonly lockFilePath: string;
  private readonly checkPidLiveness: boolean;
  private readonly isProcessAlive: (pid: number) => boolean;

  constructor(options?: TvLockServiceOptions) {
    this.lockFilePath = options?.lockFilePath || '/dev/shm/retroarch_active.json';
    this.checkPidLiveness = options?.checkPidLiveness ?? false;
    this.isProcessAlive = options?.isProcessAlive ?? defaultIsProcessAlive;
  }

  async getLockStatus(system: string, romName: string): Promise<TvLockStatusDTO> {
    const activeSession = await this.readHookFile();

    if (!activeSession) {
      return {
        isLocked: false,
        activeOnTv: false
      };
    }

    const systemMatches = activeSession.system.toLowerCase() === system.toLowerCase();
    const romMatches = this.normalizeRomName(activeSession.romName) === this.normalizeRomName(romName);

    if (systemMatches && romMatches) {
      return {
        isLocked: true,
        activeOnTv: true,
        currentRom: activeSession.romName,
        lockedSince: activeSession.startedAt
      };
    }

    return {
      isLocked: false,
      activeOnTv: false
    };
  }

  async getGlobalTvStatus(): Promise<{ active: boolean; session?: TvSessionHookData }> {
    const activeSession = await this.readHookFile();
    return {
      active: !!activeSession,
      session: activeSession || undefined
    };
  }

  private async readHookFile(): Promise<TvSessionHookData | null> {
    try {
      const content = await fs.readFile(this.lockFilePath, 'utf8');
      const session = JSON.parse(content) as TvSessionHookData;

      if (this.checkPidLiveness && typeof session.pid === 'number' && !this.isProcessAlive(session.pid)) {
        return null;
      }

      return session;
    } catch {
      return null;
    }
  }

  private normalizeRomName(name: string): string {
    return name.trim().toLowerCase().replace(/\.[^/.]+$/, '');
  }
}
