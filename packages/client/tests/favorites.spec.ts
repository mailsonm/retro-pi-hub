// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { FavoritesService } from '../src/services/favorites.service.js';

describe('Seam: FavoritesService & LocalStorage Persistence', () => {
  let favoritesService: FavoritesService;

  beforeEach(() => {
    localStorage.clear();
    favoritesService = new FavoritesService();
  });

  it('should initialize with empty favorites if localStorage is empty', () => {
    expect(favoritesService.getFavorites()).toEqual([]);
    expect(favoritesService.getFavoritesCount()).toBe(0);
    expect(favoritesService.isFavorite('snes-smw')).toBe(false);
  });

  it('should handle corrupt or invalid JSON in localStorage gracefully', () => {
    localStorage.setItem('hub_favorites', 'invalid-json{{');
    const service = new FavoritesService();
    expect(service.getFavorites()).toEqual([]);
    expect(service.getFavoritesCount()).toBe(0);
  });

  it('should add a game to favorites and persist in localStorage', () => {
    const added = favoritesService.addFavorite('snes-smw');
    expect(added).toBe(true);
    expect(favoritesService.isFavorite('snes-smw')).toBe(true);
    expect(favoritesService.getFavoritesCount()).toBe(1);
    expect(favoritesService.getFavorites()).toContain('snes-smw');

    // Confirm persisted in localStorage
    const stored = JSON.parse(localStorage.getItem('hub_favorites') || '[]');
    expect(stored).toContain('snes-smw');
  });

  it('should not duplicate games when adding multiple times', () => {
    favoritesService.addFavorite('snes-smw');
    const addedAgain = favoritesService.addFavorite('snes-smw');
    expect(addedAgain).toBe(false);
    expect(favoritesService.getFavoritesCount()).toBe(1);
  });

  it('should remove a game from favorites and update localStorage', () => {
    favoritesService.addFavorite('snes-smw');
    favoritesService.addFavorite('gba-pokemon');
    expect(favoritesService.getFavoritesCount()).toBe(2);

    const removed = favoritesService.removeFavorite('snes-smw');
    expect(removed).toBe(true);
    expect(favoritesService.isFavorite('snes-smw')).toBe(false);
    expect(favoritesService.isFavorite('gba-pokemon')).toBe(true);
    expect(favoritesService.getFavoritesCount()).toBe(1);

    const stored = JSON.parse(localStorage.getItem('hub_favorites') || '[]');
    expect(stored).not.toContain('snes-smw');
    expect(stored).toContain('gba-pokemon');
  });

  it('should toggle favorite status (add if missing, remove if present)', () => {
    // 1. Toggle when not favorite -> becomes favorite (true)
    const status1 = favoritesService.toggleFavorite('psx-chrono-cross');
    expect(status1).toBe(true);
    expect(favoritesService.isFavorite('psx-chrono-cross')).toBe(true);
    expect(favoritesService.getFavoritesCount()).toBe(1);

    // 2. Toggle when already favorite -> removed (false)
    const status2 = favoritesService.toggleFavorite('psx-chrono-cross');
    expect(status2).toBe(false);
    expect(favoritesService.isFavorite('psx-chrono-cross')).toBe(false);
    expect(favoritesService.getFavoritesCount()).toBe(0);
  });

  it('should clear all favorites', () => {
    favoritesService.addFavorite('game-1');
    favoritesService.addFavorite('game-2');
    expect(favoritesService.getFavoritesCount()).toBe(2);

    favoritesService.clear();
    expect(favoritesService.getFavoritesCount()).toBe(0);
    expect(favoritesService.getFavorites()).toEqual([]);
    expect(localStorage.getItem('hub_favorites')).toBe('[]');
  });
});
