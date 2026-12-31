/**
 * Emails the owner when the data stops, once a day while it lasts, and once when it works again.
 * It looks at the age of the files, not at errors: that also catches a job that never started.
 */
const HOUR = 3_600_000;
const STATE = 'alerts';
export const LAST_ERROR = 'last-error';
const FROM = { email: 'nswfuel@robcloud.org', name: 'NSW Fuel' };
export const CHECKS = [
  { id: 'prices', file: 'live/latest.json', hours: 3, what: 'Live prices', look: 'Cloudflare dashboard, Workers, nswfuel-prices, Logs' },
  // Every 24 hours, and GitHub has started it 6 hours late.
  { id: 'nightly', file: 'signal.json', hours: 36, what: 'The nightly history job', look: 'https://github.com/hkrob/nswfuel/actions/workflows/nightly.yml' },
];

export async function watch(env, now) {
  if (!env.EMAIL || !env.ALERT_TO) return;
  const saved = await env.TOKENS.get(STATE);
  const was = saved ? JSON.parse(saved) : {};
  const next = {}, lines = [];
  let bad = false;
  for (const c of CHECKS) {
    const file = await env.DATA.head(c.file);
    const age = file ? now - file.uploaded : Infinity;
    if (age > c.hours * HOUR) {
      const due = !was[c.id] || now - was[c.id] >= 24 * HOUR;
      next[c.id] = due ? +now : was[c.id];
      if (!due) continue;
      bad = true;
      const error = c.id === 'prices' ? await env.TOKENS.get(LAST_ERROR) : null;
      lines.push(`${c.what}: ${file ? `no update for ${Math.floor(age / HOUR)} hours` : 'the file is missing'}.${error ? `\nLast error: ${error}` : ''}\nLook at: ${c.look}`);
    } else if (was[c.id]) lines.push(`${c.what}: working again.`);
  }
  if (!saved) lines.push('Failure emails are on. You get one when live prices stop for 3 hours, or when the nightly job has not finished for 36 hours.');
  if (!lines.length) return;
  await env.EMAIL.send({ from: FROM, to: env.ALERT_TO, subject: bad ? 'NSW Fuel: the data has stopped' : saved ? 'NSW Fuel: working again' : 'NSW Fuel: failure emails are on', text: `${lines.join('\n\n')}\n\nhttps://nswfuel.robcloud.org\n` });
  // Saved after the email: when sending fails, the next run tries again.
  await env.TOKENS.put(STATE, JSON.stringify(next));
}
