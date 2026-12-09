/**
 * Retro-Pi Hub Catalog Filter Service
 * Pure filtering, sorting, active-filter counting, and pagination utilities
 * for the browser catalog view (zero external runtime imports).
 */

export type CatalogSortMode = 'title-asc' | 'saves-first' | 'favorites-first';

export interface CatalogFilterCriteria {
  system: string;
  genre: string;
  ptBrOnly: boolean;
  multiplayerOnly: boolean;
  favoritesOnly: boolean;
  search: string;
  sort: CatalogSortMode;
}

export interface CatalogGameLike {
  id: string;
  system: string;
  title: string;
  fileName: string;
  genre?: string;
  developer?: string;
  releaseDate?: string;
  language?: string;
  players?: number;
  hasSramSave?: boolean;
}

const PT_BR_PATTERN = /(\b|_|-)(brazil|brasil|portugu[eê]s|t-por|pt-br)(\b|_|-)/i;

/** Returns a fresh default filter criteria object. */
export function createDefaultFilterCriteria(): CatalogFilterCriteria {
  return {
    system: 'all',
    genre: 'all',
    ptBrOnly: false,
    multiplayerOnly: false,
    favoritesOnly: false,
    search: '',
    sort: 'title-asc',
  };
}

/** Returns true when a game is marked PT-BR or has PT-BR/Brazil tokens in fileName or title. */
export function isPtBrGame(game: CatalogGameLike): boolean {
  if (game.language === 'pt-br') {
    return true;
  }
  const haystack = `${game.fileName ?? ''} ${game.title ?? ''}`;
  return PT_BR_PATTERN.test(haystack);
}

function matchesSearch(game: CatalogGameLike, query: string): boolean {
  if (!query) {
    return true;
  }
  const fields = [game.title, game.genre, game.developer, game.releaseDate];
  return fields.some((field) => typeof field === 'string' && field.toLowerCase().includes(query));
}

function comparePriorityThenTitle(
  aPriority: boolean,
  bPriority: boolean,
  aTitle: string,
  bTitle: string,
): number {
  if (aPriority !== bPriority) {
    return aPriority ? -1 : 1;
  }
  return aTitle.localeCompare(bTitle);
}

/** Filters and stably sorts games according to the active criteria without mutating the input array. */
export function filterAndSortGames<T extends CatalogGameLike>(
  games: readonly T[],
  criteria: CatalogFilterCriteria,
  isFavorite: (id: string) => boolean,
): T[] {
  const genreQuery = criteria.genre !== 'all' ? criteria.genre.toLowerCase() : '';
  const searchQuery = criteria.search.trim().toLowerCase();

  const filtered = games.filter((game) => {
    if (criteria.system !== 'all' && game.system !== criteria.system) {
      return false;
    }
    if (genreQuery && !(game.genre && game.genre.toLowerCase().includes(genreQuery))) {
      return false;
    }
    if (criteria.ptBrOnly && !isPtBrGame(game)) {
      return false;
    }
    if (criteria.multiplayerOnly && !(typeof game.players === 'number' && game.players >= 2)) {
      return false;
    }
    if (criteria.favoritesOnly && !isFavorite(game.id)) {
      return false;
    }
    return matchesSearch(game, searchQuery);
  });

  if (criteria.sort === 'saves-first') {
    return filtered.sort((a, b) =>
      comparePriorityThenTitle(Boolean(a.hasSramSave), Boolean(b.hasSramSave), a.title, b.title),
    );
  }

  if (criteria.sort === 'favorites-first') {
    return filtered.sort((a, b) =>
      comparePriorityThenTitle(Boolean(isFavorite(a.id)), Boolean(isFavorite(b.id)), a.title, b.title),
    );
  }

  return filtered.sort((a, b) => a.title.localeCompare(b.title));
}

/** Counts how many filter criteria differ from defaults (excluding sort order). */
export function countActiveFilters(criteria: CatalogFilterCriteria): number {
  let count = 0;
  if (criteria.system !== 'all') count++;
  if (criteria.genre !== 'all') count++;
  if (criteria.ptBrOnly) count++;
  if (criteria.multiplayerOnly) count++;
  if (criteria.favoritesOnly) count++;
  if (criteria.search.trim().length > 0) count++;
  return count;
}

/** Slices items up to visibleCount (clamped >= 0) and reports remaining items. */
export function paginateItems<T>(
  items: readonly T[],
  visibleCount: number,
): { visible: T[]; hasMore: boolean; remaining: number } {
  const count = Number.isNaN(visibleCount) ? 0 : Math.max(0, Math.floor(visibleCount));
  const visible = items.slice(0, count);
  const remaining = Math.max(0, items.length - visible.length);
  return {
    visible,
    hasMore: remaining > 0,
    remaining,
  };
}
