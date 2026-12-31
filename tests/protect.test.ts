import { afterEach, expect, it, vi } from 'vitest';
import { isProtected, protect, protectAfterSave } from '../src/data/protect';

function browser(o: { persisted?: boolean; state?: string; answer?: boolean }) {
  const kept = new Map<string, string>();
  const persist = vi.fn(async () => o.answer ?? false);
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  vi.stubGlobal('navigator', { storage: { persist, persisted: async () => o.persisted ?? false }, permissions: { query: async () => ({ state: o.state ?? 'prompt' }) } });
  return { persist, o };
}
afterEach(() => vi.unstubAllGlobals());

it('asks at the first save, and never again by itself', async () => {
  const b = browser({});
  await protectAfterSave(); await protectAfterSave();
  expect(b.persist).toHaveBeenCalledTimes(1);
});
it('asks again when the browser can say yes without a question', async () => {
  const b = browser({});
  await protectAfterSave(); b.o.state = 'granted'; await protectAfterSave();
  expect(b.persist).toHaveBeenCalledTimes(2);
});
it('does not ask when the data is already protected', async () => {
  const b = browser({ persisted: true }); await protectAfterSave(); expect(b.persist).not.toHaveBeenCalled();
});
it('copes with a browser that has no such feature', async () => {
  vi.stubGlobal('navigator', {});
  expect(await isProtected()).toBeNull(); expect(await protect()).toBe(false);
  await expect(protectAfterSave()).resolves.toBeUndefined();
});
