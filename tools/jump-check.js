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
    section('time', async () => print('new iPhone by hour, 28.12 from 18:00', ['day and hour', 'new iPhone'], await hogql(`SELECT formatDateTime(toStartOfHour(t0), '%d.%m %H:00'), count() FROM (${NEW}) WHERE t0 >= toDateTime('2026-12-28 18:00:00', 'Asia/Jerusalem') GROUP BY 1 ORDER BY 1`))),
    section('days', async () => print('iPhone, Israel, by join day', ['day', 'people', 'to 18:00', 'finished a lesson by now'], await hogql(`SELECT n.d0, uniq(e.person_id), uniqIf(e.person_id, toHour(n.t0) < 18), uniqIf(e.person_id, e.event = 'lesson_completed') FROM events e JOIN (${N2}) n ON e.person_id = n.person_id WHERE n.d0 >= toDate('2026-12-27') GROUP BY 1 ORDER BY 1`))),
    section('back', async () => print('the people of 28.12 since midnight', ['opened the app again on 29.12'], await hogql(`SELECT uniq(e.person_id) FROM events e JOIN (${N2}) n ON e.person_id = n.person_id WHERE n.d0 = toDate('${DAY}') AND e.event IN ('app_opened', 'day_started') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = toDate('2026-12-29')`))),
    section('android', async () => {
      const AAPP = `(${P('source')} = 'android' OR ${P('surface')} = 'android_app')`, AND = `(${P('$os')} = 'Android' OR ${P('platform')} = 'android')`;
      const HOME = `(${AND} AND NOT ${AAPP} AND ((event = 'app_installed' AND ${P('method')} IN ('appinstalled', 'first_standalone_open')) OR ${P('surface')} IN ('android_pwa', 'pwa', 'android_home', 'home_screen') OR ${P('standalone')} = 'true'))`;
      print('Android home screen, the same rule as on 25.12, Israel', ['people since 1.10', 'added by 25.12 08:27', 'added today', 'added since midnight 29.12'], await hogql(`SELECT count(), countIf(th < toDateTime('2026-12-25 08:27:00', 'Asia/Jerusalem')), countIf(toDate(th) = toDate('${DAY}')), countIf(toDate(th) = toDate('2026-12-29')) FROM (SELECT person_id, argMinIf(${P('$geoip_country_code')}, timestamp, ${R.OPEN}) AS c, min(${IL}) AS t0, minIf(${IL}, ${HOME}) AS th, countIf(${HOME}) AS hs, countIf(${R.OPEN}) AS n FROM events WHERE timestamp >= toDateTime('2026-10-01 00:00:00') AND ${T} GROUP BY person_id) WHERE c = 'IL' AND hs > 0 AND n > 0`));
    }),
    section('others', async () => print('today, new, Israel, not the iPhone app: opened the app itself, or only saw the dribit.app page', ['opened the app', 'people', 'Android', 'iPhone', 'computer or other'], await hogql(`SELECT n > 0, count(), countIf(an), countIf(NOT an AND ip), countIf(NOT an AND NOT ip) FROM (SELECT person_id, min(${IL}) AS t0, argMin(${P('$geoip_country_code')}, timestamp) AS c, max(${IOS_APP}) AS ia, countIf(${R.OPEN}) AS n, max(${P('$os')} = 'Android' OR ${P('platform')} = 'android') AS an, max(${P('$os')} = 'iOS' OR ${P('platform')} = 'ios') AS ip FROM events WHERE timestamp >= toDateTime('2026-10-01 00:00:00') AND ${T} GROUP BY person_id) WHERE c = 'IL' AND NOT ia AND toDate(t0) = toDate('${DAY}') GROUP BY 1`)))
  ]);
})().catch((e) => { console.error(e); process.exit(1); });
// count 11:24
// count 14:59
// count 15:12
// count 15:41
// count 16:21
// count 19:11
// count 20:06
// count 01:44
