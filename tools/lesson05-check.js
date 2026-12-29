/* Lesson 0.5 check (29.12.2026): a 1/5 rating came in on lesson 0.5. What that person did, and how 0.5 does for everyone
   next to the lessons around it. The person is found by the rating itself, so no id is written here. No ids, no city and
   never free text in the output (the Actions log of this repository is public). */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');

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
async function section(title, head, query) {
  try {
    const rows = await hogql(query);
    console.log(`\n=== ${title} ===`);
    console.log('  ' + head.join(' | '));
    for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === undefined || x === '' ? '-' : String(x))).join(' | '));
  } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 400)}`); }
}
const P = (k) => `toString(properties.${k})`;
const RATING = "JSONExtractString(properties, 'rating')"; // PostHog types `rating` as a number, so the words read empty
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const HM = `formatDateTime(${IL}, '%H:%i:%S')`;
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const NEWFLOW = "timestamp >= toDateTime('2026-12-27 00:00:00') AND toString(properties.f2) = 'true'"; // the short format for new people
const LIST = "('0.2','2.1','0.5','0.3','0.1','0.4','2.2','3.1','3.2')";

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(`Lesson 0.5 check. ${team.line()}`);

  // ---- the person who sent the 1/5 ----
  const who = await hogql(`SELECT DISTINCT toString(person_id) FROM events WHERE event = 'feedback_sent' AND ${P('lesson_id')} = '0.5'
    AND toString(properties.rating) = '1' AND timestamp >= toDateTime('2026-12-29 00:00:00') AND ${T}`);
  console.log(`people who sent 1/5 on 0.5 today: ${who.length}`);
  if (who.length === 1) {
    const W = `toString(person_id) = '${who[0][0]}' AND ${SINCE}`;
    await section('האדם: קבוצות ניסוי וגרסה', ['app_version', 'f2 (short format)', 'flow arm', 'back arm', 'events'], `
      SELECT ${P('app_version')}, ${P('f2')}, ${P('flow')}, ${P('back')}, count() FROM events WHERE ${W} GROUP BY 1, 2, 3, 4 ORDER BY 5 DESC LIMIT 5`);
    await section('האדם: כל שיעור', ['lesson', 'started', 'finished', 'duration sec', 'accuracy', 'first-try answers', 'first-try wrong', 'median sec per answer', 'rating chip'], `
      SELECT ${P('lesson_id')} AS l, countIf(event = 'lesson_started'), countIf(event = 'lesson_completed'),
        maxIf(toFloatOrNull(${P('duration_sec')}), event = 'lesson_completed'), maxIf(toFloatOrNull(${P('accuracy')}), event = 'lesson_completed'),
        countIf(event = 'question_answered' AND ${P('retry')} != 'true'), countIf(event = 'question_answered' AND ${P('retry')} != 'true' AND ${P('correct')} = 'false'),
        quantileIf(0.5)(toFloatOrNull(${P('time_sec')}), event = 'question_answered'), anyLastIf(${RATING}, event = 'lesson_rated')
      FROM events WHERE ${W} AND ${P('lesson_id')} NOT IN ('', 'null') GROUP BY l ORDER BY min(timestamp)`);
    await section('האדם: שיעור 0.5 צעד אחר צעד', ['time', 'event', 'step', 'kind', 'card / question', 'sec on step before', 'correct', 'answer sec', 'option picked (index)', 'option position', 'soft miss'], `
      SELECT ${HM}, event, ${P('step_index')}, ${P('step_kind')}, coalesce(nullIf(${P('question_id')}, ''), nullIf(${P('screen_id')}, '')), ${P('prev_sec')},
        ${P('correct')}, ${P('time_sec')}, ${P('option_index')}, ${P('option_pos')}, ${P('soft')}
      FROM events WHERE ${W} AND ${P('lesson_id')} = '0.5' ORDER BY timestamp LIMIT 80`);
    await section('האדם: אירועים בזמן שיעור 0.5 בלי מזהה שיעור (12:51 עד 12:56)', ['time', 'event', 'detail'], `
      SELECT ${HM}, event, concat(${P('name')}, ' ', ${P('term')}, ' ', ${P('from')}, ' ', ${P('message')})
      FROM events WHERE ${W} AND ${P('lesson_id')} IN ('', 'null') AND toString(${IL}) BETWEEN '2026-12-29 12:51:00' AND '2026-12-29 12:56:00'
        AND event NOT LIKE '$%' ORDER BY timestamp LIMIT 40`);
    await section('האדם: אחרי השיעור הראשון של היום (אירועים אחרונים)', ['time', 'event', 'lesson'], `
      SELECT toString(${IL}), event, ${P('lesson_id')} FROM events WHERE ${W} AND event NOT LIKE '$%' ORDER BY timestamp DESC LIMIT 15`);
    await section('האדם: שגיאות', ['event', 'count'], `SELECT event, count() FROM events WHERE ${W} AND event IN ('app_error', '$exception') GROUP BY event`);
  }

  // ---- everyone ----
  await section('כל השיעורים, בפורמט הקצר מאז 27.12 (פעם ראשונה)', ['lesson', 'started', 'finished', 'finished %', 'median duration sec', 'median accuracy', 'quit in the middle'], `
    SELECT ${P('lesson_id')} AS l,
      uniqIf(person_id, event = 'lesson_started') AS s, uniqIf(person_id, event = 'lesson_completed' AND ${P('first_time')} = 'true') AS f, round(100 * f / s),
      quantileIf(0.5)(toFloatOrNull(${P('duration_sec')}), event = 'lesson_completed' AND ${P('first_time')} = 'true'),
      quantileIf(0.5)(toFloatOrNull(${P('accuracy')}), event = 'lesson_completed' AND ${P('first_time')} = 'true'),
      uniqIf(person_id, event = 'lesson_exited' AND ${P('first_time')} = 'true')
    FROM events WHERE event IN ('lesson_started', 'lesson_completed', 'lesson_exited') AND ${P('lesson_id')} IN ${LIST} AND ${NEWFLOW} AND ${T}
    GROUP BY l ORDER BY s DESC`);
  await section('טעויות בניסיון ראשון לפי שיעור (פורמט קצר)', ['lesson', 'answers', 'wrong %', 'median sec per answer'], `
    SELECT ${P('lesson_id')} AS l, count(), round(100 * countIf(${P('correct')} = 'false') / count()), quantile(0.5)(toFloatOrNull(${P('time_sec')}))
    FROM events WHERE event = 'question_answered' AND ${P('mode')} = 'lesson' AND ${P('is_first_try')} = 'true' AND ${P('lesson_id')} IN ${LIST} AND ${NEWFLOW} AND ${T}
    GROUP BY l ORDER BY l`);
  await section('שאלות 0.5 (ניסיון ראשון, פורמט קצר)', ['question', 'answered', 'correct %', 'median sec', 'picked 0', 'picked 1', 'picked 2'], `
    SELECT ${P('question_id')} AS q, count(), round(100 * countIf(${P('correct')} = 'true') / count()), quantile(0.5)(toFloatOrNull(${P('time_sec')})),
      countIf(${P('option_index')} = '0'), countIf(${P('option_index')} = '1'), countIf(${P('option_index')} = '2')
    FROM events WHERE event = 'question_answered' AND ${P('mode')} = 'lesson' AND ${P('is_first_try')} = 'true' AND ${P('lesson_id')} = '0.5' AND ${NEWFLOW} AND ${T}
    GROUP BY q ORDER BY min(toInt(${P('step_index')}))`);
  // by card / question id, not by step number: a soft miss adds a card and a second try, so the numbers move
  await section('מי שהתחיל את 0.5 פעם ראשונה (פורמט קצר): כמה הגיעו לכל כרטיס / שאלה', ['card / question', 'people reached', 'median step number'], `
    SELECT coalesce(nullIf(${P('question_id')}, ''), nullIf(${P('screen_id')}, '')) AS id, uniq(person_id) AS n, quantile(0.5)(toFloatOrNull(${P('step_index')})) AS s
    FROM events WHERE event = 'step_viewed' AND ${P('mode')} = 'lesson' AND ${P('lesson_id')} = '0.5' AND ${NEWFLOW} AND ${T} GROUP BY id ORDER BY s, n DESC`);
  await section('אחוז מהמתחילים שסיימו, לפי שיעור (אותם אנשים: התחילו מאז 27.12)', ['lesson', 'started', 'finished', 'finished %', 'quit button', 'median sec before quitting'], `
    SELECT l, count() AS n, countIf(f > 0) AS done, round(100 * done / n), countIf(x > 0 AND f = 0), quantileIf(0.5)(xs, x > 0 AND f = 0) FROM (
      SELECT ${P('lesson_id')} AS l, person_id, countIf(event = 'lesson_started') AS s, countIf(event = 'lesson_completed') AS f,
        countIf(event = 'lesson_exited') AS x, maxIf(toFloatOrNull(${P('lesson_sec')}), event = 'lesson_exited') AS xs
      FROM events WHERE event IN ('lesson_started', 'lesson_completed', 'lesson_exited') AND ${P('lesson_id')} IN ${LIST} AND ${NEWFLOW} AND ${T}
      GROUP BY l, person_id HAVING s > 0) GROUP BY l ORDER BY n DESC`);
  await section('מי שסיים את 0.5 מול 0.3 / 2.1: המשיכו לעוד שיעור באותו יום?', ['finished lesson', 'finishers', 'started another lesson within 10 min', '%'], `
    SELECT l, count() AS n, countIf(nx > 0) AS k, round(100 * k / n) FROM (
      SELECT a.l AS l, a.pid AS pid, countIf(e.event = 'lesson_started' AND e.timestamp > a.t AND e.timestamp < a.t + INTERVAL 10 MINUTE) AS nx
      FROM (SELECT ${P('lesson_id')} AS l, person_id AS pid, min(timestamp) AS t FROM events WHERE event = 'lesson_completed' AND ${P('lesson_id')} IN ('2.1', '0.5', '0.3') AND ${NEWFLOW} AND ${T} GROUP BY l, pid) a
      INNER JOIN events e ON e.person_id = a.pid
      WHERE e.event = 'lesson_started' AND e.timestamp >= toDateTime('2026-12-27 00:00:00')
      GROUP BY l, pid) GROUP BY l ORDER BY l`);
  await section('יציאה באמצע 0.5: באיזה שלב', ['step', 'card / question', 'people'], `
    SELECT toInt(${P('step_index')}) AS s, any(coalesce(nullIf(${P('question_id')}, ''), nullIf(${P('screen_id')}, ''))), uniq(person_id)
    FROM events WHERE event = 'lesson_exited' AND ${P('lesson_id')} = '0.5' AND ${P('first_time')} = 'true' AND ${NEWFLOW} AND ${T} GROUP BY s ORDER BY s`);
  await section('דירוג בסוף שיעור (כל הזמן, מאז 1.10)', ['lesson', 'finished', 'great', 'ok', 'not clear', 'not clear per 100 finishers'], `
    SELECT l, f, g, o, h, round(100 * h / f, 1) FROM (
      SELECT ${P('lesson_id')} AS l, uniqIf(person_id, event = 'lesson_completed') AS f, uniqIf(person_id, event = 'lesson_rated' AND ${RATING} = 'great') AS g,
        uniqIf(person_id, event = 'lesson_rated' AND ${RATING} = 'ok') AS o, uniqIf(person_id, event = 'lesson_rated' AND ${RATING} = 'hard') AS h
      FROM events WHERE event IN ('lesson_completed', 'lesson_rated') AND ${P('lesson_id')} IN ${LIST} AND ${SINCE} AND ${T} GROUP BY l) ORDER BY l`);
  await section('משוב כוכבים לפי שיעור (כל הזמן)', ['lesson', 'rating', 'context', 'when'], `
    SELECT ${P('lesson_id')}, toString(properties.rating), ${P('context')}, toString(toDate(${IL})) FROM events
    WHERE event = 'feedback_sent' AND ${P('lesson_id')} NOT IN ('', 'null') AND ${SINCE} AND ${T} ORDER BY timestamp`);
})().catch((e) => { console.error(e); process.exit(1); });
