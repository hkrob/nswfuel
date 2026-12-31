import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript
import worker from '../src/index.js';
// @ts-expect-error plain JavaScript
import { watch } from '../src/watch.js';

const H = 3_600_000, T0 = Date.parse('2027-01-05T00:00:00Z');
function setup(ages: Record<string, number | null>, state: string | null = '{}') {
  const kv = new Map<string, string>(state === null ? [] : [['alerts', state]]);
  const sent: { to: string; subject: string; text: string }[] = [];
  let t = T0;
  const env = {
    ALERT_TO: 'owner@example.com',
    EMAIL: { send: async (m: (typeof sent)[0]) => { sent.push(m); } },
    TOKENS: { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => { kv.set(k, v); } },
    DATA: { head: async (k: string) => { const a = ages[k]; return a === null || a === undefined ? null : { uploaded: new Date(t - a * H) }; } },
  };
  return { env, kv, sent, ages, at: (h: number) => { t = T0 + h * H; return watch(env, new Date(t)); } };
}
const fine = () => ({ 'live/latest.json': 0.5, 'signal.json': 20 });

describe('failure email', () => {
  it('is quiet while all is well', async () => { const s = setup(fine()); await s.at(0); expect(s.sent).toEqual([]); });
  it('says once that it is on', async () => { const s = setup(fine(), null); await s.at(0); await s.at(1); expect(s.sent.map((m) => m.subject)).toEqual(['NSW Fuel: failure emails are on']); });
  it('reports a stop once a day, with the last error, then the repair', async () => {
    const s = setup({ ...fine(), 'live/latest.json': 3.5 });
    s.kv.set('last-error', 'Price request failed: HTTP 503');
    for (const h of [0, 0.5, 23.5, 24]) await s.at(h);
    expect(s.sent).toHaveLength(2);
    expect(s.sent[0].text).toContain('no update for 3 hours');
    expect(s.sent[0].text).toContain('HTTP 503');
    s.ages['live/latest.json'] = 0.1;
    await s.at(25); await s.at(26);
    expect(s.sent.slice(2).map((m) => m.subject)).toEqual(['NSW Fuel: working again']);
  });
  it('reports a missing file and a late nightly job', async () => {
    const s = setup({ 'live/latest.json': null, 'signal.json': 31 }); await s.at(0);
    expect(s.sent[0].text).toMatch(/missing[\s\S]*no update for 31 hours/);
  });
  it('tries again when the email could not be sent', async () => {
    const s = setup({ ...fine(), 'signal.json': 40 });
    const send = s.env.EMAIL.send;
    s.env.EMAIL.send = async () => { throw new Error('down'); };
    await expect(s.at(0)).rejects.toThrow('down');
    s.env.EMAIL.send = send; await s.at(0.5);
    expect(s.sent).toHaveLength(1);
  });
  it('a broken alert does not stop the prices, and a price error is kept and still fails the run', async () => {
    const s = setup(fine());
    s.env.DATA.head = async () => { throw new Error('R2 down'); };
    await expect(worker.scheduled({ scheduledTime: T0 }, s.env)).rejects.toThrow('NSW_API_KEY');
    expect(s.kv.get('last-error')).toContain('NSW_API_KEY');
  });
});
