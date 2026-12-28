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
    section('share', async () => print('sharing and the discharge calculator results since 10.12, Israel', ['event', 'joined today', 'people', 'times'], await hogql(`SELECT x.ev, p.d0 = toDate('${DAY}'), count(), sum(x.n) FROM (SELECT person_id AS pid, event AS ev, count() AS n FROM events WHERE timestamp >= toDateTime('2026-12-09 22:00:00') AND ${T} AND ${P('$geoip_country_code')} = 'IL' AND ((startsWith(event, 'share_') AND ${P('from')} = 'left_tool') OR (event = 'tool_completed' AND ${P('tool_id')} = 'left_at_discharge')) GROUP BY 1, 2) x JOIN (SELECT person_id AS pid, toDate(min(${IL})) AS d0 FROM events WHERE timestamp >= toDateTime('2026-10-01 00:00:00') GROUP BY 1) p ON x.pid = p.pid GROUP BY 1, 2 ORDER BY 1, 2`))),
    section('arms days', async () => print('test groups by joining week, iPhone Israel, first value ever sent', ['joined', 'copy base', 'copy new', 'end base', 'end new', 'changed group'], await hogql(`SELECT if(n.d0 = toDate('${DAY}'), 'today', 'before'), uniqIf(e.person_id, ${P('rem_copy')} = 'base'), uniqIf(e.person_id, ${P('rem_copy')} = 'new'), uniqIf(e.person_id, ${P('back')} = 'base'), uniqIf(e.person_id, ${P('back')} = 'new'), 0 FROM events e JOIN (${N2}) n ON e.person_id = n.person_id GROUP BY 1`))),
    section('arms hours', async () => print('today by hour: groups copy/end', ['hour', 'base/base', 'base/new', 'new/base', 'new/new', 'devices with more than one group', 'different device ids'], await hogql(`SELECT h, countIf(k = 'base/base'), countIf(k = 'base/new'), countIf(k = 'new/base'), countIf(k = 'new/new'), countIf(u > 1), sum(dd) FROM (SELECT toHour(n.t0) AS h, e.person_id, argMin(concat(${P('rem_copy')}, '/', ${P('back')}), e.timestamp) AS k, uniqIf(${P('rem_copy')}, ${P('rem_copy')} IN ('base', 'new')) AS u, uniq(e.distinct_id) AS dd FROM events e JOIN (${N2}) n ON e.person_id = n.person_id WHERE n.w = 'today' AND ${P('rem_copy')} IN ('base', 'new') AND ${P('back')} IN ('base', 'new') GROUP BY 1, 2) GROUP BY h ORDER BY h`)))
  ]);
})().catch((e) => { console.error(e); process.exit(1); });
