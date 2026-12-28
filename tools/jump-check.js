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
  await Promise.all([
    section('count', async () => print('new iPhone people from Israel', ['day', 'people'], await hogql(`SELECT d0, count() FROM (${NEW}) WHERE d0 >= toDate('2026-12-24') GROUP BY 1 ORDER BY 1`))),
    section('time', async () => print('today by 10 minutes', ['time', 'new'], await hogql(`SELECT formatDateTime(toStartOfTenMinutes(t0), '%H:%i'), count() FROM (${NEW}) WHERE w = 'today' GROUP BY 1 ORDER BY 1`))),
    section('gaps', async () => print('seconds between one arrival and the next, today after 08:00', ['gaps', 'min', 'p25', 'median', 'p75', 'max', 'gaps under 5 sec'], await hogql(`SELECT count(), min(g), quantile(0.25)(g), median(g), quantile(0.75)(g), max(g), countIf(g < 5) FROM (SELECT dateDiff('second', lagInFrame(t0) OVER (ORDER BY t0 ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING), t0) AS g, t0 FROM (${NEW}) WHERE w = 'today' AND toHour(t0) >= 8) WHERE toYear(t0) = 2026 AND g < 7200 AND g >= 0`))),
    section('network', async () => print('networks: IPv4 /16 and IPv6 /32 groups', ['when', 'people', 'IPv6', 'different networks', 'largest', 'second', 'third'], await hogql(`
      SELECT w, sum(n), sum(v6n), count(), arrayElement(arrayReverseSort(groupArray(n)), 1), arrayElement(arrayReverseSort(groupArray(n)), 2), arrayElement(arrayReverseSort(groupArray(n)), 3) FROM (
        SELECT w, if(position(ip, ':') > 0, arrayStringConcat(arraySlice(splitByChar(':', ip), 1, 2), ':'), arrayStringConcat(arraySlice(splitByChar('.', ip), 1, 2), '.')) AS net, count() AS n, countIf(position(ip, ':') > 0) AS v6n FROM (${NEW}) GROUP BY w, net) GROUP BY w ORDER BY w DESC`))),
    section('shared networks', async () => print('are today\'s networks ones that earlier people came from', ['people today', 'on a network seen before today', 'on a new network'], await hogql(`
      SELECT count(), countIf(old > 0), countIf(old = 0) FROM (SELECT net, w, sum(w != 'today') OVER (PARTITION BY net) AS old FROM (SELECT w, if(position(ip, ':') > 0, arrayStringConcat(arraySlice(splitByChar(':', ip), 1, 2), ':'), arrayStringConcat(arraySlice(splitByChar('.', ip), 1, 2), '.')) AS net FROM (${NEW}))) WHERE w = 'today'`))),
    section('os', async () => print('exact iOS versions and screens', ['when', 'people', 'different iOS versions', 'different screens', 'different pairs', 'largest pair'], await hogql(`SELECT w, sum(n), uniq(osv), uniq(scr), count(), max(n) FROM (SELECT w, osv, scr, count() AS n FROM (${NEW}) GROUP BY w, osv, scr) GROUP BY w ORDER BY w DESC`))),
    section('settings', async () => print('phone settings at the first open', ['when', 'people', 'Hebrew', 'other language', 'time zone Jerusalem', 'other time zone', 'dark mode', 'light mode'], await hogql(`SELECT w, count(), countIf(startsWith(lang, 'he')), countIf(NOT startsWith(lang, 'he')), countIf(tz IN ('Asia/Jerusalem', 'Asia/Tel_Aviv')), countIf(tz NOT IN ('Asia/Jerusalem', 'Asia/Tel_Aviv')), countIf(dark = 'true'), countIf(dark != 'true') FROM (SELECT n.w AS w, e.person_id, argMin(${P('lang')}, timestamp) AS lang, argMin(${P('time_zone')}, timestamp) AS tz, argMin(${P('dark_mode')}, timestamp) AS dark FROM ${J("e.event = 'app_opened'")} GROUP BY 1, 2) GROUP BY w ORDER BY w DESC`))),
    section('cities', async () => print('cities', ['when', 'people', 'different cities', 'no city', 'largest'], await hogql(`SELECT w, sum(n), countIf(city NOT IN ('', 'null')), sumIf(n, city IN ('', 'null')), maxIf(n, city NOT IN ('', 'null')) FROM (SELECT w, coalesce(city, '') AS city, count() AS n FROM (${NEW}) GROUP BY w, city) GROUP BY w ORDER BY w DESC`))),
    section('apple', async () => print('Apple answered for the install (its server only answers a token made on the device)', ['when', 'people'], await hogql(`SELECT n.w, uniq(e.person_id) FROM ${J("e.event = 'install_attribution'")} GROUP BY 1 ORDER BY 1 DESC`))),
    section('answers', async () => print('answers in lessons, first day', ['when', 'people', 'answers', '% right', 'sec p10', 'sec median', 'sec p90', 'answers under 1 sec', 'people with 5+ answers', 'of them: median spread of answer times (max/min)', 'of them: all right', 'lowest median sec of a person'], await hogql(`
      SELECT w, count(), sum(n), round(100 * sum(ok) / sum(n)), round(arrayElement(arraySort(arrayFlatten(groupArray(ts))), toInt(greatest(1, 0.1 * sum(n)))), 1), round(arrayElement(arraySort(arrayFlatten(groupArray(ts))), toInt(greatest(1, 0.5 * sum(n)))), 1), round(arrayElement(arraySort(arrayFlatten(groupArray(ts))), toInt(greatest(1, 0.9 * sum(n)))), 1), sum(fast), countIf(n >= 5), medianIf(mx / greatest(mn, 0.5), n >= 5), countIf(n >= 5 AND ok = n), minIf(md, n >= 5) FROM (
        SELECT n.w AS w, e.person_id, count() AS n, countIf(${P('correct')} = 'true') AS ok, groupArray(toFloat(${P('time_sec')})) AS ts, countIf(toFloat(${P('time_sec')}) < 1) AS fast, max(toFloat(${P('time_sec')})) AS mx, min(toFloat(${P('time_sec')})) AS mn, median(toFloat(${P('time_sec')})) AS md
        FROM ${J("e.event = 'question_answered'")} GROUP BY 1, 2) GROUP BY w ORDER BY w DESC`))),
    section('paths', async () => print('do people repeat each other: the order of their first 40 events', ['when', 'people with 40+ events', 'different orders', 'largest identical group'], await hogql(`SELECT w, sum(n), count(), max(n) FROM (SELECT w, p, count() AS n FROM (SELECT n.w AS w, e.person_id, arrayStringConcat(arraySlice(arrayMap(x -> x.2, arraySort(groupArray((e.timestamp, concat(e.event, ${P('view')}))))), 1, 40), '>') AS p FROM ${J("1 = 1")} GROUP BY 1, 2 HAVING count() >= 40) GROUP BY w, p) GROUP BY w ORDER BY w DESC`))),
    section('calculator', async () => print('grant calculator: different inputs people left it on', ['when', 'people', 'different inputs', 'largest group'], await hogql(`SELECT w, sum(n), count(), max(n) FROM (SELECT w, v, count() AS n FROM (SELECT n.w AS w, e.person_id, argMax(concat(${P('service_type')}, '/', ${P('months_band')}, '/', ${P('training_set')}, '/', ${P('lone')}), timestamp) AS v FROM ${J("e.event = 'calculator_used'")} GROUP BY 1, 2) GROUP BY w, v) GROUP BY w ORDER BY w DESC`))),
    section('depth', async () => print('how much they did on the first day', ['when', 'people', 'under 10 events', 'under 20 sec', 'over 5 minutes', 'finished a lesson', 'opened a tool', 'did neither'], await hogql(`SELECT w, count(), countIf(ev < 10), countIf(sec < 20), countIf(sec > 300), countIf(lc > 0), countIf(tl > 0), countIf(lc = 0 AND tl = 0) FROM (SELECT n.w AS w, e.person_id, count() AS ev, max(toFloat(${P('session_sec')})) AS sec, countIf(e.event = 'lesson_completed') AS lc, countIf(e.event = 'tool_opened') AS tl FROM ${J("1 = 1")} GROUP BY 1, 2) GROUP BY w ORDER BY w DESC`)))
  ]);
})().catch((e) => { console.error(e); process.exit(1); });
