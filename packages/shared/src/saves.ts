export interface SaveSyncRequestDTO {
  system: string;
  romName: string;
  slot: string;
  sramBase64: string;
  sha256: string;
  baseSha256?: string;
  timestamp: number;
}

export interface SaveSyncResponseDTO {
  success: boolean;
  revision: number;
  slot: string;
  savedAt: string;
}

export interface SavePromoteRequestDTO {
  sourceSlot: string;
}

export interface SavePromoteResponseDTO {
  success: boolean;
  promotedFrom: string;
  sha256: string;
  savedAt: string;
}

export interface TvLockStatusDTO {
  isLocked: boolean;
  activeOnTv: boolean;
  currentRom?: string;
  lockedSince?: string;
}

export interface SaveSlotDTO {
  slot: string;
  isTvShared: boolean;
  lastModified: string;
  fileSizeBytes: number;
}

const KNOWN_ROM_EXTENSIONS = new Set([
  '.sfc',
  '.smc',
  '.zip',
  '.nes',
  '.gba',
  '.gb',
  '.gbc',
  '.bin',
  '.gen',
  '.md',
  '.smd',
  '.chd',
  '.cue',
  '.iso',
  '.pbp',
  '.sms',
  '.32x',
  '.n64',
  '.v64',
  '.z64',
  '.nds',
  '.cso'
]);

const SLOT_NAME_REGEX = /^[a-zA-Z0-9_-]{1,32}$/;

/**
 * Strips any directory prefix and a single trailing known ROM extension (case-insensitive)
 * so ROM filenames and stems map to the same canonical RetroArch SRAM stem.
 */
export function canonicalRomStem(romName: string): string {
  const base = romName.trim().split(/[\\/]/).pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx > 0) {
    const ext = base.slice(dotIdx).toLowerCase();
    if (KNOWN_ROM_EXTENSIONS.has(ext)) {
      return base.slice(0, dotIdx);
    }
  }
  return base;
}

/**
 * Validates a save slot identifier against `/^[a-zA-Z0-9_-]{1,32}$/`.
 */
export function isValidSlotName(slot: string): boolean {
  return typeof slot === 'string' && SLOT_NAME_REGEX.test(slot);
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateSaveSyncRequest(data: unknown): ValidationResult {
  const errors: string[] = [];
  if (!data || typeof data !== 'object') {
    return { valid: false, errors: ['Payload must be a non-null object'] };
  }

  const req = data as Partial<SaveSyncRequestDTO>;

  if (!req.system || typeof req.system !== 'string' || req.system.trim().length === 0) {
    errors.push('system is required and must be a non-empty string');
  }

  if (!req.romName || typeof req.romName !== 'string' || req.romName.trim().length === 0) {
    errors.push('romName is required and must be a non-empty string');
  }

  if (!req.slot || typeof req.slot !== 'string' || req.slot.trim().length === 0) {
    errors.push('slot is required and must be a non-empty string');
  }

  if (!req.sramBase64 || typeof req.sramBase64 !== 'string') {
    errors.push('sramBase64 is required and must be a valid base64 string');
  }

  if (!req.sha256 || typeof req.sha256 !== 'string' || req.sha256.length !== 64) {
    errors.push('sha256 is required and must be a 64-character hex string');
  }

  if (req.baseSha256 !== undefined && typeof req.baseSha256 !== 'string') {
    errors.push('baseSha256 must be a string if provided');
  }

  if (typeof req.timestamp !== 'number' || isNaN(req.timestamp)) {
    errors.push('timestamp is required and must be a valid numeric timestamp');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
