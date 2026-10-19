/**
 * Retro-Pi Hub Favorites Service
 * Manages user game favorites with persistence in browser localStorage.
 */

export class FavoritesService {
  private readonly storageKey: string;
  private favoritesSet: Set<string>;

  constructor(storageKey: string = 'hub_favorites') {
    this.storageKey = storageKey;
    this.favoritesSet = new Set<string>();
    this.load();
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.favoritesSet = new Set(parsed.filter(id => typeof id === 'string'));
          return;
        }
      }
    } catch {
      // Ignore JSON parse errors or access exceptions
    }
    this.favoritesSet = new Set<string>();
  }

  private save(): void {
    try {
      const arr = Array.from(this.favoritesSet);
      localStorage.setItem(this.storageKey, JSON.stringify(arr));
    } catch {
      // Ignore localStorage quota or disabled exceptions
    }
  }

  public isFavorite(gameId: string): boolean {
    if (!gameId) return false;
    return this.favoritesSet.has(gameId);
  }

  public addFavorite(gameId: string): boolean {
    if (!gameId || this.favoritesSet.has(gameId)) return false;
    this.favoritesSet.add(gameId);
    this.save();
    return true;
  }

  public removeFavorite(gameId: string): boolean {
    if (!gameId || !this.favoritesSet.has(gameId)) return false;
    this.favoritesSet.delete(gameId);
    this.save();
    return true;
  }

  public toggleFavorite(gameId: string): boolean {
    if (this.isFavorite(gameId)) {
      this.removeFavorite(gameId);
      return false;
    } else {
      this.addFavorite(gameId);
      return true;
    }
  }

  public getFavorites(): string[] {
    return Array.from(this.favoritesSet);
  }

  public getFavoritesCount(): number {
    return this.favoritesSet.size;
  }

  public clear(): void {
    this.favoritesSet.clear();
    this.save();
  }
}
