import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JavaScript, so that the dashboard shows the same code as the repo
import { looksRight, run, stamp, sydneyDay } from '../src/index.js';

const good = `{"stations":[${'"x",'.repeat(60_000)}"x"],"prices":[]}`;
const now = new Date('2026-12-31T13:30:00Z');

function setup(answers: { token?: string; prices: [number, string][] }, saved: string | null = null) {
  const kv = new Map(saved ? [['token', saved]] : []);
  const puts: string[] = [];
  const calls: { url: string; auth: string }[] = [];
  vi.stubGlobal('fetch', async (url: string, o: { headers: Record<string, string>; redirect: string }) => {
    expect(o.redirect).toBe('manual');
    calls.push({ url, auth: o.headers.Authorization });
    if (url.includes('accesstoken')) return Response.json({ access_token: 'new', expires_in: '43199' });
    const [status, body] = answers.prices.shift()!;
    return new Response(body, { status });
  });
  const env = {
    NSW_API_KEY: 'k', NSW_API_SECRET: 's',
    TOKENS: { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => { kv.set(k, v); } },
    DATA: { put: async (k: string) => { puts.push(k); } },
  };
  return { env, puts, calls, kv };
}
afterEach(() => vi.unstubAllGlobals());

describe('price worker', () => {
  it('saves the latest list and the Sydney day', async () => {
    const s = setup({ prices: [[200, good]] });
    await run(s.env, now);
    expect(s.puts).toEqual(['live/latest.json', 'snapshots/2027-01-01.json']);
  });
  it('uses the saved token without asking for another', async () => {
    const s = setup({ prices: [[200, good]] }, 'old');
    await run(s.env, now);
    expect(s.calls.map((c) => c.auth)).toEqual(['Bearer old']);
  });
  it('gets a new token once when the saved one is refused', async () => {
    const s = setup({ prices: [[401, ''], [200, good]] }, 'old');
    await run(s.env, now);
    expect(s.calls.at(-1)!.auth).toBe('Bearer new');
    expect(s.kv.get('token')).toBe('new');
  });
  it('keeps the last list when the answer is an error or not a price list', async () => {
    for (const a of [[500, ''], [302, ''], [200, '<html>Sorry</html>'], [200, good.slice(0, -5)]] as [number, string][]) {
      const s = setup({ prices: [a] }, 'old');
      await expect(run(s.env, now)).rejects.toThrow();
      expect(s.puts).toEqual([]);
    }
  });
  it('says which secrets are missing', async () => {
    await expect(run({}, now)).rejects.toThrow('NSW_API_KEY');
  });
  it('writes times as the API wants them', () => {
    expect(stamp(new Date('2026-12-31T00:05:09Z'))).toBe('31/12/2026 12:05:09 AM');
    expect(stamp(new Date('2026-12-31T13:05:09Z'))).toBe('31/12/2026 01:05:09 PM');
    expect(sydneyDay(new Date('2026-07-01T14:30:00Z'))).toBe('2026-07-02');
    expect(looksRight(new TextEncoder().encode(good).buffer)).toBe(true);
  });
});
