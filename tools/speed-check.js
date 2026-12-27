/* Speed check (27.12.2026): how long real people wait from opening the app until its first screen (load_ms on app_opened:
   from the start of the page's load to the first render, without the phone's own start of the app before it).
   By place (iPhone app, browser...), first open or a return, app version, network.
   Prints counts and times only, never an id (the Actions log is public). Team devices are left out (tools/team.js).
   Run: node tools/speed-check.js (Actions > Speed check). Env DAYS (default 14). */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const DAYS = Math.min(90, Math.max(1, parseInt(process.env.DAYS, 10) || 14));
const { loadTeam } = require('./team');

async function api(pathname, body) {
  const r = await fetch(PH_API + pathname, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!r.ok) throw new Error(`PostHog ${pathname} answered ${r.status}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 300)}`);
  return r.json();
}
async function hogql(query) {
  const j = await api(`/api/projects/${PROJECT}/query/`, { query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' });
  return j.results || [];
}

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const team = await loadTeam(hogql);
  console.log(`Speed check, app_opened in Israel, last ${DAYS} days. ${team.line()}`);
  const MS = 'toFloat(properties.load_ms)';
  const FIRST = `if(toString(properties.fresh_device) = 'true', 'first open', 'return')`;
  const SURF = 'toString(properties.surface)';
  const BASE = `event = 'app_opened' AND timestamp >= now() - INTERVAL ${DAYS} DAY AND toString(properties.$geoip_country_code) = 'IL'
    AND ${MS} > 0 AND ${MS} < 120000`;
  const COLS = `count(), count(DISTINCT person_id), round(quantile(0.5)(${MS})), round(quantile(0.75)(${MS})), round(quantile(0.9)(${MS})),
    round(100 * countIf(${MS} > 1000) / count()), round(100 * countIf(${MS} > 2000) / count()), round(100 * countIf(${MS} > 3000) / count())`;
  const HEAD = ['opens', 'people', 'half within ms', '75% within', '90% within', '% over 1 s', '% over 2 s', '% over 3 s'];
  const section = async (title, dims, order, where) => {
    try {
      const names = dims.map((_, i) => `d${i}`);
      const rows = await hogql(`SELECT ${dims.map((d, i) => `${d[1]} AS d${i}`).join(', ')}, ${COLS} FROM events
        WHERE ${BASE} AND ${where} GROUP BY ${names.join(', ')} ORDER BY ${order} LIMIT 60`);
      console.log(`\n=== ${title} ===\n  ${dims.map((d) => d[0]).concat(HEAD).join(' | ')}`);
      for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === undefined ? '-' : String(x))).join(' | '));
    } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 300)}`); }
  };
  const users = team.not();
  const place = ['place', SURF], first = ['open', FIRST];
  await section('By place', [place, first], 'd0, d1', users);
  await section('By version, iPhone app', [['version', 'toString(properties.app_version)'], first], 'd0 DESC, d1', `${users} AND ${SURF} = 'ios_app'`);
  await section('By version, browser', [['version', 'toString(properties.app_version)'], first], 'd0 DESC, d1', `${users} AND ${SURF} != 'ios_app'`);
  await section('Before and since the review bank (0.64)', [place, ['bank', `if(toInt(splitByChar('.', toString(properties.app_version))[2]) >= 64, 'since 0.64', 'before')`], first], 'd0, d2, d1', users);
  await section('Source of the open', [place, ['source', 'toString(properties.source)']], 'd0, count() DESC', users);
  // where the waits pile up: a pile right after 1000 ms is the service worker's one-second wait for the network (sw.js)
  const step = ['ms from', `toInt(floor(least(${MS}, 4000) / 100) * 100)`];
  await section('Spread, iPhone app, returns', [step], 'd0', `${users} AND ${SURF} = 'ios_app' AND ${FIRST} = 'return'`);
  await section('Spread, iPhone app, first opens', [step], 'd0', `${users} AND ${SURF} = 'ios_app' AND ${FIRST} = 'first open'`);
  if (team.people) await section('Spread, iPhone app, team', [step], 'd0', `NOT (${users}) AND ${SURF} = 'ios_app'`);
  if (team.people) await section('Team devices', [place, first], 'd0, d1', `NOT (${users})`);
})().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
