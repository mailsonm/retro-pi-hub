import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  sha256Hex,
  uint8ArrayToBase64,
  stripRomExtension
} from '../src/services/sha256.service.js';

describe('Seam: Pure TypeScript SHA-256, Base64, and ROM Stem Helpers', () => {
  describe('sha256Hex', () => {
    it('computes NIST vector for empty input', () => {
      const result = sha256Hex(new Uint8Array(0));
      expect(result).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    });

    it('computes NIST vector for "abc"', () => {
      const input = new TextEncoder().encode('abc');
      const result = sha256Hex(input);
      expect(result).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });

    it('computes NIST multi-block vector (448-bit / 56-byte input)', () => {
      const input = new TextEncoder().encode(
        'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'
      );
      const result = sha256Hex(input);
      expect(result).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
    });

    it('computes NIST multi-block vector (896-bit / 112-byte input)', () => {
      const input = new TextEncoder().encode(
        'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu'
      );
      const result = sha256Hex(input);
      expect(result).toBe('cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1');
    });

    it('matches Node crypto.createHash on 256 KB binary buffer', () => {
      const data = new Uint8Array(256 * 1024);
      for (let i = 0; i < data.length; i++) {
        data[i] = (i * 31 + 17) & 0xff;
      }
      const expected = createHash('sha256').update(data).digest('hex');
      expect(sha256Hex(data)).toBe(expected);
    });
  });

  describe('uint8ArrayToBase64', () => {
    it('encodes empty buffer to empty string', () => {
      expect(uint8ArrayToBase64(new Uint8Array(0))).toBe('');
    });

    it('encodes known ASCII bytes accurately', () => {
      const data = new TextEncoder().encode('Retro-Pi Hub SRAM');
      expect(uint8ArrayToBase64(data)).toBe(Buffer.from(data).toString('base64'));
    });

    it('roundtrips 256 KB buffer without stack overflow', () => {
      const size = 256 * 1024;
      const data = new Uint8Array(size);
      for (let i = 0; i < size; i++) {
        data[i] = (i * 73 + 5) & 0xff;
      }

      const b64 = uint8ArrayToBase64(data);
      const decoded = Buffer.from(b64, 'base64');

      expect(decoded.length).toBe(size);
      expect(new Uint8Array(decoded)).toEqual(data);
    });
  });

  describe('stripRomExtension', () => {
    it('strips known ROM extensions case-insensitively', () => {
      expect(stripRomExtension('Super Mario World (USA).sfc')).toBe('Super Mario World (USA)');
      expect(stripRomExtension('Chrono Trigger.SMC')).toBe('Chrono Trigger');
      expect(stripRomExtension('Sonic the Hedgehog.bin')).toBe('Sonic the Hedgehog');
      expect(stripRomExtension('Pokemon Emerald.gba')).toBe('Pokemon Emerald');
      expect(stripRomExtension('Mario Kart 64.z64')).toBe('Mario Kart 64');
      expect(stripRomExtension('Final Fantasy VII (Disc 1).chd')).toBe('Final Fantasy VII (Disc 1)');
      expect(stripRomExtension('Metal Slug.ZIP')).toBe('Metal Slug');
    });

    it('preserves dots inside ROM titles and strips directory prefixes', () => {
      expect(stripRomExtension('Dr. Mario (USA).nes')).toBe('Dr. Mario (USA)');
      expect(stripRomExtension('snes/Super Metroid (JU) [!].smc')).toBe('Super Metroid (JU) [!]');
      expect(stripRomExtension('C:\\roms\\Castlevania.nds')).toBe('Castlevania');
    });

    it('returns stem unchanged if no known ROM extension is present', () => {
      expect(stripRomExtension('Dr. Mario (USA)')).toBe('Dr. Mario (USA)');
      expect(stripRomExtension('Super Mario World')).toBe('Super Mario World');
    });
  });
});
