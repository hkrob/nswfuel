/**
 * Every 30 minutes: get all NSW fuel prices once, and save them for everyone. The body is saved as it came, not
 * parsed, to stay inside the free plan's 10 ms of CPU. 48 calls a day, about 1,490 a month, of the free 2,500.
 */
import { LAST_ERROR, watch } from './watch.js';

const API = 'https://api.onegov.nsw.gov.au';
const TOKEN = 'token';

export const sydneyDay = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(now);

/** "31/12/2026 10:22:05 AM", in UTC, as the API wants it. */
export function stamp(now) {
  const p = (n) => String(n).padStart(2, '0');
  const h = now.getUTCHours();
  return `${p(now.getUTCDate())}/${p(now.getUTCMonth() + 1)}/${now.getUTCFullYear()} ${p(h % 12 || 12)}:${p(now.getUTCMinutes())}:${p(now.getUTCSeconds())} ${h < 12 ? 'AM' : 'PM'}`;
}

async function newToken(env) {
  const r = await fetch(`${API}/oauth/client_credential/accesstoken?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${btoa(`${env.NSW_API_KEY}:${env.NSW_API_SECRET}`)}` },
    redirect: 'manual',
  });
  if (!r.ok) throw new Error(`Token request failed: HTTP ${r.status}`);
  const t = await r.json();
  if (!t.access_token) throw new Error('Token request failed: no token in the answer');
  // An hour spare, and never less than a minute (KV's own minimum).
  await env.TOKENS.put(TOKEN, t.access_token, { expirationTtl: Math.max(60, Number(t.expires_in || 0) - 3600) });
  return t.access_token;
}

const getPrices = (env, token, now) => fetch(`${API}/FuelPriceCheck/v1/fuel/prices`, {
  headers: {
    Authorization: `Bearer ${token}`, apikey: env.NSW_API_KEY, transactionid: crypto.randomUUID(), requesttimestamp: stamp(now),
    'Content-Type': 'application/json; charset=utf-8',
  },
  redirect: 'manual', // Never carry the key to another address.
});

/** An error page can come with status 200: the real list starts like this and is far bigger. */
export function looksRight(bytes) {
  const s = new TextDecoder();
  return bytes.byteLength > 200_000 && s.decode(bytes.slice(0, 12)) === '{"stations":' && s.decode(bytes.slice(-2)).trim().endsWith('}');
}

export async function run(env, now) {
  if (!env.NSW_API_KEY || !env.NSW_API_SECRET) throw new Error('Set the secrets NSW_API_KEY and NSW_API_SECRET on this Worker');
  const saved = await env.TOKENS.get(TOKEN);
  let r = await getPrices(env, saved ?? await newToken(env), now);
  if (r.status === 401 && saved) r = await getPrices(env, await newToken(env), now);
  if (!r.ok) throw new Error(`Price request failed: HTTP ${r.status}`);
  const body = await r.arrayBuffer();
  if (!looksRight(body)) throw new Error(`Not a price list (${body.byteLength} bytes): kept the last one`);
  const meta = (maxAge) => ({ httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: `public, max-age=${maxAge}` } });
  await env.DATA.put('live/latest.json', body, meta(60));
  // One file a day, overwritten: the last run leaves the day's closing prices for the nightly job.
  await env.DATA.put(`snapshots/${sydneyDay(now)}.json`, body, meta(3600));
  console.log(`Saved ${body.byteLength} bytes`);
}

export default {
  async scheduled(event, env) {
    const now = new Date(event.scheduledTime);
    // First, and apart from the prices: neither can stop the other.
    try { await watch(env, now); } catch (e) { console.error(`Alert check failed: ${e.message}`); }
    try { await run(env, now); } catch (e) {
      await env.TOKENS.put(LAST_ERROR, `${now.toISOString()} ${e.message}`);
      throw e;
    }
  },
};
