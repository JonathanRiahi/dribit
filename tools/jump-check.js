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
      minIf(e.timestamp, (e.event = 'tool_opened' AND ${P('tool_id')} = 'discharge')) AS tc, countIf(e.event = 'tool_opened' AND ${P('tool_id')} = 'discharge') AS nc, countIf(e.event = 'calculator_used') AS cu,
      minIf(e.timestamp, e.event = 'lesson_completed') AS tl, uniqIf(${P('lesson_id')}, e.event = 'lesson_completed') AS lc, countIf(e.event = 'lesson_started') AS ls,
      minIf(e.timestamp, e.event = 'tools_viewed') AS tt, countIf(e.event = 'tools_viewed') AS nt, countIf(e.event = 'native_reminder_on') AS rn, countIf(e.event = 'calculator_official_clicked') AS oc,
      max(toFloat(${P('session_sec')})) AS sec, uniqIf(${P('session_id')}, ${P('session_id')} NOT IN ('', 'null')) AS ses, max(e.timestamp) AS t9,
      argMaxIf(${P('service_type')}, e.timestamp, e.event = 'calculator_used') AS st, argMaxIf(${P('months_band')}, e.timestamp, e.event = 'calculator_used') AS mb, argMaxIf(${P('total_band')}, e.timestamp, e.event = 'calculator_used') AS tb,
      arraySort(groupUniqArray(toUnixTimestamp(e.timestamp))) AS tms
    FROM ${J('1 = 1')} GROUP BY 1, 2, 3`;
  const OLD = `(w != 'today' OR t0 < toTimeZone(now(), 'Asia/Jerusalem') - INTERVAL 30 MINUTE)`, WW = `if(w = 'today', 'today', 'before')`;
  const ORD = `if(nq > 0 AND nc > 0, if(tc < tq, '1 grant calculator, then the lesson', if(lc > 0 AND tl < tc, '3 finished a lesson, then the calculator', '2 began the lesson, left it for the calculator')), if(nc > 0, '4 calculator only', if(nq > 0, '5 lesson only', '6 neither')))`;
  await Promise.all([
    section('order', async () => print('order on the first day (joined 30+ minutes ago)', ['when', 'path', 'people', 'finished a lesson', 'finished one after the calculator', '2+ lessons', 'reminder on', 'median longest visit sec', 'tapped the official site'], await hogql(`SELECT ${WW} AS ww, ${ORD} AS o, count(), countIf(lc > 0), countIf(lc > 0 AND nc > 0 AND tl > tc), countIf(lc >= 2), countIf(rn > 0), round(median(sec)), countIf(oc > 0) FROM (${Z}) WHERE ${OLD} GROUP BY ww, o ORDER BY ww DESC, o`))),
    section('all', async () => print('all', ['when', 'people', 'began the lesson', 'finished 1+', '2+', '3+', 'opened the calculator', 'moved a number in it', 'median longest visit sec', 'under a minute', 'over 5 minutes', 'came back to the app 60+ minutes later the same day', 'joined 60+ minutes before the last count'], await hogql(`SELECT ${WW} AS ww, count(), countIf(nq > 0), countIf(lc > 0), countIf(lc >= 2), countIf(lc >= 3), countIf(nc > 0), countIf(cu > 0), round(median(sec)), countIf(sec < 60), countIf(sec > 300), countIf(arrayExists((x, y) -> x - y >= 3600, arrayPopFront(tms), arrayPopBack(tms))), countIf(t0 < toTimeZone(now(), 'Asia/Jerusalem') - INTERVAL 60 MINUTE) FROM (${Z}) WHERE ${OLD} GROUP BY ww ORDER BY ww DESC`))),
    section('two', async () => print('one lesson against two or more, today', ['lessons', 'people', 'opened the calculator', 'calculator before the first finish', 'reminder on', 'median minutes from first open to the first finish'], await hogql(`SELECT if(lc >= 2, '2+', '1'), count(), countIf(nc > 0), countIf(nc > 0 AND tc < tl), countIf(rn > 0), round(median(dateDiff('second', t0, toTimeZone(tl, 'Asia/Jerusalem'))) / 60, 1) FROM (${Z}) WHERE w = 'today' AND lc > 0 AND ${OLD} GROUP BY 1 ORDER BY 1`))),
    section('calc', async () => print('grant calculator, last choice', ['when', 'service', 'months', 'total', 'people'], await hogql(`SELECT ${WW} AS ww, st, mb, tb, count() FROM (${Z}) WHERE cu > 0 GROUP BY ww, st, mb, tb ORDER BY ww DESC, 5 DESC LIMIT 60`))),
    section('stop', async () => print('lesson 1 not finished: last screen reached', ['when', 'step', 'of', 'kind', 'what', 'people'], await hogql(`SELECT ww, li + 1, sc, k, q, count() FROM (SELECT if(n.w = 'today', 'today', 'before') AS ww, e.person_id, countIf(e.event = 'lesson_completed') AS c, countIf(e.event = 'step_viewed') AS v, maxIf(toInt(properties.step_index), e.event = 'step_viewed') AS li, maxIf(toInt(properties.step_count), e.event = 'step_viewed') AS sc, argMaxIf(${P('step_kind')}, toInt(properties.step_index), e.event = 'step_viewed') AS k, argMaxIf(coalesce(nullIf(${P('question_id')}, 'null'), ${P('screen_id')}), toInt(properties.step_index), e.event = 'step_viewed') AS q FROM ${J("e.event IN ('step_viewed', 'lesson_completed') AND toString(properties.lesson_id) = '0.2' AND n.t0 < toTimeZone(now(), 'Asia/Jerusalem') - INTERVAL 30 MINUTE")} AND n.d0 >= toDate('2026-12-23') GROUP BY 1, 2 HAVING c = 0 AND v > 0) GROUP BY 1, 2, 3, 4, 5 ORDER BY 1 DESC, 6 DESC LIMIT 40`))),
    section('steps', async () => print('today, lesson 1: people who reached each screen', ['step', 'kind', 'what', 'people'], await hogql(`SELECT toInt(properties.step_index) + 1 AS i, ${P('step_kind')}, coalesce(nullIf(${P('question_id')}, 'null'), ${P('screen_id')}), uniq(e.person_id) FROM ${J("e.event = 'step_viewed' AND toString(properties.lesson_id) = '0.2' AND n.w = 'today'")} GROUP BY 1, 2, 3 HAVING uniq(e.person_id) >= 5 ORDER BY 1, 4 DESC LIMIT 60`))),
    section('why', async () => print('why did you stop (today)', ['event', 'reason', 'lesson', 'people'], await hogql(`SELECT e.event, coalesce(${P('reason')}, ${P('how')}, '-'), ${P('lesson_id')}, uniq(e.person_id) FROM ${J("startsWith(e.event, 'lesson_exit_reason') AND n.w = 'today'")} GROUP BY 1, 2, 3 ORDER BY 1, 4 DESC`))),
    section('exits', async () => print('left lesson 1 with the button or back, today: where they went next', ['first thing after', 'people'], await hogql(`SELECT nx, count() FROM (SELECT x.pid, argMin(concat(e.event, ' ', coalesce(${P('$screen_name')}, ''), ' ', coalesce(${P('tool_id')}, '')), e.timestamp) AS nx FROM events e JOIN (SELECT e.person_id AS pid, min(e.timestamp) AS tx FROM ${J("e.event = 'lesson_exited' AND n.w = 'today' AND toString(properties.lesson_id) = '0.2'")} GROUP BY 1) x ON e.person_id = x.pid WHERE e.timestamp > x.tx AND e.event IN ('tool_opened', 'tools_viewed', 'lesson_started', 'app_hidden') GROUP BY 1) GROUP BY nx ORDER BY 2 DESC LIMIT 12`))),
    section('questions', async () => print('first answers by question, 15+ people', ['question', 'today people', 'today % right', 'median sec', 'before people', 'before % right', 'most picked wrong option'], await hogql(`SELECT q, uniqIf(pid, t), round(100 * countIf(t AND ok) / countIf(t)), round(medianIf(ts, t), 1), uniqIf(pid, NOT t), round(100 * countIf(NOT t AND ok) / greatest(countIf(NOT t), 1)), topK(1)(if(t AND NOT ok, o, NULL)) FROM (SELECT ${P('question_id')} AS q, e.person_id AS pid, any(n.w = 'today') AS t, argMin(${P('correct')} = 'true', e.timestamp) AS ok, argMin(toFloat(${P('time_sec')}), e.timestamp) AS ts, argMin(${P('option_index')}, e.timestamp) AS o FROM ${J("e.event = 'question_answered'")} GROUP BY 1, 2) GROUP BY q HAVING countIf(t) >= 15 ORDER BY 3`))),
    section('after', async () => print('after the first finished lesson, today: first thing they did', ['next', 'people', 'median sec until it'], await hogql(`SELECT nx, count(), round(median(gap)) FROM (SELECT x.pid, argMin(concat(e.event, ' ', coalesce(${P('tool_id')}, ''), ' ', coalesce(${P('lesson_id')}, '')), e.timestamp) AS nx, dateDiff('second', any(x.tl), min(e.timestamp)) AS gap FROM events e JOIN (SELECT pid, tl FROM (${Z}) WHERE w = 'today' AND lc > 0 AND ${OLD}) x ON e.person_id = x.pid WHERE e.timestamp > x.tl AND e.event IN ('tool_opened', 'tools_viewed', 'lesson_started', 'app_hidden') GROUP BY 1) GROUP BY nx ORDER BY 2 DESC LIMIT 14`))),
    section('status', async () => print('status picked (today)', ['status', 'people'], await hogql(`SELECT ${P('status')}, uniq(e.person_id) FROM ${J("e.event = 'status_set' AND n.w = 'today'")} GROUP BY 1 ORDER BY 2 DESC`))),
    section('second', async () => print('lessons today', ['lesson', 'started', 'finished'], await hogql(`SELECT ${P('lesson_id')}, uniqIf(e.person_id, e.event = 'lesson_started'), uniqIf(e.person_id, e.event = 'lesson_completed') FROM ${J("e.event IN ('lesson_started', 'lesson_completed') AND n.w = 'today'")} GROUP BY 1 ORDER BY 2 DESC LIMIT 14`)))
  ]);
})().catch((e) => { console.error(e); process.exit(1); });
