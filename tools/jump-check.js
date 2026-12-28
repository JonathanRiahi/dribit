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
  await Promise.all([
    section('totals', async () => print('all people new today, any country and device', ['country IL', 'iPhone app', 'people'], await hogql(`SELECT c = 'IL', ia, count() FROM (${PP}) WHERE d0 = toDate('${DAY}') GROUP BY 1, 2 ORDER BY 1, 2`))),
    section('health', async () => print('are they whole people: iPhone, IL', ['when', 'people', 'first_open exactly 1', 'first_open 0', 'first_open 2+', 'more than one distinct id', 'different IPs', 'biggest group on one IP', 'median events', 'median longest visit sec', 'median lessons started', 'lessons completed 1+', 'day_n over 0', 'joined with progress (min version seen)'], await hogql(`
      SELECT w, count(), countIf(fo = 1), countIf(fo = 0), countIf(fo > 1), countIf(dids > 1), uniq(ip), max(ipn), median(ev), median(sec), median(ls), countIf(lc > 0), countIf(dn > 0), uniq(v0)
      FROM (SELECT *, count() OVER (PARTITION BY w, ip) AS ipn FROM (${NEW})) GROUP BY w ORDER BY w DESC`))),
    section('time', async () => print('today by 10 minutes', ['time', 'new'], await hogql(`SELECT formatDateTime(toStartOfTenMinutes(t0), '%H:%i'), count() FROM (${NEW}) WHERE w = 'today' GROUP BY 1 ORDER BY 1`))),
    section('days', async () => print('best days so far', ['day', 'new', 'by 10:00'], await hogql(`SELECT d0, count(), countIf(toHour(t0) < 10) FROM (${NEW}) GROUP BY 1 ORDER BY 2 DESC LIMIT 8`))),
    by('first version', 'v0', 40), by('source', "concat(src, ' / ', det)", 60), by('iOS version', "splitByChar('.', osv)[1]", 40), by('screen', 'scr', 60),
    section('city', async () => print('cities (groups of 3 or more)', ['when', 'city', 'people'], await hogql(`SELECT w, city, count() AS n FROM (${NEW}) GROUP BY w, city HAVING n >= 3 ORDER BY w DESC, n DESC LIMIT 40`))),
    section('tools', async () => print('did they open a tool on the first day (tool_opened)', ['when', 'tool', 'people'], await hogql(`SELECT n.w, coalesce(nullIf(${P('tool')}, ''), nullIf(${P('tool_id')}, ''), '?') AS tl, uniq(e.person_id) FROM events e JOIN (SELECT person_id, w, d0 FROM (${NEW})) n ON e.person_id = n.person_id WHERE e.event = 'tool_opened' AND toDate(${IL}) = n.d0 GROUP BY 1, 2 ORDER BY 1 DESC, 3 DESC`))),
    section('tools any', async () => print('opened any tool on the first day', ['when', 'people'], await hogql(`SELECT n.w, uniq(e.person_id) FROM events e JOIN (SELECT person_id, w, d0 FROM (${NEW})) n ON e.person_id = n.person_id WHERE e.event = 'tool_opened' AND toDate(${IL}) = n.d0 GROUP BY 1 ORDER BY 1 DESC`))),
    section('events today', async () => print('events of the people new today', ['event', 'people', 'events'], await hogql(`SELECT event, uniq(person_id), count() FROM events WHERE timestamp >= toDateTime('2026-12-27 22:00:00') AND person_id IN (SELECT person_id FROM (${NEW}) WHERE w = 'today') GROUP BY 1 ORDER BY 2 DESC LIMIT 45`))),
    section('lib', async () => print('new-person events today by $lib and host', ['lib', 'host', 'people'], await hogql(`SELECT ${P('$lib')}, ${P('$host')}, uniq(person_id) FROM events WHERE timestamp >= toDateTime('2026-12-27 22:00:00') AND event = 'first_open' GROUP BY 1, 2 ORDER BY 3 DESC`)))
  ]);
})().catch((e) => { console.error(e); process.exit(1); });
