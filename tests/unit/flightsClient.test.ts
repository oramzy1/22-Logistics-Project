import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../Backend/src/lib/redis', () => ({ cacheGet: async () => null, cacheSet: async () => {}, cacheDel: async () => {} }));

import { fetchFlights as realFetchFlights } from '../../Backend/src/lib/flights/aerodatabox';

const leg = () => ({ number: 'P4 7191', status: 'Expected', departure: { airport: { iata: 'ABV' } }, arrival: { airport: { iata: 'PHC' } } });

describe('AeroDataBox client', () => {
  const ok = (body: unknown, status = 200) => async () => ({ status, ok: status < 400, json: async () => body });
  beforeEach(() => {
    process.env.AERODATABOX_API_KEY = 'test-key';
    delete process.env.AERODATABOX_PROVIDER;
  });

  it('calls API.market with its key header by default', async () => {
    const f = vi.fn(ok([leg()]));
    const list = await realFetchFlights('P47191', '2030-12-25', { fresh: true, fetchImpl: f });
    expect(list).toHaveLength(1);
    const [url, init] = f.mock.calls[0] as any;
    expect(url).toBe('https://prod.api.market/api/v1/aedbx/aerodatabox/flights/number/P47191/2030-12-25?withAircraftImage=false&withLocation=false&dateLocalRole=Both');
    expect(init.headers['x-api-market-key']).toBe('test-key');
  });
  it('can use RapidAPI instead', async () => {
    process.env.AERODATABOX_PROVIDER = 'rapidapi';
    const f = vi.fn(ok([]));
    await realFetchFlights('P47191', '2030-12-25', { fresh: true, fetchImpl: f });
    const [url, init] = f.mock.calls[0] as any;
    expect(url).toMatch(/^https:\/\/aerodatabox\.p\.rapidapi\.com\/flights\/number\/P47191\//);
    expect(init.headers['X-RapidAPI-Key']).toBe('test-key');
  });
  it('treats 204/404 as "not found" and explains 429 and missing keys', async () => {
    expect(await realFetchFlights('P47191', '2030-12-25', { fresh: true, fetchImpl: ok(null, 204) })).toEqual([]);
    expect(await realFetchFlights('P47191', '2030-12-25', { fresh: true, fetchImpl: ok(null, 404) })).toEqual([]);
    await expect(realFetchFlights('P47191', '2030-12-25', { fresh: true, fetchImpl: ok(null, 429) })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(realFetchFlights('P47191', '2030-12-25', { fresh: true, fetchImpl: ok(null, 401) })).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
    delete process.env.AERODATABOX_API_KEY;
    await expect(realFetchFlights('P47191', '2030-12-25', { fresh: true, fetchImpl: ok([]) })).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});

