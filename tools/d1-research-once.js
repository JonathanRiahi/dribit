/* One-off report (30.12.2026, not for main): numbers for the next-day-return research, round 2.
   Reads events the app already sends. Nothing in the app changes. Israel, iPhone app, team left out, counts only, never an id. */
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
async function section(title, head, query) {
  if (parseInt(title, 10) <= 20 && !process.env.ALL) return; // round 1 already ran (30.12 18:20 IL); this run adds 21+
  try { print(title, head, await hogql(query)); } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 500)}`); }
}

const TZ = (x) => `toTimeZone(${x}, 'Asia/Jerusalem')`;
const CTRY = 'toString(properties.$geoip_country_code)';
const OPEN = R.OPEN;
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const TODAY = "toDate(toTimeZone(now(), 'Asia/Jerusalem'))";

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Next-day-return research numbers (Israel, iPhone app, team out). Now: ${now[0] && now[0][0]}`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());

  // every person from Israel: day 0, hour of the first open, iPhone app or not, cohort
  const PPL = `
    SELECT person_id, d0, h0, m0, ia,
      multiIf(d0 = toDate('2026-12-29'), 'c 29.12', d0 = toDate('2026-12-28'), 'b 28.12', d0 >= toDate('2026-11-19') AND d0 <= toDate('2026-12-27'), 'a 19.11-27.12', 'z other') AS coh
    FROM (
      SELECT person_id, toDate(${TZ('min(timestamp)')}) AS d0, toHour(${TZ('min(timestamp)')}) AS h0, toMinute(${TZ('min(timestamp)')}) AS m0, argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) WHERE c = 'IL'`;

  const EVS = ['app_opened', 'day_started', 'lesson_started', 'lesson_completed', 'calculator_used', 'tool_used', 'tool_completed', 'native_reminder_on', 'native_reminder_off',
    'land_shown', 'land_next_tapped', 'land_home_tapped', 'practical_goal_checked', 'push_clicked', 'app_hidden', 'came_back', 'time_pick_shown', 'time_pick_chosen', 'time_pick_skipped',
    'see_you_shown', 'see_you_tapped', 'lesson_exited', 'practical_action_answered', 'goal_set', 'widget_added', 'quiet_planned',
    'calculator_opened', 'tool_opened', 'calc_lesson_shown', 'calc_lesson_tapped', 'lesson_started_from_tool'];
  const E = `
    SELECT person_id, event, timestamp, toDate(${TZ('timestamp')}) AS ed, toString(properties.lesson_id) AS lid,
      ifNull(toFloat(toString(properties.visible_sec)), 0) AS vis, toString(properties.by) AS cb, toString(properties.option) AS opt,
      toString(properties.hour) AS hr, toString(properties.button) AS btn, toString(properties.kind) AS knd,
      toString(properties.tool_id) AS tid, toString(properties.reason) AS rsn
    FROM events WHERE timestamp >= toDateTime('2026-11-18 00:00:00') AND ${T} AND event IN (${EVS.map((x) => `'${x}'`).join(', ')})`;

  // one row per person (iPhone app, IL, cohorts a / b / c) with everything the sections below need
  const F = `
    SELECT p.person_id AS pid, any(p.coh) AS coh, any(p.d0) AS d0, any(p.h0) AS h0,
      countIf(e.event = 'lesson_started' AND e.ed = p.d0) > 0 AS st0,
      uniqIf(e.lid, e.event = 'lesson_completed' AND e.ed = p.d0) AS n0,
      countIf(e.event = 'lesson_completed' AND e.lid = '0.2' AND e.ed = p.d0) > 0 AS l1,
      countIf(e.event = 'lesson_exited' AND e.lid = '0.2' AND e.ed = p.d0) > 0 AS x1,
      countIf(e.event = 'calculator_used' AND e.ed = p.d0) > 0 AS calc0,
      argMaxIf(e.event, e.timestamp, e.event IN ('native_reminder_on', 'native_reminder_off') AND e.ed = p.d0) AS remlast,
      countIf(e.event = 'time_pick_shown' AND e.ed = p.d0) > 0 AS tp_shown,
      countIf(e.event = 'time_pick_chosen' AND e.ed = p.d0) > 0 AS tp_chose,
      countIf(e.event = 'time_pick_skipped' AND e.ed = p.d0) > 0 AS tp_skip,
      argMaxIf(e.opt, e.timestamp, e.event = 'time_pick_chosen' AND e.ed = p.d0) AS opt,
      argMaxIf(e.hr, e.timestamp, e.event = 'native_reminder_on' AND e.ed = p.d0) AS rhour,
      countIf(e.event = 'see_you_shown' AND e.ed = p.d0) > 0 AS sy,
      countIf(e.event = 'see_you_tapped' AND e.btn = 'more' AND e.ed = p.d0) > 0 AS sy_more,
      countIf(e.event = 'see_you_tapped' AND e.btn = 'tomorrow' AND e.ed = p.d0) > 0 AS sy_tom,
      countIf(e.event = 'goal_set' AND e.ed = p.d0) > 0 AS goal0,
      countIf(e.event IN ('app_opened', 'day_started') AND e.ed = addDays(p.d0, 1)) > 0 AS b1,
      countIf(e.event = 'lesson_started' AND e.ed = addDays(p.d0, 1)) > 0 AS s_d1,
      countIf(e.event = 'lesson_completed' AND e.ed = addDays(p.d0, 1)) > 0 AS l_d1,
      countIf(e.event IN ('calculator_used', 'tool_used', 'tool_completed') AND e.ed = addDays(p.d0, 1)) > 0 AS t_d1,
      countIf(e.event = 'land_shown' AND e.ed = addDays(p.d0, 1)) > 0 AS land_d1,
      countIf(e.event = 'land_next_tapped' AND e.ed = addDays(p.d0, 1)) > 0 AS landnext_d1,
      countIf(e.event = 'practical_goal_checked' AND e.ed = addDays(p.d0, 1)) > 0 AS goal_d1,
      countIf(e.event = 'push_clicked' AND e.ed = addDays(p.d0, 1)) > 0 AS push_d1,
      sumIf(e.vis, e.event = 'app_hidden' AND e.ed = addDays(p.d0, 1)) AS vis_d1,
      argMinIf(e.cb, e.timestamp, e.event = 'came_back' AND e.ed = addDays(p.d0, 1)) AS by_d1,
      countIf(e.event IN ('app_opened', 'day_started') AND e.ed = addDays(p.d0, 2)) > 0 AS b2,
      countIf(e.event IN ('app_opened', 'day_started') AND e.ed > p.d0) > 0 AS bany
    FROM (${PPL}) p LEFT JOIN (${E}) e ON e.person_id = p.person_id
    WHERE p.ia = 1 AND p.coh != 'z other'
    GROUP BY p.person_id`;
  const REM = "(remlast = 'native_reminder_on')";

  await section('1. base per cohort', ['cohort', 'people', 'started a lesson d0', 'finished lesson 1 d0', 'finished any lesson d0', 'reminder on at end of d0', 'used grant calculator d0', 'back d1', 'lesson finished d1', 'back d2 (b: partial today)', 'back any later day so far'],
    `SELECT coh, count(), countIf(st0), countIf(l1), countIf(n0 > 0), countIf(${REM}), countIf(calc0), countIf(b1), countIf(l_d1), countIf(b2), countIf(bany) FROM (${F}) GROUP BY coh ORDER BY coh`);

  await section('2. D1 by day-0 depth and reminder (cohorts a and b)', ['cohort', 'lessons finished d0', 'reminder on', 'people', 'back d1', 'lesson finished d1', 'back d2'],
    `SELECT coh, least(n0, 3), ${REM}, count(), countIf(b1), countIf(l_d1), countIf(b2) FROM (${F}) WHERE coh IN ('a 19.11-27.12', 'b 28.12') GROUP BY coh, least(n0, 3), ${REM} ORDER BY coh, least(n0, 3), ${REM}`);

  await section('3. D1 by lesson and grant calculator on day 0 (cohort b)', ['finished a lesson d0', 'used calculator d0', 'people', 'back d1', 'lesson d1', 'tool d1', 'back d2'],
    `SELECT n0 > 0, calc0, count(), countIf(b1), countIf(l_d1), countIf(t_d1), countIf(b2) FROM (${F}) WHERE coh = 'b 28.12' GROUP BY n0 > 0, calc0 ORDER BY n0 > 0, calc0`);

  await section('4. first-open hour (cohort b)', ['hour band', 'people', 'finished lesson 1 d0', 'reminder on', 'back d1'],
    `SELECT multiIf(h0 < 7, '00-06', h0 < 10, '07-09', h0 < 13, '10-12', h0 < 17, '13-16', h0 < 21, '17-20', '21-23') AS hb, count(), countIf(l1), countIf(${REM}), countIf(b1) FROM (${F}) WHERE coh = 'b 28.12' GROUP BY hb ORDER BY hb`);

  await section('5. the hour screen and D1 (cohorts a and b)', ['cohort', 'state', 'people', 'reminder on at end of d0', 'back d1', 'tapped a reminder d1', 'lesson d1'],
    `SELECT coh, multiIf(NOT tp_shown, '0 never saw the hour screen', tp_chose, '1 picked an hour', tp_skip, '2 skipped', '3 saw, neither') AS s, count(), countIf(${REM}), countIf(b1), countIf(push_d1), countIf(l_d1)
     FROM (${F}) WHERE coh IN ('a 19.11-27.12', 'b 28.12') GROUP BY coh, s ORDER BY coh, s`);

  await section('6. reminder on at end of d0, by option picked (cohort b)', ['option', 'reminder hour', 'people', 'back d1', 'tapped a reminder d1', 'back d1 without tapping one', 'lesson d1'],
    `SELECT opt, rhour, count(), countIf(b1), countIf(push_d1), countIf(b1 AND NOT push_d1), countIf(l_d1) FROM (${F}) WHERE coh = 'b 28.12' AND ${REM} GROUP BY opt, rhour ORDER BY count() DESC LIMIT 40`);

  await section('7. picked an hour but the reminder is not on (said no to the iPhone question), cohort b', ['people', 'back d1', 'lesson d1'],
    `SELECT count(), countIf(b1), countIf(l_d1) FROM (${F}) WHERE coh = 'b 28.12' AND tp_chose AND NOT ${REM}`);

  await section('8. the see-you-tomorrow screen (cohort b)', ['state', 'people', 'lessons d0 = 1', 'lessons d0 2+', 'back d1', 'lesson d1'],
    `SELECT multiIf(NOT sy, '0 not seen', sy_more, '2 tapped "one more lesson"', sy_tom, '1 tapped "see you tomorrow"', '3 seen, no tap') AS s, count(), countIf(n0 = 1), countIf(n0 >= 2), countIf(b1), countIf(l_d1)
     FROM (${F}) WHERE coh = 'b 28.12' GROUP BY s ORDER BY s`);

  await section('9. the day-1 returners: what the return looked like (cohorts a and b)', ['cohort', 'returners', 'saw the full-screen goal question', 'answered the goal', 'tapped on to the lesson from it', 'started a lesson', 'finished a lesson', 'used a tool', 'no lesson and no tool', 'under 30 s on screen all day', '30-120 s', 'over 120 s'],
    `SELECT coh, count(), countIf(land_d1), countIf(goal_d1), countIf(landnext_d1), countIf(s_d1), countIf(l_d1), countIf(t_d1), countIf(NOT l_d1 AND NOT t_d1), countIf(vis_d1 < 30), countIf(vis_d1 >= 30 AND vis_d1 <= 120), countIf(vis_d1 > 120)
     FROM (${F}) WHERE b1 AND coh IN ('a 19.11-27.12', 'b 28.12') GROUP BY coh ORDER BY coh`);

  await section('10. the day-1 returners by how they came (cohort b)', ['how', 'returners', 'started a lesson', 'finished a lesson', 'used a tool', 'under 30 s'],
    `SELECT if(by_d1 = '', if(push_d1, 'reminder (no came_back row)', 'unknown'), by_d1) AS h, count(), countIf(s_d1), countIf(l_d1), countIf(t_d1), countIf(vis_d1 < 30) FROM (${F}) WHERE b1 AND coh = 'b 28.12' GROUP BY h ORDER BY count() DESC`);

  await section('11. the day-1 returners by day-0 group (cohort b)', ['day-0 group', 'returners', 'saw the goal question', 'answered it', 'started a lesson', 'finished a lesson', 'used a tool', 'under 30 s'],
    `SELECT multiIf(n0 > 0 AND ${REM}, '1 lesson + reminder', n0 > 0, '2 lesson, no reminder', '3 no lesson') AS g, count(), countIf(land_d1), countIf(goal_d1), countIf(s_d1), countIf(l_d1), countIf(t_d1), countIf(vis_d1 < 30)
     FROM (${F}) WHERE b1 AND coh = 'b 28.12' GROUP BY g ORDER BY g`);

  await section('12. goal for tomorrow set on day 0 and D1 (cohort b, lesson-1 finishers)', ['goal set', 'reminder on', 'people', 'back d1', 'answered the goal d1', 'lesson d1'],
    `SELECT goal0, ${REM}, count(), countIf(b1), countIf(goal_d1), countIf(l_d1) FROM (${F}) WHERE coh = 'b 28.12' AND l1 GROUP BY goal0, ${REM} ORDER BY goal0, ${REM}`);

  // ---- lesson 1 itself, day 0, first time ----
  const L1 = `
    SELECT e.person_id AS pid, any(p.coh) AS coh,
      maxIf(toInt(toString(e.properties.step_index)), e.event = 'step_viewed') AS mx,
      max(toInt(toString(e.properties.step_count))) AS sc,
      countIf(e.event = 'lesson_completed') > 0 AS done,
      countIf(e.event = 'lesson_exited') > 0 AS exited,
      countIf(e.event = 'question_answered' AND toString(e.properties.guess) != 'true') AS answers
    FROM events e INNER JOIN (${PPL}) p ON e.person_id = p.person_id
    WHERE e.timestamp >= toDateTime('2026-11-18 00:00:00') AND ${team.not('e.')} AND p.ia = 1 AND p.coh IN ('a 19.11-27.12', 'b 28.12', 'c 29.12')
      AND e.event IN ('step_viewed', 'lesson_completed', 'lesson_exited', 'question_answered') AND toString(e.properties.lesson_id) = '0.2'
      AND toDate(${TZ('e.timestamp')}) = p.d0
    GROUP BY e.person_id`;

  await section('13. lesson 1 on day 0: people with any step, finished, pressed quit (cohorts)', ['cohort', 'people with a lesson-1 event', 'finished', 'not finished', 'not finished and pressed quit', 'not finished, never pressed quit', 'steps in the lesson (max seen)'],
    `SELECT coh, count(), countIf(done), countIf(NOT done), countIf(NOT done AND exited), countIf(NOT done AND NOT exited), max(sc) FROM (${L1}) GROUP BY coh ORDER BY coh`);

  await section('14. lesson 1 non-finishers: the furthest step they saw (cohort b)', ['furthest step index (0 = first)', 'people', 'of them pressed quit'],
    `SELECT mx, count(), countIf(exited) FROM (${L1}) WHERE coh = 'b 28.12' AND NOT done GROUP BY mx ORDER BY mx`);

  await section('15. lesson 1 quits by step (lesson_exited, first time, day 0, cohort b)', ['step index', 'kind', 'question / screen', 'people', 'median seconds in the lesson', 'median wrong so far'],
    `SELECT toInt(toString(e.properties.step_index)) AS si, toString(e.properties.step_kind) AS k, concat(toString(e.properties.question_id), toString(e.properties.screen_id)) AS q, uniq(e.person_id),
       median(toFloat(toString(e.properties.lesson_sec))), median(toFloat(toString(e.properties.wrong_so_far)))
     FROM events e INNER JOIN (${PPL}) p ON e.person_id = p.person_id
     WHERE e.timestamp >= toDateTime('2026-12-27 00:00:00') AND ${team.not('e.')} AND p.ia = 1 AND p.coh = 'b 28.12' AND e.event = 'lesson_exited'
       AND toString(e.properties.lesson_id) = '0.2' AND toString(e.properties.first_time) = 'true' AND toDate(${TZ('e.timestamp')}) = p.d0
     GROUP BY si, k, q ORDER BY si LIMIT 60`);

  // first answer per person per question in lesson 1 (no guess questions)
  const QA = `
    SELECT e.person_id AS pid, any(p.coh) AS coh, toString(e.properties.question_id) AS qid, min(toInt(toString(e.properties.step_index))) AS si,
      argMin(toString(e.properties.correct), e.timestamp) AS c
    FROM events e INNER JOIN (${PPL}) p ON e.person_id = p.person_id
    WHERE e.timestamp >= toDateTime('2026-11-18 00:00:00') AND ${team.not('e.')} AND p.ia = 1 AND p.coh IN ('a 19.11-27.12', 'b 28.12')
      AND e.event = 'question_answered' AND toString(e.properties.lesson_id) = '0.2' AND toString(e.properties.mode) = 'lesson' AND toString(e.properties.guess) != 'true'
      AND toDate(${TZ('e.timestamp')}) = p.d0
    GROUP BY e.person_id, qid`;

  await section('16. lesson 1 questions: first answer right (cohorts a and b)', ['question', 'step index', 'cohort', 'people who answered', 'first answer right'],
    `SELECT qid, min(si), coh, count(), countIf(c = 'true') FROM (${QA}) GROUP BY qid, coh ORDER BY min(si), coh LIMIT 60`);

  await section('17. lesson 1: wrong first answers and what followed (cohort b)', ['wrong first answers', 'people', 'finished lesson 1 d0', 'back d1', 'lesson d1'],
    `SELECT least(q.w, 3), count(), countIf(f.l1), countIf(f.b1), countIf(f.l_d1) FROM (
       SELECT pid, countIf(c != 'true') AS w, count() AS a FROM (${QA}) WHERE coh = 'b 28.12' GROUP BY pid
     ) q INNER JOIN (${F}) f ON f.pid = q.pid GROUP BY least(q.w, 3) ORDER BY least(q.w, 3)`);

  await section('18. lesson 1: the very first question, right or wrong (cohort b)', ['first answer', 'people', 'finished lesson 1 d0', 'back d1'],
    `SELECT q.c1, count(), countIf(f.l1), countIf(f.b1) FROM (
       SELECT pid, argMin(c, si) AS c1 FROM (${QA}) WHERE coh = 'b 28.12' GROUP BY pid
     ) q INNER JOIN (${F}) f ON f.pid = q.pid GROUP BY q.c1 ORDER BY q.c1`);

  // 19. week view of the same cohorts where it is already known: back on any of days 1-2 (b), days 1-7 (a, matured only)
  await section('19. cohort a (joined 19.11-21.12): D1 against back on days 2-7 only', ['finished a lesson d0', 'people', 'back d1', 'not d1 but back days 2-7', 'back any of days 1-7'],
    `SELECT fin, count(), countIf(b1), countIf(NOT b1 AND b27), countIf(b1 OR b27) FROM (
       SELECT p.person_id AS pid,
         countIf(e.event = 'lesson_completed' AND e.ed = p.d0) > 0 AS fin,
         countIf(e.event IN ('app_opened', 'day_started') AND e.ed = addDays(p.d0, 1)) > 0 AS b1,
         countIf(e.event IN ('app_opened', 'day_started') AND e.ed >= addDays(p.d0, 2) AND e.ed <= addDays(p.d0, 7)) > 0 AS b27
       FROM (${PPL}) p LEFT JOIN (${E}) e ON e.person_id = p.person_id
       WHERE p.ia = 1 AND p.d0 >= toDate('2026-11-19') AND p.d0 <= toDate('2026-12-21') GROUP BY p.person_id
     ) GROUP BY fin ORDER BY fin`);

  // 20. time of the day-1 return against the reminder: hour of the first open on day 1 (cohort b, reminder on)
  await section('20. hour of the first open on day 1 (cohort b)', ['reminder on', 'hour band', 'returners'],
    `SELECT rem, multiIf(h < 7, '00-06', h < 10, '07-09', h < 13, '10-12', h < 17, '13-16', h < 20, '17-19', h < 22, '20-21', '22-23') AS hb, count() FROM (
       SELECT p.person_id AS pid,
         argMaxIf(e.event, e.timestamp, e.event IN ('native_reminder_on', 'native_reminder_off') AND e.ed = p.d0) = 'native_reminder_on' AS rem,
         toHour(${TZ("minIf(e.timestamp, e.event IN ('app_opened', 'day_started') AND e.ed = addDays(p.d0, 1))")}) AS h,
         countIf(e.event IN ('app_opened', 'day_started') AND e.ed = addDays(p.d0, 1)) > 0 AS b1
       FROM (${PPL}) p LEFT JOIN (${E}) e ON e.person_id = p.person_id
       WHERE p.ia = 1 AND p.coh = 'b 28.12' GROUP BY p.person_id
     ) WHERE b1 GROUP BY rem, hb ORDER BY rem, hb`);

  // ================= round 2 (30.12 evening): what ChatGPT asked to check, and the calculator door =================
  const CALC = "(e.event IN ('calculator_opened', 'calculator_used') OR (e.event = 'tool_opened' AND e.tid IN ('discharge', 'left_at_discharge')))";
  const XQ = "(e.event = 'lesson_exited' AND e.lid = '0.2' AND e.ed = p.d0)";
  // one row per person: first exit from lesson 1 on day 0, calculator opens of day 0, lesson 1 finished, back next day
  const Q = `
    SELECT p.person_id AS pid, any(p.coh) AS coh,
      countIf(${XQ}) AS nq, minIf(e.timestamp, ${XQ}) AS tq, argMinIf(e.rsn, e.timestamp, ${XQ}) AS rsn1,
      groupArrayIf(e.timestamp, ${CALC} AND e.ed = p.d0) AS tcs,
      countIf(e.event = 'lesson_completed' AND e.lid = '0.2' AND e.ed = p.d0) > 0 AS l1,
      uniqIf(e.lid, e.event = 'lesson_completed' AND e.ed = p.d0) AS n0,
      countIf(e.event IN ('app_opened', 'day_started') AND e.ed = addDays(p.d0, 1)) > 0 AS b1,
      countIf(e.event = 'lesson_completed' AND e.ed = addDays(p.d0, 1)) > 0 AS l_d1
    FROM (${PPL}) p LEFT JOIN (${E}) e ON e.person_id = p.person_id
    WHERE p.ia = 1 AND p.coh IN ('b 28.12', 'c 29.12')
    GROUP BY p.person_id`;

  await section('21. left lesson 1 on day 0 (first exit) by the way they left (cohorts b and c)', ['cohort', 'way (quit = X then the dialog, back = phone back, away = came back after a long pause, shortcut = icon menu)', 'people', 'did not finish lesson 1 that day', 'back d1'],
    `SELECT coh, rsn1, count(), countIf(NOT l1), countIf(b1) FROM (${Q}) WHERE nq > 0 GROUP BY coh, rsn1 ORDER BY coh, count() DESC`);

  await section('22. people who left lesson 1 on day 0 and the grant calculator (cohorts b and c)', ['cohort', 'finished lesson 1 later that day', 'people who left', 'opened the calculator before the first exit', 'within 60 s after it', 'within 5 min after it', 'any time later that day', 'never opened it that day', 'back d1'],
    `SELECT coh, l1, count(), countIf(arrayExists(x -> x < tq, tcs)), countIf(arrayExists(x -> x >= tq AND dateDiff('second', tq, x) <= 60, tcs)),
       countIf(arrayExists(x -> x >= tq AND dateDiff('second', tq, x) <= 300, tcs)), countIf(arrayExists(x -> x >= tq, tcs)), countIf(length(tcs) = 0), countIf(b1)
     FROM (${Q}) WHERE nq > 0 GROUP BY coh, l1 ORDER BY coh, l1`);

  // order of the calculator against the first lesson of day 0
  const ORD = `
    SELECT p.person_id AS pid, any(p.coh) AS coh,
      minIf(e.timestamp, ${CALC} AND e.ed = p.d0) AS tc, countIf(${CALC} AND e.ed = p.d0) AS nc,
      minIf(e.timestamp, e.event = 'lesson_started' AND e.ed = p.d0) AS ts, countIf(e.event = 'lesson_started' AND e.ed = p.d0) AS ns,
      minIf(e.timestamp, e.event = 'lesson_completed' AND e.ed = p.d0) AS tf, countIf(e.event = 'lesson_completed' AND e.ed = p.d0) AS nf,
      argMinIf(e.lid, e.timestamp, e.event = 'lesson_completed' AND e.ed = p.d0) AS first_lid,
      argMaxIf(e.event, e.timestamp, e.event IN ('native_reminder_on', 'native_reminder_off') AND e.ed = p.d0) = 'native_reminder_on' AS rem,
      countIf(e.event = 'calc_lesson_shown' AND e.ed = p.d0) > 0 AS door, countIf(e.event = 'calc_lesson_tapped' AND e.ed = p.d0) > 0 AS door_tap,
      countIf(e.event = 'lesson_started_from_tool' AND e.ed = p.d0) > 0 AS from_tool,
      countIf(e.event = 'lesson_completed' AND e.lid = '2.1' AND e.ed = p.d0) > 0 AS l21,
      countIf(e.event = 'lesson_completed' AND e.lid = '0.2' AND e.ed = p.d0) > 0 AS l02,
      any(p.h0) AS h0, any(p.m0) AS m0,
      countIf(e.event IN ('app_opened', 'day_started') AND e.ed = addDays(p.d0, 1)) > 0 AS b1,
      countIf(e.event = 'lesson_completed' AND e.ed = addDays(p.d0, 1)) > 0 AS l_d1,
      countIf(e.event IN ('calculator_used', 'tool_used', 'tool_completed') AND e.ed = addDays(p.d0, 1)) > 0 AS t_d1,
      sumIf(e.vis, e.event = 'app_hidden' AND e.ed = addDays(p.d0, 1)) AS vis_d1,
      countIf(e.event IN ('app_opened', 'day_started') AND e.ed = addDays(p.d0, 2)) > 0 AS b2,
      countIf(e.event = 'lesson_completed' AND e.ed = addDays(p.d0, 2)) > 0 AS l_d2
    FROM (${PPL}) p LEFT JOIN (${E}) e ON e.person_id = p.person_id
    WHERE p.ia = 1 AND p.coh IN ('a 19.11-27.12', 'b 28.12', 'c 29.12')
    GROUP BY p.person_id`;

  await section('23. the calculator against the first lesson of day 0 (cohort b)', ['order', 'people', 'finished a lesson d0', 'reminder on', 'back d1', 'lesson d1'],
    `SELECT multiIf(nc = 0, '4 no calculator', ns = 0 OR tc < ts, '1 calculator before any lesson', nf = 0 OR tc < tf, '2 calculator in the middle of the first lesson', '3 calculator after finishing a lesson') AS o,
       count(), countIf(nf > 0), countIf(rem), countIf(b1), countIf(l_d1)
     FROM (${ORD}) WHERE coh = 'b 28.12' GROUP BY o ORDER BY o`);

  await section('24. the button from the calculator to the deposit lesson (live 28.12 19:20 IL): joined before / after', ['group', 'people', 'opened the calculator d0', 'saw the button', 'tapped it', 'started a lesson from the tool', 'finished the deposit lesson (2.1) d0', 'finished lesson 1 (0.2) d0', 'finished any lesson d0', 'reminder on', 'back d1 (c: 30.12 not over)', 'lesson d1'],
    `SELECT multiIf(coh = 'c 29.12', '3 joined 29.12', h0 > 19 OR (h0 = 19 AND m0 >= 20), '2 joined 28.12 from 19:20', '1 joined 28.12 before 19:20') AS g,
       count(), countIf(nc > 0), countIf(door), countIf(door_tap), countIf(from_tool), countIf(l21), countIf(l02), countIf(nf > 0), countIf(rem), countIf(b1), countIf(l_d1)
     FROM (${ORD}) WHERE coh IN ('b 28.12', 'c 29.12') GROUP BY g ORDER BY g`);

  await section('25. which lesson was finished first on day 0 (cohorts b and c)', ['cohort', 'first lesson finished', 'people', 'finished 2+ lessons d0', 'reminder on', 'back d1 (c: not over)', 'lesson d1'],
    `SELECT coh, if(first_lid IN ('0.2', '2.1'), first_lid, 'other'), count(), countIf(nf >= 2), countIf(rem), countIf(b1), countIf(l_d1) FROM (${ORD}) WHERE coh IN ('b 28.12', 'c 29.12') AND nf > 0 GROUP BY coh, if(first_lid IN ('0.2', '2.1'), first_lid, 'other') ORDER BY coh, count() DESC`);

  await section('26. the day after the return: day 2 by what day 1 looked like (cohort b; day 2 = 30.12, not over)', ['day 1', 'people', 'back d2 so far', 'lesson finished d2 so far'],
    `SELECT multiIf(NOT b1, '0 did not come back d1', l_d1, '1 d1: finished a lesson', t_d1, '2 d1: a tool, no lesson', vis_d1 < 30, '4 d1: under 30 s, nothing', '3 d1: nothing, 30 s or more') AS s, count(), countIf(b2), countIf(l_d2)
     FROM (${ORD}) WHERE coh = 'b 28.12' GROUP BY s ORDER BY s`);

  await section('27. came back the next day AND finished a lesson there, of all new people (all three cohorts)', ['cohort', 'people', 'back d1', 'back d1 and finished a lesson', 'finished a lesson d0', 'of them back d1 and finished a lesson'],
    `SELECT coh, count(), countIf(b1), countIf(l_d1), countIf(nf > 0), countIf(nf > 0 AND l_d1) FROM (${ORD}) GROUP BY coh ORDER BY coh`);

  console.log(`\nDone. Today (IL): ${(await hogql(`SELECT toString(${TODAY})`))[0][0]}`);
})().catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
