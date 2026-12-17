import { describe, expect, it } from 'vitest';
import { cacheDel, cacheGet, cacheSet } from '../../Backend/src/lib/redis';

describe('cache', () => {
  it('cacheDel clears the in-memory copy, so admin changes show at once', async () => {
    await cacheSet('public:service_areas', { v: 'old' }, 300);
    expect(await cacheGet('public:service_areas')).toEqual({ v: 'old' });
    await cacheDel('public:service_areas');
    expect(await cacheGet('public:service_areas')).toBeNull();

    await cacheSet('a', 1, 300);
    await cacheSet('b', 2, 300);
    await cacheDel(['a', 'b']);
    expect([await cacheGet('a'), await cacheGet('b')]).toEqual([null, null]);
  });
});
