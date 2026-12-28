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
  const TS = 'e.timestamp';
  const Z = `SELECT n.w AS w, e.person_id AS pid, n.t0 AS t0,
      minIf(e.timestamp, e.event IN ('question_answered', 'start_screen_tapped') OR (e.event = 'step_viewed' AND toInt(properties.step_index) >= 1)) AS tq, countIf(e.event IN ('question_answered', 'start_screen_tapped')) AS nq,
      minIf(e.timestamp, (e.event = 'calculator_opened' OR e.event = 'calculator_used' OR (e.event = 'tool_opened' AND ${P('tool_id')} = 'discharge'))) AS tc, countIf((e.event = 'calculator_opened' OR e.event = 'calculator_used' OR (e.event = 'tool_opened' AND ${P('tool_id')} = 'discharge'))) AS nc, argMinIf(${P('reason')}, e.timestamp, e.event = 'lesson_exit_reason_answered' AND ${P('lesson_id')} = '0.2') AS why, minIf(e.timestamp, startsWith(e.event, 'lesson_exit_reason') AND ${P('lesson_id')} = '0.2') AS ta, countIf(startsWith(e.event, 'lesson_exit_reason') AND ${P('lesson_id')} = '0.2') AS na, minIf(e.timestamp, e.event = 'lesson_exited' AND ${P('lesson_id')} = '0.2') AS tx, argMinIf(toInt(properties.pct), e.timestamp, e.event = 'lesson_exited' AND ${P('lesson_id')} = '0.2') AS px, countIf(e.event = 'lesson_exited' AND ${P('lesson_id')} = '0.2') AS nx, countIf(e.event = 'calculator_used') AS cu,
      minIf(e.timestamp, e.event = 'lesson_completed') AS tl, uniqIf(${P('lesson_id')}, e.event = 'lesson_completed') AS lc, countIf(e.event = 'lesson_started') AS ls,
      minIf(e.timestamp, e.event = 'tools_viewed') AS tt, countIf(e.event = 'tools_viewed') AS nt, countIf(e.event = 'native_reminder_on') AS rn, countIf(e.event = 'calculator_official_clicked') AS oc,
      max(toFloat(${P('session_sec')})) AS sec, uniqIf(${P('session_id')}, ${P('session_id')} NOT IN ('', 'null')) AS ses, max(e.timestamp) AS t9,
      argMaxIf(${P('service_type')}, e.timestamp, e.event = 'calculator_used') AS st, argMaxIf(${P('months_band')}, e.timestamp, e.event = 'calculator_used') AS mb, argMaxIf(${P('total_band')}, e.timestamp, e.event = 'calculator_used') AS tb,
      arraySort(groupUniqArray(toUnixTimestamp(e.timestamp))) AS tms
    FROM ${J('1 = 1')} GROUP BY 1, 2, 3`;
  const OLD = `(w != 'today' OR t0 < toTimeZone(now(), 'Asia/Jerusalem') - INTERVAL 30 MINUTE)`, WW = `if(w = 'today', 'today', 'before')`;
  const ORD = `if(nq > 0 AND nc > 0, if(tc < tq, '1 grant calculator, then the lesson', if(lc > 0 AND tl < tc, '3 finished a lesson, then the calculator', '2 began the lesson, left it for the calculator')), if(nc > 0, '4 calculator only', if(nq > 0, '5 lesson only', '6 neither')))`;
  await Promise.all([
    section('src', async () => print('where the calculator was opened from (today)', ['event', 'from', 'people'], await hogql(`SELECT e.event, ${P('from')}, uniq(e.person_id) FROM ${J("e.event IN ('calculator_opened', 'calculator_used', 'tool_opened') AND n.w = 'today' AND (e.event != 'tool_opened' OR toString(properties.tool_id) = 'discharge')")} GROUP BY 1, 2 ORDER BY 1, 3 DESC LIMIT 30`))),
    section('answer', async () => print('asked why they stopped lesson 1 (today): calculator afterwards', ['answer', 'people', 'opened the calculator within 5 minutes after', 'opened it at any time after', 'had opened it before', 'finished a lesson later'], await hogql(`SELECT if(why = '' OR why IS NULL OR why = 'null', 'no answer', why) AS y, count(), countIf(nc > 0 AND tc > ta AND dateDiff('second', ta, tc) <= 300), countIf(nc > 0 AND tc > ta), countIf(nc > 0 AND tc <= ta), countIf(lc > 0 AND tl > ta) FROM (${Z}) WHERE w = 'today' AND na > 0 AND ${OLD} GROUP BY y ORDER BY 2 DESC`))),
    section('left', async () => print('left lesson 1 (today)', ['people', 'median sec from first open', 'median % of the lesson', 'in the first quarter', 'opened the calculator within 5 minutes after', 'finished a lesson later'], await hogql(`SELECT count(), round(median(dateDiff('second', t0, toTimeZone(tx, 'Asia/Jerusalem')))), round(median(px)), countIf(px <= 25), countIf(nc > 0 AND tc > tx AND dateDiff('second', tx, tc) <= 300), countIf(lc > 0 AND tl > tx) FROM (${Z}) WHERE w = 'today' AND nx > 0 AND (lc = 0 OR tx < tl) AND ${OLD}`))),
    section('order', async () => print('order on the first day (joined 30+ minutes ago)', ['when', 'path', 'people', 'finished a lesson', 'finished one after the calculator', '2+ lessons', 'reminder on', 'median longest visit sec', 'tapped the official site'], await hogql(`SELECT ${WW} AS ww, ${ORD} AS o, count(), countIf(lc > 0), countIf(lc > 0 AND nc > 0 AND tl > tc), countIf(lc >= 2), countIf(rn > 0), round(median(sec)), countIf(oc > 0) FROM (${Z}) WHERE ${OLD} GROUP BY ww, o ORDER BY ww DESC, o`))),
    section('all', async () => print('all', ['when', 'people', 'began the lesson', 'finished 1+', '2+', '3+', 'opened the calculator', 'moved a number in it', 'median longest visit sec', 'under a minute', 'over 5 minutes', 'came back to the app 60+ minutes later the same day', 'joined 60+ minutes before the last count'], await hogql(`SELECT ${WW} AS ww, count(), countIf(nq > 0), countIf(lc > 0), countIf(lc >= 2), countIf(lc >= 3), countIf(nc > 0), countIf(cu > 0), round(median(sec)), countIf(sec < 60), countIf(sec > 300), countIf(arrayExists((x, y) -> x - y >= 3600, arrayPopFront(tms), arrayPopBack(tms))), countIf(t0 < toTimeZone(now(), 'Asia/Jerusalem') - INTERVAL 60 MINUTE) FROM (${Z}) WHERE ${OLD} GROUP BY ww ORDER BY ww DESC`))),
    section('two', async () => print('one lesson against two or more, today', ['lessons', 'people', 'opened the calculator', 'calculator before the first finish', 'reminder on', 'median minutes from first open to the first finish'], await hogql(`SELECT if(lc >= 2, '2+', '1'), count(), countIf(nc > 0), countIf(nc > 0 AND tc < tl), countIf(rn > 0), round(median(dateDiff('second', t0, toTimeZone(tl, 'Asia/Jerusalem'))) / 60, 1) FROM (${Z}) WHERE w = 'today' AND lc > 0 AND ${OLD} GROUP BY 1 ORDER BY 1`))),
  ]);
})().catch((e) => { console.error(e); process.exit(1); });
