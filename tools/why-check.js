/* Why check (10.12.2026, Jonathan: "תנסה להבין למה הנתונים ככה גרועים").
   A one-off diagnosis of the failing stage-A gate (D1 ~20% vs 25-30%) and the lesson-1 / lesson-2 leak, by Lean Startup
   "five whys": every section splits the same group (new people from Israel, first open 21.11 or later, team out) by one
   suspect cause and prints D1 next to it. Counts only, no ids (the Actions log of this repository is public).
   Definitions come from tools/retention-def.js. */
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
  for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === undefined || x === '' ? '-' : Array.isArray(x) ? x.join(',') : String(x))).join(' | '));
};
async function section(title, head, query) {
  try { print(title, head, await hogql(query)); } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 400)}`); }
}
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const CTRY = 'toString(properties.$geoip_country_code)';
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const ANDROID_APP = "(toString(properties.source) = 'android' OR toString(properties.surface) = 'android_app')";
const P = (k) => `toString(properties.${k})`;
const SINCE = "timestamp >= toDateTime('2026-11-15 00:00:00')";
const FROM_D = "toDate('2026-11-21')";

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Why check. Now: ${now[0] && now[0][0]}. Group: new people from Israel, first open 21.11+ (Israel time), team out.`);
  const team = await loadTeam(hogql);
  const T = team.not();
  const TE = team.not('e.');
  console.log(team.line());

  // people: day 0, the days they opened, surface, hour and weekday of the first open
  const PB = `
    SELECT person_id, min(timestamp) AS t0, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0,
      argMin(${CTRY}, timestamp) AS c, groupUniqArray(toDate(${IL})) AS ds, max(${IOS_APP}) AS ia, max(${ANDROID_APP}) AS aa,
      argMin(${P('app_version')}, timestamp) AS v0
    FROM events WHERE ${R.OPEN} AND ${SINCE} AND ${T} GROUP BY person_id`;
  // per person: what they did (day 0 = d0, day 1 = d0 + 1)
  const DAYE = `toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem'))`;
  const PP = `
    SELECT p.person_id AS pid, p.t0 AS t0, p.d0 AS d0, p.ds AS ds, p.ia AS ia, p.aa AS aa, p.v0 AS v0,
      ${R.TODAY} AS td,
      argMinIf(toString(e.properties.acquisition_source), e.timestamp, toString(e.properties.acquisition_source) NOT IN ('', 'null')) AS src,
      argMaxIf(toString(e.properties.status), e.timestamp, toString(e.properties.status) NOT IN ('', 'null')) AS st,
      countIf(e.event = 'lesson_started' AND ${DAYE} = p.d0) AS ls0,
      countIf(e.event = 'lesson_completed' AND ${DAYE} = p.d0) AS lc0,
      countIf(e.event = 'lesson_completed' AND ${DAYE} = addDays(p.d0, 1)) AS lc1,
      countIf(e.event = 'lesson_completed') AS lcAll,
      countIf(e.event = 'push_clicked' AND ${DAYE} = addDays(p.d0, 1)) AS pc1,
      countIf((e.event IN ('native_reminder_on', 'push_subscribed') OR (e.event = 'reminder_ask_result' AND toString(e.properties.result) = 'on')) AND ${DAYE} = p.d0) AS rem0,
      countIf(e.event IN ('push_popup_shown', 'reminder_ask_result') AND ${DAYE} = p.d0) AS ask0,
      countIf(e.event IN ('practical_goal_shown', 'goal_set') AND ${DAYE} = p.d0) AS goal0,
      dateDiff('second', minIf(e.timestamp, ${DAYE} = p.d0), maxIf(e.timestamp, ${DAYE} = p.d0)) AS sec0,
      countIf(${DAYE} = p.d0) AS ev0,
      countIf(e.event = 'question_answered' AND ${DAYE} = p.d0 AND toString(e.properties.correct) = 'false') AS wrong0,
      countIf(e.event = 'question_answered' AND ${DAYE} = p.d0) AS ans0
    FROM events e INNER JOIN (${PB}) p ON e.person_id = p.person_id
    WHERE e.${SINCE} AND ${TE} AND p.c = 'IL' AND p.d0 >= ${FROM_D}
    GROUP BY p.person_id, p.t0, p.d0, p.ds, p.ia, p.aa, p.v0`;
  const HEAD = ['new', 'started a lesson day 0', 'finished 1+ day 0', ...R.HEAD.slice(0, 3), 'week 1 eligible', 'week 1 back', 'week 1 %'];
  const COLS = `count(), countIf(ls0 > 0), countIf(lc0 > 0),
    countIf(${R.can1('d0', 'td')}), countIf(${R.d1('d0', 'ds', 'td')}), ${R.pct(`countIf(${R.d1('d0', 'ds', 'td')})`, `countIf(${R.can1('d0', 'td')})`)},
    countIf(${R.can7('d0', 'td')}), countIf(${R.w1('d0', 'ds', 'td')}), ${R.pct(`countIf(${R.w1('d0', 'ds', 'td')})`, `countIf(${R.can7('d0', 'td')})`)}`;
  const by = (title, expr) => section(`D1 לפי ${title}`, ['segment', ...HEAD], `SELECT ${expr} AS g, ${COLS} FROM (${PP}) GROUP BY g ORDER BY g`);

  // ---- part 3: only people whose first open was on app 0.50+ (their source is known from the first open, no survivor bias) ----
  const by2 = (title, where, expr) => section(`D1 לפי ${title}`, ['segment', ...HEAD], `SELECT ${expr} AS g, ${COLS} FROM (${PP}) WHERE ${where} GROUP BY g ORDER BY g`);
  const V50 = "match(v0, '^(0\\\\.[5-9][0-9]|[1-9])')";
  await by2('גרסה 0.50+ בפתיחה הראשונה: משטח', V50, "if(ia, '1 iPhone', if(aa, '2 Android', '3 web'))");
  await by2('גרסה 0.50+: אייפון, שיעורים ביום 0', `${V50} AND ia`, "multiIf(lc0 = 0 AND ls0 = 0, '0 never started', lc0 = 0, '1 started, none finished', lc0 = 1, '2 one lesson', '3 two+ lessons')");
  await by2('גרסה 0.50+: אייפון שסיים שיעור, תזכורת', `${V50} AND ia AND lc0 > 0`, "multiIf(rem0 > 0, '1 reminder on', ask0 > 0, '2 asked, not on', '3 never asked')");
  await by2('גרסה 0.50+: אייפון, מקור', `${V50} AND ia`, "if(src = '', '(none)', src)");
  if (process.env.PART !== 'all') return;

  if (false) {
  await by2('משטח × התחילו שיעור ביום 0', '1', "concat(if(ia, 'iPhone', if(aa, 'Android', 'web')), ' / ', if(ls0 > 0, 'started', 'never started day 0'))");
  await by2('מקור × שבוע (אייפון בלבד)', 'ia', "concat(if(src = '', '(before 0.50)', src), ' / ', toString(toStartOfWeek(d0, 0)))");
  await by2('אייפון app_store: שיעורים ביום 0', "ia AND src = 'app_store'", "multiIf(lc0 = 0 AND ls0 = 0, '0 never started', lc0 = 0, '1 started, none finished', lc0 = 1, '2 one lesson', '3 two+ lessons')");
  await by2('אייפון app_store: תזכורת', "ia AND src = 'app_store' AND lc0 > 0", "multiIf(rem0 > 0, '1 reminder on', ask0 > 0, '2 asked, not on', '3 never asked')");
  await by2('ווב: מקור', 'NOT ia AND NOT aa', "if(src = '', '(before 0.50)', src)");
  await section('לא התחילו שיעור ביום 0: כמה זמן ראו את המסך הראשון ומה עשו', ['surface', 'people', 'saw start 3s+', 'saw start 10s+', 'saw start 30s+', 'tour started', 'left start screen', 'median sec day 0'], `
    SELECT if(q.ia, 'iPhone', if(q.aa, 'Android', 'web')), uniq(q.pid),
      uniqIf(q.pid, e.event = 'start_screen_still' AND toString(e.properties.seconds) = '3'),
      uniqIf(q.pid, e.event = 'start_screen_still' AND toString(e.properties.seconds) = '10'),
      uniqIf(q.pid, e.event = 'start_screen_still' AND toString(e.properties.seconds) = '30'),
      uniqIf(q.pid, e.event = 'tour_started'), uniqIf(q.pid, e.event = 'start_screen_left'), quantile(0.5)(q.sec0)
    FROM events e INNER JOIN (SELECT pid, ia, aa, sec0, d0 FROM (${PP}) WHERE ls0 = 0) q ON e.person_id = q.pid
    WHERE e.${SINCE} AND ${DAYE} = q.d0 GROUP BY 1 ORDER BY 1`);
  await section('מי שחזר ביום 1 ולא סיים שיעור ביום 1: מה עשו ביום 1', ['event', 'people'], `
    SELECT e.event, uniq(e.person_id) FROM events e INNER JOIN (SELECT pid, d0 FROM (${PP}) WHERE has(ds, addDays(d0, 1)) AND lc1 = 0) q ON e.person_id = q.pid
    WHERE e.${SINCE} AND ${DAYE} = addDays(q.d0, 1) AND e.event NOT LIKE '$%' GROUP BY e.event ORDER BY uniq(e.person_id) DESC LIMIT 25`);
  await section('מי שחזר ביום 1 ולא סיים שיעור: כמה זמן היו באפליקציה ביום 1', ['bucket', 'people'], `
    SELECT multiIf(s < 30, '1 <30s', s < 120, '2 30s-2m', s < 600, '3 2-10m', '4 10m+'), count() FROM (
      SELECT e.person_id, dateDiff('second', min(e.timestamp), max(e.timestamp)) AS s FROM events e INNER JOIN (SELECT pid, d0 FROM (${PP}) WHERE has(ds, addDays(d0, 1)) AND lc1 = 0) q ON e.person_id = q.pid
      WHERE e.${SINCE} AND ${DAYE} = addDays(q.d0, 1) GROUP BY e.person_id) GROUP BY 1 ORDER BY 1`);
  await section('reminder_sent / push_clicked: כמה תזכורות נשלחו לחדשים ומה נלחץ', ['event', 'kind', 'events', 'people'], `
    SELECT event, ${P('kind')}, count(), uniq(person_id) FROM events WHERE event IN ('reminder_sent', 'push_clicked', 'push_shown') AND ${SINCE} AND ${T} AND person_id IN (SELECT pid FROM (${PP}))
    GROUP BY 1, 2 ORDER BY 1, 3 DESC`);
  }

  await by('הכל', "'all'");
  await by('משטח (אייפון / אנדרואיד / ווב)', "if(ia, '1 iPhone app', if(aa, '2 Android app', '3 web'))");
  await by('מקור (acquisition_source)', "if(src = '', '(none)', src)");
  await by('שיעורים שסיימו ביום 0', "multiIf(lc0 = 0 AND ls0 = 0, '0 never started', lc0 = 0, '1 started, none finished', lc0 = 1, '2 one lesson', lc0 = 2, '3 two lessons', '4 three+ lessons')");
  await by('תזכורת ביום 0 (בקרב מי שסיים שיעור ביום 0)', "if(lc0 = 0, 'z no lesson day 0', multiIf(rem0 > 0, '1 reminder on', ask0 > 0, '2 asked, not on', '3 never asked'))");
  await by('יעד אישי ביום 0 (בקרב מי שסיים שיעור)', "if(lc0 = 0, 'z no lesson day 0', if(goal0 > 0, '1 saw goal step', '2 no goal step'))");
  await by('סטטוס (pre = לפני צבא, soldier, sadir = משוחרר...)', "if(st = '', '(not set)', st)");
  await by('יום בשבוע של יום 0 (1 = שני ... 7 = ראשון)', 'toDayOfWeek(d0)');
  await by('סוף שבוע מול אמצע שבוע (יום 0)', "if(toDayOfWeek(d0) IN (4, 5, 6), '1 Thu-Sat', '2 Sun-Wed')");
  await by('שעת הפתיחה הראשונה (שעון ישראל)', "multiIf(toHour(toTimeZone(t0, 'Asia/Jerusalem')) < 6, '1 00-06', toHour(toTimeZone(t0, 'Asia/Jerusalem')) < 12, '2 06-12', toHour(toTimeZone(t0, 'Asia/Jerusalem')) < 18, '3 12-18', toHour(toTimeZone(t0, 'Asia/Jerusalem')) < 21, '4 18-21', '5 21-24')");
  await by('זמן באפליקציה ביום 0', "multiIf(sec0 < 60, '1 <1 min', sec0 < 180, '2 1-3 min', sec0 < 420, '3 3-7 min', sec0 < 900, '4 7-15 min', '5 15+ min')");
  await by('טעויות ביום 0 (בקרב מי שענה)', "if(ans0 = 0, 'z answered nothing', multiIf(wrong0 = 0, '1 no mistakes', wrong0 / ans0 < 0.2, '2 <20% wrong', wrong0 / ans0 < 0.4, '3 20-40% wrong', '4 40%+ wrong'))");
  await by('גרסה בפתיחה הראשונה', "if(match(v0, '^0\\\\.5[6-9]'), '2 0.56+ (lean done screen, goal reminder)', '1 before 0.56')");
  await by('שבוע יום 0', "toString(toStartOfWeek(d0, 0))");

  await section('מי שחזר ביום 1: מה עשו (D1 returners)', ['group', 'came back day 1', 'finished a lesson on day 1', 'came via a reminder (push_clicked) day 1'], `
    SELECT if(lc0 > 0, 'finished lesson day 0', 'no lesson day 0'), countIf(has(ds, addDays(d0, 1))), countIf(has(ds, addDays(d0, 1)) AND lc1 > 0), countIf(has(ds, addDays(d0, 1)) AND pc1 > 0)
    FROM (${PP}) WHERE ${R.can1('d0', 'td')} GROUP BY 1 ORDER BY 1`);

  // ---- the lessons themselves ----
  const NEWIL = `person_id IN (SELECT pid FROM (${PP}))`;
  await section('השיעור הראשון שהתחילו (first time)', ['lesson_id', 'people'], `
    SELECT l, count() FROM (SELECT person_id, argMin(${P('lesson_id')}, timestamp) AS l FROM events
      WHERE event = 'lesson_started' AND ${SINCE} AND ${T} AND ${NEWIL} GROUP BY person_id) GROUP BY l ORDER BY count() DESC LIMIT 8`);

  // steps of the first two path lessons, for first-time players: how many people reached each step, and the time on it
  await section('שלבי השיעורים הראשונים: כמה אנשים הגיעו לכל שלב (first time, mode lesson)',
    ['lesson', 'step', 'kind', 'question / screen', 'people reached', 'median sec on the step before'], `
    SELECT ${P('lesson_id')} AS l, toInt(${P('step_index')}) AS s, any(${P('step_kind')}), any(if(${P('question_id')} NOT IN ('', 'null'), ${P('question_id')}, ${P('screen_id')})),
      uniq(person_id), quantile(0.5)(toFloatOrNull(${P('prev_sec')}))
    FROM events WHERE event = 'step_viewed' AND ${P('mode')} = 'lesson' AND ${SINCE} AND ${T} AND ${NEWIL}
      AND ${P('retry')} != 'true' AND ${P('review')} != 'true'
      AND ${P('lesson_id')} IN (SELECT l FROM (SELECT ${P('lesson_id')} AS l, uniq(person_id) AS n FROM events WHERE event = 'lesson_started' AND ${SINCE} AND ${T} AND ${NEWIL} GROUP BY l ORDER BY n DESC LIMIT 3))
    GROUP BY l, s ORDER BY l, s`);

  await section('שאלות בשיעורים הראשונים: אחוז נכון בניסיון ראשון', ['lesson', 'question', 'type', 'answered (people)', 'correct %', 'median sec'], `
    SELECT ${P('lesson_id')} AS l, ${P('question_id')} AS q, any(${P('question_type')}), uniq(person_id), round(100 * countIf(${P('correct')} = 'true') / count()), quantile(0.5)(toFloatOrNull(${P('time_sec')}))
    FROM events WHERE event = 'question_answered' AND ${P('mode')} = 'lesson' AND ${P('retry')} != 'true' AND ${P('review')} != 'true' AND ${SINCE} AND ${T} AND ${NEWIL}
      AND ${P('lesson_id')} IN (SELECT l FROM (SELECT ${P('lesson_id')} AS l, uniq(person_id) AS n FROM events WHERE event = 'lesson_started' AND ${SINCE} AND ${T} AND ${NEWIL} GROUP BY l ORDER BY n DESC LIMIT 3))
    GROUP BY l, q ORDER BY l, min(toInt(${P('step_index')}))`);

  await section('יציאה מהשיעור באמצע (lesson_exited, first time): איפה', ['lesson', 'step', 'kind', 'people', 'median lesson sec', 'median wrong so far'], `
    SELECT ${P('lesson_id')}, toInt(${P('step_index')}) AS s, any(${P('step_kind')}), uniq(person_id), quantile(0.5)(toFloatOrNull(${P('lesson_sec')})), quantile(0.5)(toFloatOrNull(${P('wrong_so_far')}))
    FROM events WHERE event = 'lesson_exited' AND ${P('first_time')} = 'true' AND ${SINCE} AND ${T} AND ${NEWIL}
    GROUP BY ${P('lesson_id')}, s ORDER BY uniq(person_id) DESC LIMIT 15`);

  await section('למה הפסיקו את השיעור (שאלת היציאה, כל מישראל מאז 3.12)', ['reason', 'answers'], `
    SELECT ${P('reason')}, count() FROM events WHERE event = 'lesson_exit_reason_answered' AND timestamp >= toDateTime('2026-12-03 00:00:00') AND ${T} AND ${CTRY} = 'IL'
    GROUP BY 1 ORDER BY 2 DESC`);
  await section('שאלת היציאה: הוצגה / ענו / דילגו', ['event', 'people'], `
    SELECT event, uniq(person_id) FROM events WHERE event IN ('lesson_exit_reason_shown', 'lesson_exit_reason_answered', 'lesson_exit_reason_skipped') AND timestamp >= toDateTime('2026-12-03 00:00:00') AND ${T}
    GROUP BY event`);

  // after the first finished lesson: the last thing they did on day 0, for those who did not start another lesson that day
  await section('סיימו שיעור 1 ולא התחילו עוד שיעור ביום 0: האירוע האחרון שלהם ביום 0', ['last event', 'people'], `
    SELECT le, count() FROM (
      SELECT e.person_id, argMax(e.event, e.timestamp) AS le
      FROM events e INNER JOIN (SELECT pid, d0 FROM (${PP}) WHERE lc0 = 1 AND ls0 = 1) q ON e.person_id = q.pid
      WHERE e.${SINCE} AND ${DAYE} = q.d0 AND e.event NOT IN ('$pageview', '$pageleave', '$autocapture', 'sheet_closed', '$web_vitals')
      GROUP BY e.person_id) GROUP BY le ORDER BY count() DESC LIMIT 15`);

  await section('לא התחילו שיעור בכלל: האירוע האחרון וזמן באפליקציה', ['last event', 'people', 'median sec on day 0'], `
    SELECT le, count(), quantile(0.5)(s) FROM (
      SELECT e.person_id, argMax(e.event, e.timestamp) AS le, any(q.sec0) AS s
      FROM events e INNER JOIN (SELECT pid, d0, sec0 FROM (${PP}) WHERE ls0 = 0 AND lcAll = 0) q ON e.person_id = q.pid
      WHERE e.${SINCE} AND e.event NOT IN ('$pageview', '$pageleave', '$autocapture', 'sheet_closed', '$web_vitals')
      GROUP BY e.person_id) GROUP BY le ORDER BY count() DESC LIMIT 12`);

  await section('done screen של שיעור 1: הוצג "לשיעור הבא" / נלחץ', ['event', 'people (new IL)'], `
    SELECT event, uniq(person_id) FROM events WHERE event IN ('done_next_shown', 'done_next_tapped', 'first_done_lean_shown', 'practical_action_shown', 'practical_action_answered', 'practical_goal_shown', 'reminder_ask_result', 'push_popup_shown')
      AND ${SINCE} AND ${T} AND ${NEWIL} GROUP BY event ORDER BY event`);

  // ---- are reminders actually reaching people? ----
  await section('תזכורות לפי יום (כל מישראל): הודלקו, נלחצו', ['day', 'reminder turned on (people)', 'push clicked (people)', 'push_shown events'], `
    SELECT toDate(${IL}) AS d, uniqIf(person_id, event IN ('native_reminder_on', 'push_subscribed')), uniqIf(person_id, event = 'push_clicked'), countIf(event = 'push_shown')
    FROM events WHERE event IN ('native_reminder_on', 'push_subscribed', 'push_clicked', 'push_shown') AND timestamp >= now() - INTERVAL 21 DAY AND ${T}
    GROUP BY d ORDER BY d`);
  await section('reminder_ask_result לפי תוצאה ופלטפורמה (חדשים מישראל)', ['result', 'native', 'people'], `
    SELECT ${P('result')}, ${P('native')}, uniq(person_id) FROM events WHERE event = 'reminder_ask_result' AND ${SINCE} AND ${T} AND ${NEWIL} GROUP BY 1, 2 ORDER BY 3 DESC`);

  // ---- inventory: what the new people do at all ----
  await section('כל האירועים של החדשים מישראל (כמה אנשים עשו כל אחד)', ['event', 'people'], `
    SELECT event, uniq(person_id) FROM events WHERE ${SINCE} AND ${T} AND ${NEWIL} AND event NOT LIKE '$%' GROUP BY event ORDER BY uniq(person_id) DESC LIMIT 70`);
})().catch((e) => { console.error(e); process.exit(1); });
