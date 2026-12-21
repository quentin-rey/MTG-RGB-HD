import { describe, expect, it } from 'vitest';

import { TileCache } from './tileCache';

const tile = (name: string) => ({ name }) as unknown as HTMLCanvasElement;

describe('TileCache', () => {
  it('drops the least recently used tile past its limit', () => {
    const cache = new TileCache(2);
    const [a, b, c] = ['a', 'b', 'c'].map(tile);
    cache.set('a', a);
    cache.set('b', b);
    expect(cache.get('a')).toBe(a);
    cache.set('c', c);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(a);
    expect(cache.get('c')).toBe(c);
  });

  it('counts a tile written twice once, and empties', () => {
    const cache = new TileCache(2);
    cache.set('a', tile('a'));
    const again = tile('a again');
    cache.set('a', again);
    cache.set('b', tile('b'));
    expect(cache.get('a')).toBe(again);
    cache.clear();
    expect(cache.get('a')).toBeUndefined();
  });
});
