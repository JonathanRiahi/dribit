/* one-off, not for main: who are the new iPhone people of 28.12. Counts only. */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');
const R = require('./retention-def');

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
const print = (title, head, rows) => {
  console.log(`\n=== ${title} ===`);
  console.log('  ' + head.join(' | '));
  for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === undefined || x === '' ? '-' : String(x))).join(' | '));
};
async function section(name, fn) {
  try { await fn(); } catch (e) { console.log(`\n=== ${name} === FAILED: ${String(e.message || e).slice(0, 400)}`); process.exitCode = 1; }
}


const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const P = (k) => `toString(properties.${k})`;
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const DAY = '2026-12-28';
(async () => {
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  console.log('Jump check. Now: ' + (await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`))[0][0]);
  const T = (await loadTeam(hogql)).not();
  const PP = `SELECT person_id, min(${IL}) AS t0, toDate(min(${IL})) AS d0, max(${IL}) AS t1, count() AS ev, uniq(distinct_id) AS dids,
      argMin(${P('$geoip_country_code')}, timestamp) AS c, max(${IOS_APP}) AS ia,
      argMin(${P('$geoip_city_name')}, timestamp) AS city, argMin(${P('$ip')}, timestamp) AS ip,
      argMin(${P('$os_version')}, timestamp) AS osv, argMin(concat(${P('$screen_width')}, 'x', ${P('$screen_height')}), timestamp) AS scr,
      argMin(${P('app_version')}, timestamp) AS v0, argMax(${P('acquisition_source')}, timestamp) AS src, argMax(${P('acquisition_detail')}, timestamp) AS det,
      uniqIf(${P('session_id')}, ${P('session_id')} NOT IN ('', 'null')) AS ses, max(toFloat(${P('session_sec')})) AS sec,
      countIf(event = 'first_open') AS fo, countIf(event = 'app_opened') AS ao, countIf(event = 'lesson_started') AS ls, countIf(event = 'lesson_completed') AS lc, countIf(event = 'question_answered') AS qa,
      max(toFloat(${P('day_n')})) AS dn, max(toFloat(${P('xp_total')})) AS xp
    FROM events WHERE timestamp >= toDateTime('2026-10-01 00:00:00') AND ${T} GROUP BY person_id`;
  const NEW = `SELECT *, if(d0 = toDate('${DAY}'), 'today', if(d0 >= toDate('2026-12-20'), '20-27.12', '19.11-19.12')) AS w FROM (${PP}) WHERE c = 'IL' AND ia AND d0 >= toDate('2026-11-19')`;
  const by = (name, e, lim) => section(name, async () => print(name, ['when', 'value', 'people'], await hogql(`SELECT w, v, n FROM (SELECT w, ${e} AS v, count() AS n FROM (${NEW}) GROUP BY w, v) ORDER BY w DESC, n DESC LIMIT ${lim || 60}`)));

  const N2 = `SELECT person_id, w, d0, t0 FROM (${NEW})`;
  const J = (ev) => `events e JOIN (${N2}) n ON e.person_id = n.person_id WHERE ${ev} AND toDate(${IL}) = n.d0`;
  const PIP = P('$ip');

  // one row per new person with the settings of the first open, and the arrival before and after
  const BASE = `SELECT n.w AS w, n.t0 AS t0, n.d0 AS d0, e.person_id AS pid, argMinIf(${P('lang')}, e.timestamp, e.event = 'app_opened') AS lang, argMinIf(${P('dark_mode')}, e.timestamp, e.event = 'app_opened') AS dark,
      argMin(concat(${P('$screen_width')}, 'x', ${P('$screen_height')}), e.timestamp) AS scr, argMin(coalesce(${P('$geoip_city_name')}, ''), e.timestamp) AS city,
      count() AS ev, max(toFloat(${P('session_sec')})) AS sec, countIf(e.event = 'lesson_completed') AS lc, countIf(e.event = 'tool_opened') AS tl, countIf(e.event = 'question_answered') AS qa, countIf(e.event = 'question_answered' AND ${P('correct')} = 'true') AS ok,
      countIf(e.event = 'install_attribution') AS ap, uniq(${P('$geoip_city_name')}) AS cities, countIf(e.event = 'tool_opened' AND ${P('tool_id')} = 'discharge') AS gr
    FROM ${J('1 = 1')} GROUP BY 1, 2, 3, 4`;
  await Promise.all([
    section('ip', async () => print('does PostHog keep the network address at all (events of today)', ['events', 'with an address'], await hogql(`SELECT count(), countIf(position(coalesce(${PIP}, ''), '.') > 0 OR position(coalesce(${PIP}, ''), ':') > 0) FROM events WHERE timestamp >= toDateTime('2026-12-27 22:00:00')`))),
    section('pairs', async () => {
      const r = await hogql(`SELECT w, toUnixTimestamp(t0), scr, coalesce(lang, ''), coalesce(dark, ''), city, ev, sec, lc, tl, qa, ap FROM (${BASE}) ORDER BY t0`);
      for (const w of ['today', '20-27.12', '19.11-19.12']) {
        const x = r.filter((y) => y[0] === w); let near = 0, twin = 0, thin = 0, app = 0; const inPair = new Set();
        for (let i = 1; i < x.length; i++) if (x[i][1] - x[i - 1][1] < 5) { near++; inPair.add(i); inPair.add(i - 1); if ([2, 3, 4, 5].every((k) => x[i][k] === x[i - 1][k])) twin++; }
        inPair.forEach((i) => { if (x[i][6] < 10) thin++; if (x[i][11] > 0) app++; });
        // expected by chance: the same number of people in each 10 minutes, placed at random inside them
        let exp = 0; const T = 400;
        for (let t = 0; t < T; t++) { const z = x.map((y) => Math.floor(y[1] / 600) * 600 + Math.random() * 600).sort((p, q) => p - q); for (let i = 1; i < z.length; i++) if (z[i] - z[i - 1] < 5) exp++; }
        print('arrivals less than 5 seconds apart: ' + w, ['people', 'pairs', 'pairs expected by chance', 'pairs with the same screen, language, colours and city', 'people in pairs', 'of them under 10 events', 'of them Apple answered'], [[x.length, near, (exp / T).toFixed(1), twin, inPair.size, thin, app]]);
      }
    }),
    section('city', async () => print('people with and without a city', ['when', 'city known', 'people', 'finished a lesson', 'opened a tool', 'answers', '% right', 'median sec in the app', 'median events', 'Hebrew', 'Apple answered', 'under 10 events'], await hogql(`SELECT w, city NOT IN ('', 'null') AS k, count(), countIf(lc > 0), countIf(tl > 0), sum(qa), round(100 * sum(ok) / sum(qa)), median(sec), median(ev), countIf(startsWith(lang, 'he')), countIf(ap > 0), countIf(ev < 10) FROM (${BASE}) GROUP BY w, k ORDER BY w DESC, k`))),
    section('city days', async () => print('share without a city by joining day (all devices, Israel)', ['day', 'people', 'no city'], await hogql(`SELECT d0, count(), countIf(coalesce(city, '') IN ('', 'null')) FROM (${PP}) WHERE c = 'IL' AND d0 >= toDate('2026-12-12') GROUP BY 1 ORDER BY 1`))),
    section('regulars', async () => print('older iPhone people active today: city known or not', ['people', 'no city'], await hogql(`SELECT count(), countIf(cn = '' OR cn = 'null') FROM (SELECT person_id, argMax(coalesce(${P('$geoip_city_name')}, ''), timestamp) AS cn, argMax(${P('$geoip_country_code')}, timestamp) AS cc FROM events WHERE timestamp >= toDateTime('2026-12-27 22:00:00') AND ${IOS_APP} AND ${T} AND person_id IN (SELECT person_id FROM (${PP}) WHERE d0 < toDate('${DAY}')) GROUP BY person_id) WHERE cc = 'IL'`))),
    section('thin', async () => print('today: people who did almost nothing', ['under 10 events', 'of them no city', 'of them Apple answered', 'joined in the last 10 minutes'], await hogql(`SELECT countIf(ev < 10), countIf(ev < 10 AND city IN ('', 'null')), countIf(ev < 10 AND ap > 0), countIf(ev < 10 AND t0 > toTimeZone(now(), 'Asia/Jerusalem') - INTERVAL 10 MINUTE) FROM (${BASE}) WHERE w = 'today'`))),
    section('web', async () => print('dribit.app and web today against earlier days: who sent them', ['day', 'referrer', 'people'], await hogql(`SELECT toDate(${IL}) AS d, coalesce(nullIf(${P('$referring_domain')}, ''), '?') AS rf, uniq(person_id) AS n FROM events WHERE timestamp >= toDateTime('2026-12-24 22:00:00') AND ${T} AND NOT ${IOS_APP} AND ${P('$geoip_country_code')} = 'IL' GROUP BY d, rf HAVING n >= 2 ORDER BY d, n DESC`))),
    section('first', async () => print('today: first tool they opened, before and after the video went up (07:08)', ['after 07:08', 'people', 'opened the grant tool', 'other tool only', 'no tool'], await hogql(`SELECT t0 >= toDateTime('2026-12-28 07:08:00', 'Asia/Jerusalem'), count(), countIf(gr > 0), countIf(gr = 0 AND tl > 0), countIf(tl = 0) FROM (${BASE}) WHERE w = 'today' GROUP BY 1 ORDER BY 1`))),
    section('after0837', async () => print('today: joined before and after 08:37 (496 views then)', ['after 08:37', 'people'], await hogql(`SELECT t0 >= toDateTime('2026-12-28 08:37:56', 'Asia/Jerusalem'), count() FROM (${BASE}) WHERE w = 'today' GROUP BY 1 ORDER BY 1`)))
  ]);
})().catch((e) => { console.error(e); process.exit(1); });
