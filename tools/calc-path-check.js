/* Calculator-path check (1.1.2027): the read of the calculator-path test (config.calcPathTest).
   The test has been on since 1.1.2027 10:02 Israel time (app 0.89.2). Every phone whose first day is 1.1.2027 or later is
   drawn once: 'path' sees the line "באת לחשב את מענק השחרור? לחשב עכשיו" on the first screen and in lesson 1's exit
   window, 'base' sees the app as it was. The group is on every event (calc).

   Everyone who was drawn is counted, not only the people who tapped the line (so the two groups stay comparable):
     2. the two numbers the test is judged by: came back the next day, and came back the next day AND finished a lesson
     3-4. the same by surface, and inside each group of the one-offer reminder test (ask1), which runs on the same people
     5. the control: lessons on days 0 to 3. It shows a gain that is only lesson 1 moved from today to tomorrow, and
        people who come back for the grant and stop at the general lessons
     6. the first day, group against group (so a drop in lesson starts is seen early)
     7-8. the path's own funnel, and the next-day return inside the path group by what a person did (a split, not a cause)
     9. the same two numbers for the people who joined in the five days before the switch went on
   What was agreed before the test (30.12.2026): it passes when 25% of everyone drawn come back the next day and 10% come
   back and finish a lesson. About 430 people in each group are needed to tell 5% from 10%; with fewer it is a direction.

   Counts only, never an id (the Actions log of this repository is public). The person's sums are never sent by the app,
   so they are not here either. Team devices are left out (tools/team.js), "came back" comes from tools/retention-def.js.
   Use: FROM='2027-01-01 10:03' node tools/calc-path-check.js   (first open at that Israel-time minute or later) */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const FROM = (process.env.FROM || '2027-01-01 10:03').trim();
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
let failed = 0;
async function section(title, head, query, notes) {
  try {
    const rows = await hogql(query);
    console.log(`\n=== ${title} ===`);
    for (const n of notes || []) console.log('  ' + n);
    console.log('  ' + head.join(' | '));
    for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === undefined || x === '' ? '-' : String(x))).join(' | '));
    if (!rows.length) console.log('  (עוד אין אנשים בקבוצה הזאת)');
  } catch (e) { failed++; console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 400)}`); }
}

const day = (t) => `toDate(toTimeZone(${t}, 'Asia/Jerusalem'))`;
const P = (k, a) => `toString(${a || ''}properties.${k})`;
const CTRY = P('$geoip_country_code');
const IOS = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')"; // long before FROM, so an old person is never taken for a new one

(async () => {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(FROM)) throw new Error("FROM must look like '2027-01-01 10:03' (Israel time).");
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const FROM_DAY = FROM.slice(0, 10);
  const now = await hogql("SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))");
  console.log(`Calculator-path check. Now: ${now[0] && now[0][0]}.`);
  console.log(`Group: new people from Israel whose first open was at ${FROM} Israel time or later, team out. Everyone drawn is counted, not only those who tapped.`);
  console.log('Agreed before the test: it passes at 25% back the next day and 10% back the next day with a finished lesson. About 430 people per group tell 5% from 10%; fewer is a direction only.');
  console.log('D1 counts only people whose next day is already over. Sections 7 and 8 show who did what, not why.');
  const team = await loadTeam(hogql);
  const T = team.not(), TE = team.not('e.');
  console.log(team.line());

  // the people: day 0 and the days they opened the app
  const people = (who) => `
    SELECT person_id, d0, ds, ia FROM (
      SELECT person_id, min(timestamp) AS t0, ${day('min(timestamp)')} AS d0, groupUniqArray(${day('timestamp')}) AS ds, max(${IOS}) AS ia, argMin(${CTRY}, timestamp) AS c
      FROM events WHERE ${R.OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) WHERE c = 'IL' AND ${who}`;
  const ev = (name) => `e.event = '${name}'`;
  const any = (cond) => `countIf(${cond}) > 0`;
  const on0 = (cond) => `countIf(${cond} AND ${day('e.timestamp')} = p.d0) > 0`;
  const inSet = (k, vals) => `${P(k, 'e.')} IN (${vals.map((v) => `'${v}'`).join(', ')})`;
  const EVENTS = ['app_opened', 'day_started', 'first_open', 'lesson_started', 'lesson_completed', 'calc_path_offered', 'calc_path_tapped', 'calc_path_result',
    'calc_path_started', 'calc_path_completed', 'calc_path_exited', 'calc_path_return', 'native_reminder_on', 'push_subscribed'].map((x) => `'${x}'`).join(', ');
  // one row per person. arm0 / a10 = the group on their events (the newest value, they do not change)
  const rows = (who, firstDay) => `
    SELECT p.person_id AS pid, p.d0 AS d0, p.ds AS ds, p.ia AS ia, ${R.TODAY} AS td,
      argMaxIf(${P('calc', 'e.')}, e.timestamp, ${inSet('calc', ['path', 'base'])}) AS arm0,
      argMaxIf(${P('ask1', 'e.')}, e.timestamp, ${inSet('ask1', ['one', 'base'])}) AS a10,
      groupUniqArrayIf(${day('e.timestamp')}, ${ev('lesson_completed')}) AS ld,
      uniqIf(${P('lesson_id', 'e.')}, ${ev('lesson_completed')} AND ${day('e.timestamp')} <= addDays(p.d0, 3)) AS l03,
      ${on0(ev('lesson_started'))} AS ls0, ${on0(ev('lesson_completed'))} AS lc0,
      ${on0("e.event IN ('native_reminder_on', 'push_subscribed')")} AS rem0,
      ${any(ev('calc_path_offered'))} AS saw,
      ${any(`${ev('calc_path_offered')} AND ${P('place', 'e.')} = 'first'`)} AS saw1, ${any(`${ev('calc_path_offered')} AND ${P('place', 'e.')} = 'exit'`)} AS saw2,
      ${any(ev('calc_path_tapped'))} AS tap, ${any(ev('calc_path_result'))} AS gotres, ${any(ev('calc_path_started'))} AS qst,
      ${any(ev('calc_path_completed'))} AS cp, ${on0(ev('calc_path_completed'))} AS cp0, ${any(ev('calc_path_exited'))} AS lft, ${any(ev('calc_path_return'))} AS rback
    FROM events e INNER JOIN (${people(who)}) p ON e.person_id = p.person_id
    WHERE e.event IN (${EVENTS}) AND e.timestamp >= toDateTime('${firstDay} 00:00:00') - INTERVAL 1 DAY AND ${TE}
    GROUP BY p.person_id, p.d0, p.ds, p.ia`;
  const PP = rows(`toString(toTimeZone(t0, 'Asia/Jerusalem')) >= '${FROM}:00'`, FROM_DAY);
  // the five days before the switch went on (27.12 to 31.12.2026): nobody there was drawn, so they show where the two numbers stood
  const BEFORE = rows("d0 >= toDate('2026-12-27') AND d0 <= toDate('2026-12-31')", '2026-12-27');
  const ARM = "multiIf(arm0 = 'path', 'path', arm0 = 'base', 'base', '(no group on their events)')";
  const A1 = "multiIf(a10 = 'one', 'one offer', a10 = 'base', 'three hours', 'not drawn')";
  const by = (title, head, expr, cols, where, notes, from) => section(title, ['group', ...head],
    `SELECT ${expr} AS g, ${cols.join(', ')} FROM (${from || PP}) WHERE ${where || '1 = 1'} GROUP BY g ORDER BY g`, notes);

  // the two numbers of the test
  const e1 = `countIf(${R.can1('d0', 'td')})`, n1 = `countIf(${R.d1('d0', 'ds', 'td')})`;
  const l1 = `countIf(${R.can1('d0', 'td')} AND has(ld, addDays(d0, 1)))`;
  const MAIN = ['count()', e1, n1, R.pct(n1, e1), l1, R.pct(l1, e1)];
  const MAIN_HEAD = ['new', 'D1 eligible', 'D1 back', 'D1 %', 'back on day 1 and finished a lesson', '%'];

  await by('1. החלוקה לקבוצות (אמורה להיות קרובה לחצי-חצי)', ['new', 'iPhone app', 'web / other'], ARM, ['count()', 'countIf(ia)', 'countIf(NOT ia)']);
  await by('2. המדד הראשי: חזרו למחרת, וחזרו למחרת וגם סיימו שיעור', MAIN_HEAD, ARM, MAIN, null,
    ['היעד לקבוצת path: 25% חוזרים למחרת, ו-10% חוזרים למחרת ומסיימים שיעור.']);
  await by('3. אותו דבר לפי משטח', MAIN_HEAD, `concat(${ARM}, ', ', if(ia, 'iPhone app', 'web / other'))`, MAIN);
  await by('4. אותו דבר בתוך כל קבוצה של ניסוי "הצעה אחת לתזכורת"', MAIN_HEAD, `concat(${ARM}, ', ', ${A1})`, MAIN, null,
    ['מסלול המחשבון שומר על מסך שלוש השעות שלו בשתי הקבוצות של הניסוי ההוא.']);

  // the control, for people whose day 3 is over
  const can3 = 'd0 <= addDays(td, -4)';
  const in03 = (a, b) => `arrayExists(x -> x >= addDays(d0, ${a}) AND x <= addDays(d0, ${b}), ld)`;
  const days03 = 'length(arrayFilter(x -> x >= d0 AND x <= addDays(d0, 3), ld))';
  await by('5. הבקרה: שיעורים בימים 0 עד 3 (רק מי שיום 3 שלו כבר נגמר)',
    ['eligible', 'finished a lesson on days 0-3', 'on days 1-3', 'on days 2-3', '2+ different lessons by day 3', 'lesson days per person (0-3)', 'the same, with the path\'s first day counted'],
    ARM, [`countIf(${can3})`, `countIf(${can3} AND ${in03(0, 3)})`, `countIf(${can3} AND ${in03(1, 3)})`, `countIf(${can3} AND ${in03(2, 3)})`, `countIf(${can3} AND l03 >= 2)`,
      `round(avgIf(${days03}, ${can3}), 2)`, `round(avgIf(${days03} + if(cp0 AND NOT has(ld, d0), 1, 0), ${can3}), 2)`], null,
    ['אם ב-path חוזרים למחרת יותר אבל "ימים 2-3" ו"2 שיעורים ומעלה" לא עולים, המסלול רק דחה את שיעור 1 ליום אחד.']);

  await by('6. היום הראשון, קבוצה מול קבוצה', ['new', 'started a lesson', 'finished a lesson', 'finished the path', 'finished a lesson or the path', 'reminder on'],
    ARM, ['count()', 'countIf(ls0)', 'countIf(lc0)', 'countIf(cp0)', 'countIf(lc0 OR cp0)', 'countIf(rem0)']);

  await by('7. המשפך של המסלול (קבוצת path בלבד)',
    ['new', 'saw the line', 'on the first screen', 'in the exit window', 'tapped', 'got a result', 'started the 3 questions', 'finished the path', 'left in the middle', 'came back to the promised lesson'],
    "'path'", ['count()', 'countIf(saw)', 'countIf(saw1)', 'countIf(saw2)', 'countIf(tap)', 'countIf(gotres)', 'countIf(qst)', 'countIf(cp)', 'countIf(lft)', 'countIf(rback)'], "arm0 = 'path'");
  await by('8. קבוצת path: חזרה למחרת לפי מה שעשו ביום הראשון', MAIN_HEAD,
    "multiIf(cp0, '1 finished the path', tap, '2 tapped, did not finish', saw, '3 saw the line, did not tap', '4 did not see the line')", MAIN, "arm0 = 'path'",
    ['פיצול ולא סיבה: מי שלוחץ על השורה רצה יותר מלכתחילה.']);

  await by('9. לפני ההדלקה, להשוואה: מי שהצטרף מ-27.12 עד 31.12.2026', MAIN_HEAD, "if(ia, 'iPhone app', 'web / other')", MAIN, null,
    ['אף אחד מהם לא הוגרל. זה הגל של סרטון המחשבון, אז הקהל שונה ממי שמצטרף עכשיו.'], BEFORE);

  if (failed) { console.error(`${failed} sections failed`); process.exit(1); }
})().catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
