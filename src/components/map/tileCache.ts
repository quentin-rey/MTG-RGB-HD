/** Tiles kept per canvas layer. */
const TILE_CACHE_LIMIT = 320;

/**
 * Computed tiles of a canvas layer, so panning back or switching the layer on again redraws them
 * without a request or a pixel pass. The least recently used go first: a `Map` iterates in
 * insertion order, and a tile read or written is put back at the end.
 */
export class TileCache {
  private readonly tiles = new Map<string, HTMLCanvasElement>();
  private readonly limit: number;

  constructor(limit = TILE_CACHE_LIMIT) {
    this.limit = limit;
  }

  get(key: string): HTMLCanvasElement | undefined {
    const tile = this.tiles.get(key);
    if (tile) this.set(key, tile);
    return tile;
  }

  set(key: string, tile: HTMLCanvasElement) {
    this.tiles.delete(key);
    this.tiles.set(key, tile);
    for (const oldest of this.tiles.keys()) {
      if (this.tiles.size <= this.limit) break;
      this.tiles.delete(oldest);
    }
  }

  clear() {
    this.tiles.clear();
  }
}
