import { describe, it, expect } from 'vitest';
import {
  SUPPORTED_SYSTEMS,
  isValidSystem,
  validateSaveSyncRequest,
  validateSignalingMessage,
  canonicalRomStem,
  isValidSlotName,
  RomItemDTO,
  SystemCatalogDTO,
  SaveSyncRequestDTO,
  SaveSyncResponseDTO,
  SavePromoteRequestDTO,
  SavePromoteResponseDTO,
  TvLockStatusDTO,
  SignalingMessage
} from '../src/index.js';

describe('Shared Domain Contracts & DTOs', () => {
  describe('System Catalog & ROM DTOs', () => {
    it('should define supported retro systems with expected core mappings', () => {
      expect(SUPPORTED_SYSTEMS.snes).toBeDefined();
      expect(SUPPORTED_SYSTEMS.snes.name).toBe('Super Nintendo');
      expect(SUPPORTED_SYSTEMS.snes.coreName).toBe('snes9x');
      expect(SUPPORTED_SYSTEMS.gba.name).toBe('Game Boy Advance');
      expect(SUPPORTED_SYSTEMS.gba.coreName).toBe('mgba');
      expect(SUPPORTED_SYSTEMS.nds).toBeDefined();
      expect(SUPPORTED_SYSTEMS.nds.name).toBe('Nintendo DS');
      expect(SUPPORTED_SYSTEMS.nds.coreName).toBe('melonds');
      expect(SUPPORTED_SYSTEMS.psp).toBeDefined();
      expect(SUPPORTED_SYSTEMS.psp.name).toBe('Sony PlayStation Portable');
      expect(SUPPORTED_SYSTEMS.psp.coreName).toBe('ppsspp');
    });

    it('should accurately validate supported system identifiers', () => {
      expect(isValidSystem('snes')).toBe(true);
      expect(isValidSystem('gba')).toBe(true);
      expect(isValidSystem('nds')).toBe(true);
      expect(isValidSystem('psp')).toBe(true);
      expect(isValidSystem('nes')).toBe(true);
      expect(isValidSystem('genesis')).toBe(true);
      expect(isValidSystem('unsupported_console')).toBe(false);
    });

    it('should enforce proper shape of RomItemDTO', () => {
      const rom: RomItemDTO = {
        id: 'snes-super-mario-world',
        system: 'snes',
        title: 'Super Mario World',
        fileName: 'Super Mario World (USA).sfc',
        fileSizeBytes: 524288,
        hasSramSave: true
      };
      expect(rom.id).toBe('snes-super-mario-world');
      expect(rom.hasSramSave).toBe(true);
    });

    it('should enforce proper shape of SystemCatalogDTO', () => {
      const catalog: SystemCatalogDTO = {
        system: 'snes',
        name: 'Super Nintendo',
        coreName: 'snes9x',
        gamesCount: 1,
        games: [
          {
            id: 'snes-smw',
            system: 'snes',
            title: 'SMW',
            fileName: 'smw.sfc',
            fileSizeBytes: 524288,
            hasSramSave: false
          }
        ]
      };
      expect(catalog.gamesCount).toBe(1);
    });
  });

  describe('Save Synchronization Contracts', () => {
    it('should validate valid save sync request payloads', () => {
      const validPayload: SaveSyncRequestDTO = {
        system: 'snes',
        romName: 'Super Mario World (USA)',
        slot: 'tv_shared',
        sramBase64: Buffer.from('fake-sram-data').toString('base64'),
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        timestamp: Date.now()
      };

      const result = validateSaveSyncRequest(validPayload);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject invalid save sync request payloads with missing fields', () => {
      const invalidPayload = {
        system: '',
        romName: 'Test',
        slot: ''
      };

      const result = validateSaveSyncRequest(invalidPayload);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should format TvLockStatusDTO correctly', () => {
      const status: TvLockStatusDTO = {
        isLocked: true,
        activeOnTv: true,
        currentRom: 'Super Mario World (USA)',
        lockedSince: new Date().toISOString()
      };
      expect(status.isLocked).toBe(true);
      expect(status.activeOnTv).toBe(true);
    });

    it('should strip path and known ROM extensions in canonicalRomStem case-insensitively', () => {
      expect(canonicalRomStem('Super Mario World (USA).sfc')).toBe('Super Mario World (USA)');
      expect(canonicalRomStem('roms/snes/Chrono Trigger (USA).SMC')).toBe('Chrono Trigger (USA)');
      expect(canonicalRomStem('C:\\roms\\gba\\Pokemon Emerald.Gba')).toBe('Pokemon Emerald');
      expect(canonicalRomStem('Super.Mario.World.zip')).toBe('Super.Mario.World');
      expect(canonicalRomStem('Final Fantasy VII.PBP')).toBe('Final Fantasy VII');
      expect(canonicalRomStem('Mario Kart 64.z64')).toBe('Mario Kart 64');
      expect(canonicalRomStem('New Super Mario Bros.NDS')).toBe('New Super Mario Bros');
      expect(canonicalRomStem('God of War.cso')).toBe('God of War');
      expect(canonicalRomStem('Super Mario World (USA)')).toBe('Super Mario World (USA)');
      expect(canonicalRomStem('game.v1.2')).toBe('game.v1.2');
    });

    it('should validate slot names with isValidSlotName', () => {
      expect(isValidSlotName('tv_shared')).toBe(true);
      expect(isValidSlotName('user1')).toBe(true);
      expect(isValidSlotName('Player-2_Slot')).toBe(true);
      expect(isValidSlotName('a'.repeat(32))).toBe(true);

      expect(isValidSlotName('')).toBe(false);
      expect(isValidSlotName('a'.repeat(33))).toBe(false);
      expect(isValidSlotName('user.1')).toBe(false);
      expect(isValidSlotName('../evil')).toBe(false);
      expect(isValidSlotName('slot/1')).toBe(false);
      expect(isValidSlotName('slot 1')).toBe(false);
    });

    it('should accept optional baseSha256 in SaveSyncRequestDTO and shape SavePromote DTOs', () => {
      const syncReq: SaveSyncRequestDTO = {
        system: 'snes',
        romName: 'Super Mario World (USA).sfc',
        slot: 'tv_shared',
        sramBase64: Buffer.from('sram').toString('base64'),
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        baseSha256: 'a'.repeat(64),
        timestamp: Date.now()
      };
      expect(validateSaveSyncRequest(syncReq).valid).toBe(true);

      const promoteReq: SavePromoteRequestDTO = { sourceSlot: 'user_1' };
      const promoteRes: SavePromoteResponseDTO = {
        success: true,
        promotedFrom: 'user_1',
        sha256: 'b'.repeat(64),
        savedAt: new Date().toISOString()
      };
      expect(promoteReq.sourceSlot).toBe('user_1');
      expect(promoteRes.success).toBe(true);
    });
  });

  describe('Netplay WebRTC Signaling Messages', () => {
    it('should validate create_room signaling message', () => {
      const msg: SignalingMessage = {
        action: 'create_room',
        senderId: 'host-123'
      };
      const result = validateSignalingMessage(msg);
      expect(result.valid).toBe(true);
    });

    it('should validate join_room signaling message requiring roomCode', () => {
      const msg: SignalingMessage = {
        action: 'join_room',
        senderId: 'guest-456',
        roomCode: 'A7K2'
      };
      const result = validateSignalingMessage(msg);
      expect(result.valid).toBe(true);
    });

    it('should reject join_room message without roomCode', () => {
      const msg = {
        action: 'join_room',
        senderId: 'guest-456'
      };
      const result = validateSignalingMessage(msg);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('roomCode is required for join_room');
    });

    it('should validate sdp_offer and sdp_answer signaling messages', () => {
      const offerMsg: SignalingMessage<{ sdp: string }> = {
        action: 'sdp_offer',
        roomCode: 'A7K2',
        senderId: 'host-123',
        payload: { sdp: 'v=0...' }
      };
      expect(validateSignalingMessage(offerMsg).valid).toBe(true);
    });
  });
});
