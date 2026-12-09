import { describe, it, expect } from 'vitest';
import {
  createDefaultFilterCriteria,
  isPtBrGame,
  filterAndSortGames,
  countActiveFilters,
  paginateItems,
  type CatalogFilterCriteria,
  type CatalogGameLike,
} from '../src/services/catalog-filter.service.js';

interface TestGame extends CatalogGameLike {
  extra?: string;
}

const sampleGames: TestGame[] = [
  {
    id: 'snes-smw',
    system: 'snes',
    title: 'Super Mario World',
    fileName: 'Super Mario World (USA).sfc',
    genre: 'Platformer',
    developer: 'Nintendo',
    releaseDate: '1990',
    players: 2,
    hasSramSave: true,
    extra: 'preserve-me',
  },
  {
    id: 'snes-chrono-br',
    system: 'snes',
    title: 'Chrono Trigger',
    fileName: 'Chrono Trigger (T-Por).sfc',
    genre: 'RPG',
    developer: 'Square',
    releaseDate: '1995',
    players: 1,
    hasSramSave: false,
  },
  {
    id: 'gba-pokemon-br',
    system: 'gba',
    title: 'Pokemon Emerald (Brasil)',
    fileName: 'Pokemon Emerald.gba',
    genre: 'RPG / Adventure',
    developer: 'Game Freak',
    releaseDate: '2004',
    language: 'en',
    players: 2,
    hasSramSave: true,
  },
  {
    id: 'genesis-sonic',
    system: 'genesis',
    title: 'Sonic the Hedgehog 2',
    fileName: 'Sonic2_pt-br.md',
    genre: 'Platformer',
    developer: 'Sega',
    releaseDate: '1992',
    language: 'pt-br',
    players: 2,
    hasSramSave: false,
  },
  {
    id: 'nes-zelda',
    system: 'nes',
    title: 'The Legend of Zelda',
    fileName: 'Legend_of_Zelda.nes',
    genre: 'Action Adventure',
    developer: 'Nintendo',
    releaseDate: '1986',
    players: 1,
  },
  {
    id: 'psx-metal-gear',
    system: 'psx',
    title: 'Metal Gear Solid',
    fileName: 'MGS_Portugues.pbp',
    genre: 'Stealth Action',
    developer: 'Konami',
    releaseDate: '1998',
    players: 1,
  },
];

