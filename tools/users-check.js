/* Users check (29.11.2026): how many people use the app in total, how many on the Android app,
   and how many open it each day (Israel time). Counts only (the Actions log of this repository is public).
   Team devices are left out (tools/team.js). Same secrets as the other reports.
   2.12.2026 (app 0.50): "came back" (D1, D7, week 1) has one definition, in tools/retention-def.js, and this report
   also reads the new events: where people came from (acquisition_source), the reminder ask and how it ended, where
   lessons are left in the middle, the battery wall, and the personal step at the end of lesson 1.
   3.12.2026 (app 0.53): the KPI list of the analysis document (section 14): activation within 24 hours, time to first
   value, D30 (exact day and rolling), the weekly "north star", invites and the viral K, what people still know when a
   question comes back days later, tools opened again, the lesson card, and the partner offers that were really on the
   screen. The definitions are in tools/retention-def.js. */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
const DAYS = /^\d{1,3}$/.test(process.env.DAYS || '') ? Number(process.env.DAYS) : 21;
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');
const R = require('./retention-def');

async function api(pathname, body) {
  const r = await fetch(PH_API + pathname, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!r.ok) throw new Error(`PostHog ${pathname} answered ${r.status}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 200)}`);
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
// a section that must not stop the report (new events: a property that no event carries yet can fail a query)
async function section(title, head, query) {
  try { print(title, head, await hogql(query)); } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 300)}`); }
}
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const CTRY = "toString(properties.$geoip_country_code)";
const ANDROID_APP = "(toString(properties.source) = 'android' OR toString(properties.surface) = 'android_app')";
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const ANDROID_WEB = `(toString(properties.$os) = 'Android' AND NOT ${ANDROID_APP})`;
const OPEN = R.OPEN; // the one definition of an open (tools/retention-def.js)
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const P = (k) => `toString(properties.${k})`;
// app 0.50 and later (the version that added the personal step and the new events)
const V50 = (v) => `match(${v}, '^(0\\\\.[5-9][0-9]|[1-9])')`;
// app 0.52 and later (the card at the end of lesson 1 that opens the release calculator)
const V52 = (v) => `match(${v}, '^(0\\\\.(5[2-9]|[6-9][0-9])|[1-9])')`;
// app 0.53 and later (the version that added lesson_viewed, first_value_completed, tool_returned, partner_offer_seen...)
const V53 = (v) => `match(${v}, '^(0\\\\.(5[3-9]|[6-9][0-9])|[1-9])')`;

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Users check, last ${DAYS} days (Israel time). Now: ${now[0] && now[0][0]}`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());
  for (const l of R.LINES) console.log(l);

  // one-off (30.12, not for main): first lesson: not started / left in the middle / finished, iPhone IL
  const DT = (x) => `toDate(toTimeZone(${x}, 'Asia/Jerusalem'))`;
  const F = `SELECT person_id AS pid, min(timestamp) AS t0, ${DT('min(timestamp)')} AS d0, argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id`;
  const EV = `SELECT person_id AS pid2, timestamp AS ts, event AS ev, ${P('lesson_id')} AS lid, ${P('from')} AS fr, ${P('mode')} AS md, toFloat(properties.step_index) AS si, toFloat(properties.step_count) AS sc, ${P('step_kind')} AS sk, concat(${P('question_id')}, '/', ${P('screen_id')}) AS qid
    FROM events WHERE event IN ('app_opened', 'lesson_started', 'lesson_completed', 'step_viewed', 'question_answered', 'calculator_used', 'calculator_opened', 'grant_ask_shown', 'skip_test_exited', 'start_screen_left', 'start_screen_shown') AND timestamp >= toDateTime('2026-11-18 00:00:00') AND ${T}`;
  const D0 = `${DT('e.ts')} = f.d0`;
  const CU = `(e.ev = 'grant_ask_shown' OR (e.ev = 'calculator_used' AND e.fr != 'lesson'))`;
  const Q = `SELECT f.pid AS pid, any(f.d0) AS d, any(f.t0) AS t0,
    countIf(e.ev = 'lesson_started' AND ${D0}) AS s0, countIf(e.ev = 'lesson_completed' AND ${D0}) AS l0, countIf(e.ev = 'lesson_started') AS s, countIf(e.ev = 'lesson_completed') AS l,
    countIf(e.ev = 'lesson_started' AND e.lid = '0.2') AS s1, countIf(e.ev = 'lesson_completed' AND e.lid = '0.2') AS l1,
    countIf(e.ev = 'lesson_started' AND e.lid = '0.2' AND ${D0}) AS s10, countIf(e.ev = 'lesson_completed' AND e.lid = '0.2' AND ${D0}) AS l10,
    countIf(${CU}) AS cu, countIf(e.ev = 'calculator_opened' AND e.fr != 'lesson') AS co,
    argMinIf(e.lid, e.ts, e.ev = 'lesson_started') AS fl, argMaxIf(e.lid, e.ts, e.ev = 'step_viewed' AND e.md = 'lesson') AS ll, argMaxIf(e.si, e.ts, e.ev = 'step_viewed' AND e.md = 'lesson') AS lsi, argMaxIf(e.sc, e.ts, e.ev = 'step_viewed' AND e.md = 'lesson') AS lsc,
    argMaxIf(concat(e.sk, ' ', e.qid), e.ts, e.ev = 'step_viewed' AND e.md = 'lesson') AS lq, countIf(e.ev = 'question_answered' AND e.md = 'lesson') AS qa,
    minIf(e.ts, ${CU}) AS cut, minIf(e.ts, e.ev = 'lesson_started') AS lst
    FROM (${F}) f JOIN (${EV}) e ON f.pid = e.pid2 WHERE f.c = 'IL' AND f.ia AND f.d0 >= toDate('2026-11-19') GROUP BY f.pid`;
  const GR = `multiIf(d >= toDate('2026-12-28'), toString(d), '19.11-27.12')`;
  const W = `d >= toDate('2026-12-28')`;
  await Promise.all([
    section('people by joining day (join check)', ['group', 'people'], `SELECT multiIf(d0 >= toDate('2026-12-28'), toString(d0), '19.11-27.12') AS g, count() FROM (${F}) WHERE c = 'IL' AND ia AND d0 >= toDate('2026-11-19') GROUP BY g ORDER BY g`),
    section('any lesson', ['group', 'people', 'DAY 0: not started', 'started not finished', 'finished', 'finished with no start event', 'UNTIL NOW: not started', 'started not finished', 'finished', 'no start event'], `SELECT ${GR} AS g, count(), countIf(s0 = 0 AND l0 = 0), countIf(s0 > 0 AND l0 = 0), countIf(l0 > 0), countIf(l0 > 0 AND s0 = 0), countIf(s = 0 AND l = 0), countIf(s > 0 AND l = 0), countIf(l > 0), countIf(l > 0 AND s = 0) FROM (${Q}) GROUP BY g ORDER BY g`),
    section('lesson 1 (0.2) only', ['group', 'people', 'DAY 0: not started', 'started not finished', 'finished', 'UNTIL NOW: not started', 'started not finished', 'finished'], `SELECT ${GR} AS g, count(), countIf(s10 = 0 AND l10 = 0), countIf(s10 > 0 AND l10 = 0), countIf(l10 > 0), countIf(s1 = 0 AND l1 = 0), countIf(s1 > 0 AND l1 = 0), countIf(l1 > 0) FROM (${Q}) GROUP BY g ORDER BY g`),
    section('grant calculator x state (until now)', ['group', 'state', 'people', 'calculated the grant', 'opened the calculator', 'calculated before starting a lesson'], `SELECT ${GR} AS g, multiIf(l > 0, '3 finished', s > 0, '2 started', '1 not started') AS st, count(), countIf(cu > 0), countIf(co > 0), countIf(cu > 0 AND s > 0 AND cut < lst) FROM (${Q}) GROUP BY g, st ORDER BY g, st`),
    section('first lesson started', ['group', 'lesson', 'people', 'finished any'], `SELECT ${GR} AS g, fl, count(), countIf(l > 0) FROM (${Q}) WHERE s > 0 GROUP BY g, fl ORDER BY g, 3 DESC`),
    section('since 28.12: started, not finished: last step seen', ['lesson', 'step index', 'of', 'what', 'people', 'answered 0 questions', 'calculated the grant'], `SELECT ll, lsi, max(lsc), any(lq), count(), countIf(qa = 0), countIf(cu > 0) FROM (${Q}) WHERE ${W} AND s > 0 AND l = 0 GROUP BY ll, lsi ORDER BY 5 DESC LIMIT 30`),
    section('since 28.12: started, not finished: questions answered', ['answered', 'people', 'calculated the grant'], `SELECT least(qa, 10), count(), countIf(cu > 0) FROM (${Q}) WHERE ${W} AND s > 0 AND l = 0 GROUP BY 1 ORDER BY 1`),
    section('since 28.12: lesson_started how', ['held', 'from', 'people'], `SELECT ${P('held')}, ${P('from')}, uniq(person_id) FROM events WHERE event = 'lesson_started' AND ${P('first_ever')} = 'true' AND ${IOS_APP} AND timestamp >= toDateTime('2026-12-28 00:00:00', 'Asia/Jerusalem') AND ${T} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 15`)
  ]);
})().catch((e) => { console.error(e.message); process.exit(1); });