describe('Seam: Catalog Filter Service', () => {
  describe('createDefaultFilterCriteria', () => {
    it('should return clean default criteria and fresh object on each call', () => {
      const a = createDefaultFilterCriteria();
      const b = createDefaultFilterCriteria();

      expect(a).toEqual({
        system: 'all',
        genre: 'all',
        ptBrOnly: false,
        multiplayerOnly: false,
        favoritesOnly: false,
        search: '',
        sort: 'title-asc',
      });
      expect(a).not.toBe(b);
    });
  });

  describe('isPtBrGame', () => {
    it('should match explicit pt-br language field', () => {
      expect(
        isPtBrGame({
          id: '1',
          system: 'snes',
          title: 'Final Fantasy VI',
          fileName: 'ff6.sfc',
          language: 'pt-br',
        }),
      ).toBe(true);
    });

    it('should match brazil, brasil, portugues, português, t-por, pt-br tokens in fileName or title', () => {
      const tokens = [
        { title: 'Game (Brazil)', fileName: 'game.sfc' },
        { title: 'Game', fileName: 'game_brasil.sfc' },
        { title: 'Game', fileName: 'game-portugues.sfc' },
        { title: 'Game (Português)', fileName: 'game.sfc' },
        { title: 'Game [T-Por]', fileName: 'game.sfc' },
        { title: 'Game', fileName: 'game_pt-br.sfc' },
      ];

      for (const item of tokens) {
        expect(
          isPtBrGame({
            id: 'x',
            system: 'snes',
            title: item.title,
            fileName: item.fileName,
          }),
        ).toBe(true);
      }
    });

    it('should not falsely match unrelated games or substrings inside words', () => {
      expect(
        isPtBrGame({
          id: '2',
          system: 'snes',
          title: 'Super Metroid',
          fileName: 'Super Metroid (USA).sfc',
          language: 'en',
        }),
      ).toBe(false);
    });
  });

  describe('filterAndSortGames', () => {
    const noFavs = () => false;

    it('should return all games sorted by title-asc with default criteria without mutating input', () => {
      const input = [...sampleGames];
      const result = filterAndSortGames(input, createDefaultFilterCriteria(), noFavs);

      expect(input.map((g) => g.id)).toEqual(sampleGames.map((g) => g.id));
      expect(result.map((g) => g.title)).toEqual([
        'Chrono Trigger',
        'Metal Gear Solid',
        'Pokemon Emerald (Brasil)',
        'Sonic the Hedgehog 2',
        'Super Mario World',
        'The Legend of Zelda',
      ]);
      expect(result.find((g) => g.id === 'snes-smw')?.extra).toBe('preserve-me');
    });

    it('should filter by system', () => {
      const criteria: CatalogFilterCriteria = {
        ...createDefaultFilterCriteria(),
        system: 'snes',
      };
      const result = filterAndSortGames(sampleGames, criteria, noFavs);
      expect(result.map((g) => g.id)).toEqual(['snes-chrono-br', 'snes-smw']);
    });

    it('should filter by genre substring case-insensitively', () => {
      const criteria: CatalogFilterCriteria = {
        ...createDefaultFilterCriteria(),
        genre: 'rpg',
      };
      const result = filterAndSortGames(sampleGames, criteria, noFavs);
      expect(result.map((g) => g.id)).toEqual(['snes-chrono-br', 'gba-pokemon-br']);
    });

    it('should exclude games without genre when genre filter is active', () => {
      const games: CatalogGameLike[] = [
        { id: '1', system: 'nes', title: 'No Genre', fileName: 'ng.nes' },
        { id: '2', system: 'nes', title: 'Action Game', fileName: 'ag.nes', genre: 'Action' },
      ];
      const criteria: CatalogFilterCriteria = {
        ...createDefaultFilterCriteria(),
        genre: 'action',
      };
      expect(filterAndSortGames(games, criteria, noFavs).map((g) => g.id)).toEqual(['2']);
    });

    it('should filter by ptBrOnly', () => {
      const criteria: CatalogFilterCriteria = {
        ...createDefaultFilterCriteria(),
        ptBrOnly: true,
      };
      const result = filterAndSortGames(sampleGames, criteria, noFavs);
      expect(result.map((g) => g.id)).toEqual([
        'snes-chrono-br',
        'psx-metal-gear',
        'gba-pokemon-br',
        'genesis-sonic',
      ]);
    });

    it('should filter by multiplayerOnly (players >= 2)', () => {
      const criteria: CatalogFilterCriteria = {
        ...createDefaultFilterCriteria(),
        multiplayerOnly: true,
      };
      const result = filterAndSortGames(sampleGames, criteria, noFavs);
      expect(result.map((g) => g.id)).toEqual([
        'gba-pokemon-br',
        'genesis-sonic',
        'snes-smw',
      ]);
    });

    it('should filter by favoritesOnly using the isFavorite callback', () => {
      const favs = new Set(['nes-zelda', 'snes-chrono-br']);
      const criteria: CatalogFilterCriteria = {
        ...createDefaultFilterCriteria(),
        favoritesOnly: true,
      };
      const result = filterAndSortGames(sampleGames, criteria, (id) => favs.has(id));
      expect(result.map((g) => g.id)).toEqual(['snes-chrono-br', 'nes-zelda']);
    });

    it('should search trimmed case-insensitively across title, genre, developer, and releaseDate', () => {
      const byTitle = filterAndSortGames(
        sampleGames,
        { ...createDefaultFilterCriteria(), search: '  mario  ' },
        noFavs,
      );
      expect(byTitle.map((g) => g.id)).toEqual(['snes-smw']);

      const byGenre = filterAndSortGames(
        sampleGames,
        { ...createDefaultFilterCriteria(), search: 'stealth' },
        noFavs,
      );
      expect(byGenre.map((g) => g.id)).toEqual(['psx-metal-gear']);

      const byDev = filterAndSortGames(
        sampleGames,
        { ...createDefaultFilterCriteria(), search: 'NINTENDO' },
        noFavs,
      );
      expect(byDev.map((g) => g.id)).toEqual(['snes-smw', 'nes-zelda']);

      const byYear = filterAndSortGames(
        sampleGames,
        { ...createDefaultFilterCriteria(), search: '1992' },
        noFavs,
      );
      expect(byYear.map((g) => g.id)).toEqual(['genesis-sonic']);
    });

    it('should combine multiple filters together', () => {
      const favs = new Set(['gba-pokemon-br', 'genesis-sonic']);
      const criteria: CatalogFilterCriteria = {
        system: 'genesis',
        genre: 'platform',
        ptBrOnly: true,
        multiplayerOnly: true,
        favoritesOnly: true,
        search: 'sega',
        sort: 'title-asc',
      };
      const result = filterAndSortGames(sampleGames, criteria, (id) => favs.has(id));
      expect(result.map((g) => g.id)).toEqual(['genesis-sonic']);
    });

    it('should sort by saves-first putting hasSramSave first then title-asc', () => {
      const criteria: CatalogFilterCriteria = {
        ...createDefaultFilterCriteria(),
        sort: 'saves-first',
      };
      const result = filterAndSortGames(sampleGames, criteria, noFavs);
      expect(result.map((g) => g.id)).toEqual([
        'gba-pokemon-br',
        'snes-smw',
        'snes-chrono-br',
        'psx-metal-gear',
        'genesis-sonic',
        'nes-zelda',
      ]);
    });

    it('should sort by favorites-first putting favorites first then title-asc', () => {
      const favs = new Set(['nes-zelda', 'genesis-sonic']);
      const criteria: CatalogFilterCriteria = {
        ...createDefaultFilterCriteria(),
        sort: 'favorites-first',
      };
      const result = filterAndSortGames(sampleGames, criteria, (id) => favs.has(id));
      expect(result.map((g) => g.id)).toEqual([
        'genesis-sonic',
        'nes-zelda',
        'snes-chrono-br',
        'psx-metal-gear',
        'gba-pokemon-br',
        'snes-smw',
      ]);
    });

    it('should preserve relative order on equal sort keys (stable sort)', () => {
      const dupGames: CatalogGameLike[] = [
        { id: 'first', system: 'nes', title: 'Alpha', fileName: 'a1.nes' },
        { id: 'second', system: 'snes', title: 'Alpha', fileName: 'a2.sfc' },
        { id: 'third', system: 'gba', title: 'Alpha', fileName: 'a3.gba' },
      ];
      const result = filterAndSortGames(dupGames, createDefaultFilterCriteria(), noFavs);
      expect(result.map((g) => g.id)).toEqual(['first', 'second', 'third']);
    });
  });

  describe('countActiveFilters', () => {
    it('should return 0 for default criteria', () => {
      expect(countActiveFilters(createDefaultFilterCriteria())).toBe(0);
    });

    it('should ignore whitespace-only search and sort changes', () => {
      const criteria: CatalogFilterCriteria = {
        ...createDefaultFilterCriteria(),
        search: '   \t\n ',
        sort: 'saves-first',
      };
      expect(countActiveFilters(criteria)).toBe(0);
    });

    it('should count each active filter up to 6', () => {
      expect(
        countActiveFilters({
          system: 'snes',
          genre: 'all',
          ptBrOnly: false,
          multiplayerOnly: false,
          favoritesOnly: false,
          search: '',
          sort: 'title-asc',
        }),
      ).toBe(1);

      expect(
        countActiveFilters({
          system: 'snes',
          genre: 'RPG',
          ptBrOnly: true,
          multiplayerOnly: true,
          favoritesOnly: true,
          search: 'chrono',
          sort: 'favorites-first',
        }),
      ).toBe(6);
    });
  });

  describe('paginateItems', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];

    it('should return initial slice with remaining count and hasMore=true', () => {
      expect(paginateItems(items, 2)).toEqual({
        visible: ['a', 'b'],
        hasMore: true,
        remaining: 3,
      });
    });

    it('should handle visibleCount >= items.length with hasMore=false and remaining=0', () => {
      expect(paginateItems(items, 5)).toEqual({
        visible: ['a', 'b', 'c', 'd', 'e'],
        hasMore: false,
        remaining: 0,
      });
      expect(paginateItems(items, 100)).toEqual({
        visible: ['a', 'b', 'c', 'd', 'e'],
        hasMore: false,
        remaining: 0,
      });
    });

    it('should clamp negative or zero visibleCount to 0', () => {
      expect(paginateItems(items, 0)).toEqual({
        visible: [],
        hasMore: true,
        remaining: 5,
      });
      expect(paginateItems(items, -10)).toEqual({
        visible: [],
        hasMore: true,
        remaining: 5,
      });
    });

    it('should handle empty items list cleanly', () => {
      expect(paginateItems([], 60)).toEqual({
        visible: [],
        hasMore: false,
        remaining: 0,
      });
    });
  });
});
