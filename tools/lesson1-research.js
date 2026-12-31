/* Lesson 1 research (31.12.2026). Jonathan: "people don't come back because lesson 1 is boring... analyse the user's
   behaviour", and the slide he sent: "study user behavior, identify your power users, do more of what works".
   Two questions:
     1. Who are the people who learned on several different days, what did they do on day 0, and how do they differ
        from the people who learned once and from the people who never finished a lesson.
     2. Inside lesson 1 (0.2) and across the lessons: which questions and cards hold people and which do not.
   iPhone app, first open from Israel, since the App Store launch (19.11). Counts only: no ids, no free text (the Actions
   log of this repository is public). Team devices are left out (tools/team.js). Correlation is not cause. */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');
const R = require('./retention-def');

async function api(pathname, body) {
  for (let i = 0; ; i++) {
    const r = await fetch(PH_API + pathname, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    if (r.ok) return r.json();
    const t = (await r.text()).replace(/\s+/g, ' ').slice(0, 300);
    if ((r.status === 503 || r.status === 429) && i < 3) { await new Promise((ok) => setTimeout(ok, 20000)); continue; }
    throw new Error(`PostHog ${pathname} answered ${r.status}: ${t}`);
  }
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
  } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 500)}`); }
}

const P = (k) => `toString(properties.${k})`;
const E = (k) => `toString(e.properties.${k})`;
const RATING = "JSONExtractString(properties, 'rating')"; // PostHog types `rating` as a number, so the words read empty
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const EDAY = "toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem'))";
const TODAY = "toDate(toTimeZone(now(), 'Asia/Jerusalem'))";
const CTRY = "toString(properties.$geoip_country_code)";
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const FROM = "toDateTime('2026-11-19 00:00:00')";
const NEWFLOW = "timestamp >= toDateTime('2026-12-27 00:00:00') AND toString(properties.f2) = 'true'"; // the short format for new people
const pctOf = (a, b) => `if(${b} = 0, NULL, round(100 * ${a} / ${b}, 1))`;

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  const team = await loadTeam(hogql);
  const T = team.not(), TE = team.not('e.');
  console.log(`Lesson 1 research. Now (Israel): ${now[0] && now[0][0]}. ${team.line()}`);
  console.log('People = iPhone app, first open from Israel, first open since 19.11. A learning day = a calendar day (Israel) with a finished lesson.');

  // new iPhone people from Israel
  const PER = `
    SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia
    FROM events WHERE ${R.OPEN} AND timestamp >= toDateTime('2026-10-01 00:00:00') AND ${T} GROUP BY person_id
    HAVING c = 'IL' AND ia AND d0 >= toDate('2026-11-19')`;
  // one row per person: what they did on day 0 and on which days they learned
  const FEAT = `
    SELECT p.person_id AS pid, any(p.d0) AS d0,
      arraySort(groupUniqArrayIf(${EDAY}, e.event = 'lesson_completed')) AS ldays,
      arraySort(groupUniqArrayIf(${EDAY}, e.event IN ('app_opened', 'day_started'))) AS odays,
      groupUniqArrayIf(${E('lesson_id')}, e.event = 'lesson_completed' AND ${EDAY} = p.d0) AS l0ids,
      countIf(e.event = 'lesson_started' AND ${EDAY} = p.d0) > 0 AS st0,
      countIf(e.event = 'calculator_used' AND ${EDAY} = p.d0) > 0 AS calc0,
      countIf(e.event = 'calculator_opened' AND ${EDAY} = p.d0) > 0 AS calco0,
      countIf(e.event = 'time_pick_chosen' AND ${EDAY} = p.d0) > 0 AS hour0,
      countIf(e.event IN ('push_subscribed', 'native_reminder_on') AND ${EDAY} = p.d0) > 0 AS rem0,
      countIf(e.event = 'practical_action_answered' AND ${EDAY} = p.d0) > 0 AS pa0,
      countIf(e.event = 'card_more_opened' AND ${EDAY} = p.d0) > 0 AS more0,
      countIf(e.event = 'term_opened' AND ${EDAY} = p.d0) > 0 AS term0,
      countIf(e.event = 'source_opened' AND ${EDAY} = p.d0) > 0 AS src0,
      maxIf(toFloatOrNull(${E('accuracy')}), e.event = 'lesson_completed' AND ${E('lesson_id')} = '0.2' AND ${EDAY} = p.d0) AS acc1,
      maxIf(toFloatOrNull(${E('duration_sec')}), e.event = 'lesson_completed' AND ${E('lesson_id')} = '0.2' AND ${EDAY} = p.d0) AS dur1,
      countIf(e.event = 'question_answered' AND ${EDAY} = p.d0) AS ans0,
      quantileIf(0.5)(toFloatOrNull(${E('time_sec')}), e.event = 'question_answered' AND ${EDAY} = p.d0) AS sec0
    FROM events e INNER JOIN (${PER}) p ON e.person_id = p.person_id
    WHERE e.timestamp >= ${FROM} AND ${TE}
    GROUP BY pid`;
  const GROUP = `multiIf(length(ldays) >= 3, '1. learned on 3+ days', length(ldays) = 2, '2. learned on 2 days',
    length(ldays) = 1, '3. learned on 1 day only', st0, '4. started a lesson, never finished one', '5. never started a lesson')`;
  const COHORT = `if(d0 >= toDate('2026-12-28'), 'B. joined 28.12 and later (TikTok wave)', 'A. joined 19.11-27.12')`;
  const MATURE = `d0 <= addDays(${TODAY}, -3)`; // at least 3 full days after day 0

  await section('1. כמה אנשים למדו בכמה ימים שונים (רק מי שעברו 3 ימים מיום ההצטרפות)',
    ['cohort', 'group', 'people', '% of cohort'], `
    SELECT co, g, n, round(100 * n / sum(n) OVER (PARTITION BY co), 1) FROM (
      SELECT ${COHORT} AS co, ${GROUP} AS g, count() AS n FROM (${FEAT}) WHERE ${MATURE} GROUP BY co, g) ORDER BY co, g`);

  await section('1b. ימי למידה: התפלגות מדויקת (כל מי שעברו 3 ימים)', ['learning days', 'people A (19.11-27.12)', 'people B (28.12+)'], `
    SELECT length(ldays) AS k, countIf(d0 < toDate('2026-12-28')), countIf(d0 >= toDate('2026-12-28')) FROM (${FEAT}) WHERE ${MATURE} GROUP BY k ORDER BY k`);

  await section('2. מה עשו ביום הראשון, לפי קבוצה (רק מי שעברו 3 ימים)',
    ['group', 'people', 'median lessons finished day 0', '% 2+ lessons day 0', '% 3+ lessons day 0', '% used grant calculator day 0', '% opened calculator day 0',
      '% picked a reminder hour', '% reminders on', '% answered the personal step', '% opened "more explanation"', '% tapped a term', '% opened a source',
      'median lesson-1 accuracy', 'median lesson-1 seconds', 'median answers day 0', 'median sec per answer day 0'], `
    SELECT ${GROUP} AS g, count() AS n, quantile(0.5)(length(l0ids)), ${pctOf('countIf(length(l0ids) >= 2)', 'n')}, ${pctOf('countIf(length(l0ids) >= 3)', 'n')},
      ${pctOf('countIf(calc0)', 'n')}, ${pctOf('countIf(calco0)', 'n')}, ${pctOf('countIf(hour0)', 'n')}, ${pctOf('countIf(rem0)', 'n')}, ${pctOf('countIf(pa0)', 'n')},
      ${pctOf('countIf(more0)', 'n')}, ${pctOf('countIf(term0)', 'n')}, ${pctOf('countIf(src0)', 'n')},
      quantileIf(0.5)(acc1, acc1 IS NOT NULL), quantileIf(0.5)(dur1, dur1 IS NOT NULL), quantile(0.5)(ans0), quantileIf(0.5)(sec0, sec0 IS NOT NULL)
    FROM (${FEAT}) WHERE ${MATURE} GROUP BY g ORDER BY g`);

  await section('2b. אותו דבר, רק הגל (הצטרפו 28.12 ואילך, עברו 3 ימים)',
    ['group', 'people', '% 2+ lessons day 0', '% used grant calculator day 0', '% picked a reminder hour', '% answered the personal step', '% opened "more explanation"',
      'median lesson-1 accuracy', 'median lesson-1 seconds'], `
    SELECT ${GROUP} AS g, count() AS n, ${pctOf('countIf(length(l0ids) >= 2)', 'n')}, ${pctOf('countIf(calc0)', 'n')}, ${pctOf('countIf(hour0)', 'n')},
      ${pctOf('countIf(pa0)', 'n')}, ${pctOf('countIf(more0)', 'n')}, quantileIf(0.5)(acc1, acc1 IS NOT NULL), quantileIf(0.5)(dur1, dur1 IS NOT NULL)
    FROM (${FEAT}) WHERE ${MATURE} AND d0 >= toDate('2026-12-28') GROUP BY g ORDER BY g`);

  await section('3. כמה שיעורים סיימו ביום הראשון, ומי מהם למד שוב ביום אחר (עברו 3 ימים)',
    ['lessons finished on day 0', 'people', 'learned on another day too', '%', 'opened the app the next day', '%'], `
    SELECT least(length(l0ids), 4) AS k, count() AS n, countIf(length(ldays) >= 2 OR (length(l0ids) = 0 AND length(ldays) >= 1)) AS again, ${pctOf('again', 'n')},
      countIf(has(odays, addDays(d0, 1))) AS d1, ${pctOf('d1', 'n')}
    FROM (${FEAT}) WHERE ${MATURE} GROUP BY k ORDER BY k`);

  await section('4. איזה שיעור סיימו ביום הראשון, ומי מהם למד שוב ביום אחר (עברו 3 ימים; אדם נספר בכל שיעור שסיים)',
    ['lesson finished on day 0', 'people', 'learned on another day too', '%'], `
    SELECT l, count() AS n, countIf(length(ldays) >= 2) AS again, ${pctOf('again', 'n')}
    FROM (${FEAT}) ARRAY JOIN l0ids AS l WHERE ${MATURE} GROUP BY l HAVING n >= 5 ORDER BY n DESC LIMIT 25`);

  await section('5. מי שלמדו ב-2+ ימים: אילו שיעורים סיימו ביום הלמידה השני שלהם',
    ['lesson', 'people'], `
    SELECT ${E('lesson_id')} AS l, uniq(e.person_id) AS n
    FROM events e INNER JOIN (${FEAT}) f ON e.person_id = f.pid
    WHERE e.event = 'lesson_completed' AND e.timestamp >= ${FROM} AND length(f.ldays) >= 2 AND ${EDAY} = f.ldays[2]
    GROUP BY l ORDER BY n DESC LIMIT 20`);

  await section('5b. מי שלמדו ב-2+ ימים: מה עוד עשו ביום הלמידה השני', ['people', 'tapped a reminder that day', 'used a calculator / tool', 'practice', 'median lessons that day', 'median days between day 0 and that day'], `
    SELECT count(), countIf(pc), countIf(tl), countIf(pr), quantile(0.5)(ls), quantile(0.5)(gap) FROM (
      SELECT f.pid AS pid, countIf(e.event = 'push_clicked') > 0 AS pc, countIf(e.event IN ('calculator_used', 'tool_completed', 'tool_used')) > 0 AS tl,
        countIf(e.event = 'practice_completed') > 0 AS pr, uniqIf(${E('lesson_id')}, e.event = 'lesson_completed') AS ls, any(dateDiff('day', f.d0, f.ldays[2])) AS gap
      FROM events e INNER JOIN (${FEAT}) f ON e.person_id = f.pid
      WHERE e.timestamp >= ${FROM} AND length(f.ldays) >= 2 AND ${EDAY} = f.ldays[2] GROUP BY pid)`);

  await section('5c. מי שלמדו ב-3+ ימים: כל השיעורים שסיימו (כמה אנשים בכל שיעור)', ['lesson', 'people'], `
    SELECT ${E('lesson_id')} AS l, uniq(e.person_id) AS n
    FROM events e INNER JOIN (${FEAT}) f ON e.person_id = f.pid
    WHERE e.event = 'lesson_completed' AND e.timestamp >= ${FROM} AND length(f.ldays) >= 3
    GROUP BY l ORDER BY n DESC LIMIT 45`);

  // ---- inside lesson 1 ----
  await section('6. שיעור 1 (0.2), פורמט קצר מאז 27.12: כל שאלה בניסיון ראשון',
    ['question', 'answered', 'correct %', 'median sec', 'under 2 sec %', 'picked 0', 'picked 1', 'picked 2'], `
    SELECT ${P('question_id')} AS q, count() AS n, round(100 * countIf(${P('correct')} = 'true') / n), quantile(0.5)(toFloatOrNull(${P('time_sec')})),
      round(100 * countIf(toFloatOrNull(${P('time_sec')}) < 2) / n),
      countIf(${P('option_index')} = '0'), countIf(${P('option_index')} = '1'), countIf(${P('option_index')} = '2')
    FROM events WHERE event = 'question_answered' AND ${P('mode')} = 'lesson' AND ${P('is_first_try')} = 'true' AND ${P('retry')} != 'true'
      AND ${P('lesson_id')} = '0.2' AND ${NEWFLOW} AND ${T} AND ${IOS_APP}
    GROUP BY q ORDER BY min(toInt(${P('step_index')}))`);

  await section('7. שיעור 1 (0.2): כמה אנשים הגיעו לכל כרטיס / שאלה', ['card / question', 'kind', 'people reached', 'median step number'], `
    SELECT coalesce(nullIf(${P('question_id')}, ''), nullIf(${P('screen_id')}, '')) AS id, any(${P('step_kind')}), uniq(person_id) AS n, quantile(0.5)(toFloatOrNull(${P('step_index')})) AS s
    FROM events WHERE event = 'step_viewed' AND ${P('mode')} = 'lesson' AND ${P('lesson_id')} = '0.2' AND ${NEWFLOW} AND ${T} AND ${IOS_APP} GROUP BY id ORDER BY s, n DESC`);

  await section('8. שיעור 1 (0.2): כמה שניות נשארו על כל כרטיס / שאלה לפני שהמשיכו', ['card / question (the step before)', 'times', 'median sec', '% under 2 sec', '% under 4 sec', '% over 10 sec'], `
    SELECT prev, count() AS n, quantile(0.5)(ps), round(100 * countIf(ps < 2) / n), round(100 * countIf(ps < 4) / n), round(100 * countIf(ps > 10) / n) FROM (
      SELECT person_id, timestamp, toFloatOrNull(${P('prev_sec')}) AS ps,
        lagInFrame(coalesce(nullIf(${P('question_id')}, ''), nullIf(${P('screen_id')}, ''))) OVER (PARTITION BY person_id ORDER BY timestamp ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) AS prev
      FROM events WHERE event = 'step_viewed' AND ${P('mode')} = 'lesson' AND ${P('lesson_id')} = '0.2' AND ${NEWFLOW} AND ${T} AND ${IOS_APP})
    WHERE prev != '' AND ps IS NOT NULL GROUP BY prev ORDER BY n DESC`);

  await section('9. "עוד הסבר": מי פתח (כל השיעורים, פורמט קצר מאז 27.12)', ['lesson', 'people who saw a card', 'people who opened more', '%'], `
    SELECT ${P('lesson_id')} AS l, uniqIf(person_id, event = 'step_viewed' AND ${P('step_kind')} = 'screen') AS saw, uniqIf(person_id, event = 'card_more_opened') AS more, ${pctOf('more', 'saw')}
    FROM events WHERE event IN ('step_viewed', 'card_more_opened') AND ${NEWFLOW} AND ${T} AND ${P('lesson_id')} NOT IN ('', 'null') GROUP BY l HAVING saw >= 15 ORDER BY saw DESC LIMIT 20`);

  await section('9b. הקשה על מקור / מונח (כל השיעורים מאז 27.12)', ['event', 'people', 'times'], `
    SELECT event, uniq(person_id), count() FROM events WHERE event IN ('source_opened', 'term_opened', 'card_more_opened', 'grow_tapped') AND timestamp >= toDateTime('2026-12-27 00:00:00') AND ${T} GROUP BY event ORDER BY 2 DESC`);

  await section('10. שיעור 1 (0.2): יציאה באמצע, באיזה כרטיס / שאלה', ['card / question', 'people'], `
    SELECT id, uniq(pid) FROM (
      SELECT person_id AS pid, argMax(coalesce(nullIf(${P('question_id')}, ''), nullIf(${P('screen_id')}, '')), timestamp) AS id, countIf(event = 'lesson_completed') AS f
      FROM events WHERE event IN ('step_viewed', 'lesson_completed') AND ${P('lesson_id')} = '0.2' AND ${NEWFLOW} AND ${T} AND ${IOS_APP} GROUP BY pid HAVING f = 0)
    GROUP BY id ORDER BY 2 DESC`);

  // ---- which lessons work ----
  await section('11. כל השיעורים, פורמט קצר מאז 27.12: התחילו, סיימו, דירוג, המשיכו לעוד שיעור',
    ['lesson', 'started', 'finished', 'finished %', 'median sec', 'median accuracy', 'rated great', 'rated ok', 'rated not clear'], `
    SELECT ${P('lesson_id')} AS l, uniqIf(person_id, event = 'lesson_started') AS s, uniqIf(person_id, event = 'lesson_completed') AS f, ${pctOf('f', 's')},
      quantileIf(0.5)(toFloatOrNull(${P('duration_sec')}), event = 'lesson_completed'), quantileIf(0.5)(toFloatOrNull(${P('accuracy')}), event = 'lesson_completed'),
      uniqIf(person_id, event = 'lesson_rated' AND ${RATING} = 'great'), uniqIf(person_id, event = 'lesson_rated' AND ${RATING} = 'ok'), uniqIf(person_id, event = 'lesson_rated' AND ${RATING} = 'hard')
    FROM events WHERE event IN ('lesson_started', 'lesson_completed', 'lesson_rated') AND ${P('lesson_id')} NOT IN ('', 'null') AND timestamp >= toDateTime('2026-12-27 00:00:00') AND ${T}
    GROUP BY l HAVING s >= 10 ORDER BY s DESC LIMIT 45`);

  await section('12. אחרי שסיימו שיעור: התחילו עוד שיעור תוך 10 דקות? (מאז 27.12)', ['finished lesson', 'finishers', 'started another within 10 min', '%'], `
    SELECT l, count() AS n, countIf(nx > 0) AS k, ${pctOf('k', 'n')} FROM (
      SELECT a.l AS l, a.pid AS pid, countIf(e.event = 'lesson_started' AND e.timestamp > a.t AND e.timestamp < a.t + INTERVAL 10 MINUTE) AS nx
      FROM (SELECT ${P('lesson_id')} AS l, person_id AS pid, min(timestamp) AS t FROM events WHERE event = 'lesson_completed' AND timestamp >= toDateTime('2026-12-27 00:00:00') AND ${T} GROUP BY l, pid) a
      LEFT JOIN events e ON e.person_id = a.pid AND e.event = 'lesson_started' AND e.timestamp >= toDateTime('2026-12-27 00:00:00')
      GROUP BY l, pid) GROUP BY l HAVING n >= 10 ORDER BY n DESC LIMIT 30`);

  await section('13. שאלות שהכי הרבה טועים בהן בניסיון ראשון (כל השיעורים מאז 27.12, 30+ תשובות)', ['question', 'type', 'answered', 'wrong %', 'median sec'], `
    SELECT ${P('question_id')} AS q, any(${P('question_type')}), count() AS n, round(100 * countIf(${P('correct')} = 'false') / n) AS w, quantile(0.5)(toFloatOrNull(${P('time_sec')}))
    FROM events WHERE event = 'question_answered' AND ${P('mode')} = 'lesson' AND ${P('is_first_try')} = 'true' AND ${P('retry')} != 'true' AND timestamp >= toDateTime('2026-12-27 00:00:00') AND ${T}
    GROUP BY q HAVING n >= 30 ORDER BY w DESC LIMIT 20`);

  await section('13b. שאלות שכמעט כולם צודקים בהן בניסיון ראשון (קל מדי?)', ['question', 'type', 'answered', 'correct %', 'median sec'], `
    SELECT ${P('question_id')} AS q, any(${P('question_type')}), count() AS n, round(100 * countIf(${P('correct')} = 'true') / n) AS w, quantile(0.5)(toFloatOrNull(${P('time_sec')}))
    FROM events WHERE event = 'question_answered' AND ${P('mode')} = 'lesson' AND ${P('is_first_try')} = 'true' AND ${P('retry')} != 'true' AND timestamp >= toDateTime('2026-12-27 00:00:00') AND ${T}
    GROUP BY q HAVING n >= 30 ORDER BY w DESC LIMIT 20`);

  await section('13c. סוג שאלה: כמה צודקים וכמה זמן (כל השיעורים מאז 27.12)', ['type', 'answered', 'correct %', 'median sec', '% under 2 sec'], `
    SELECT ${P('question_type')} AS ty, count() AS n, round(100 * countIf(${P('correct')} = 'true') / n), quantile(0.5)(toFloatOrNull(${P('time_sec')})), round(100 * countIf(toFloatOrNull(${P('time_sec')}) < 2) / n)
    FROM events WHERE event = 'question_answered' AND ${P('mode')} = 'lesson' AND ${P('is_first_try')} = 'true' AND ${P('retry')} != 'true' AND timestamp >= toDateTime('2026-12-27 00:00:00') AND ${T}
    GROUP BY ty ORDER BY n DESC`);

  await section('14. שיעור 1: מי שצדק / טעה בשאלה הראשונה, כמה סיימו את השיעור וכמה למדו ביום אחר', ['first answer', 'people', 'finished lesson 1', '%', 'learned on another day', '%'], `
    SELECT a.ok, count() AS n, countIf(has(f.l0ids, '0.2')) AS fin, ${pctOf('fin', 'n')}, countIf(length(f.ldays) >= 2) AS again, ${pctOf('again', 'n')} FROM (
      SELECT person_id AS pid, argMin(${P('correct')}, timestamp) AS ok FROM events
      WHERE event = 'question_answered' AND ${P('lesson_id')} = '0.2' AND ${P('mode')} = 'lesson' AND ${NEWFLOW} AND ${T} GROUP BY pid) a
    INNER JOIN (${FEAT}) f ON a.pid = f.pid WHERE f.d0 <= addDays(${TODAY}, -3) GROUP BY a.ok ORDER BY a.ok`);
  // ---- do people read? ----
  await section('15. כמה שניות על כרטיס הסבר, לפי שיעור (פורמט קצר מאז 27.12)', ['lesson', 'card views', 'median sec on a card', '% under 2 sec', '% under 4 sec', '% over 8 sec'], `
    SELECT l, count() AS n, quantile(0.5)(ps), round(100 * countIf(ps < 2) / n), round(100 * countIf(ps < 4) / n), round(100 * countIf(ps > 8) / n) FROM (
      SELECT ${P('lesson_id')} AS l, toFloatOrNull(${P('prev_sec')}) AS ps,
        lagInFrame(${P('step_kind')}) OVER (PARTITION BY person_id, ${P('lesson_id')} ORDER BY timestamp ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) AS pk
      FROM events WHERE event = 'step_viewed' AND ${P('mode')} = 'lesson' AND ${NEWFLOW} AND ${T})
    WHERE pk = 'screen' AND ps IS NOT NULL GROUP BY l HAVING n >= 40 ORDER BY n DESC LIMIT 15`);

  await section('16. כמה שניות נשארים על המשוב אחרי תשובה, לפי שיעור ולפי צדק / טעה (מהתשובה עד המסך הבא)', ['lesson', 'correct', 'answers', 'median sec after answering', '% under 2 sec', '% over 6 sec'], `
    SELECT l, ok, count() AS n, quantile(0.5)(gap), round(100 * countIf(gap < 2) / n), round(100 * countIf(gap > 6) / n) FROM (
      SELECT ${P('lesson_id')} AS l, event, ${P('correct')} AS ok,
        dateDiff('millisecond', timestamp, leadInFrame(timestamp) OVER (PARTITION BY person_id, ${P('lesson_id')} ORDER BY timestamp ROWS BETWEEN CURRENT ROW AND 1 FOLLOWING)) / 1000 AS gap,
        leadInFrame(event) OVER (PARTITION BY person_id, ${P('lesson_id')} ORDER BY timestamp ROWS BETWEEN CURRENT ROW AND 1 FOLLOWING) AS nx
      FROM events WHERE event IN ('step_viewed', 'question_answered', 'lesson_completed') AND ${P('mode')} = 'lesson' AND ${NEWFLOW} AND ${T})
    WHERE event = 'question_answered' AND nx IN ('step_viewed', 'lesson_completed') AND gap < 120 AND l IN ('0.2', '2.1', '0.5', '0.4', '2.2', '0.3', '0.1')
    GROUP BY l, ok ORDER BY l, ok`);

  await section('17. שיעור 1: כל שאלה, כמה שניות אחרי התשובה, לפי צדק / טעה', ['question', 'correct', 'answers', 'median sec after answering'], `
    SELECT q, ok, count() AS n, quantile(0.5)(gap) FROM (
      SELECT ${P('question_id')} AS q, event, ${P('correct')} AS ok,
        dateDiff('millisecond', timestamp, leadInFrame(timestamp) OVER (PARTITION BY person_id ORDER BY timestamp ROWS BETWEEN CURRENT ROW AND 1 FOLLOWING)) / 1000 AS gap,
        leadInFrame(event) OVER (PARTITION BY person_id ORDER BY timestamp ROWS BETWEEN CURRENT ROW AND 1 FOLLOWING) AS nx
      FROM events WHERE event IN ('step_viewed', 'question_answered', 'lesson_completed') AND ${P('mode')} = 'lesson' AND ${P('lesson_id')} = '0.2' AND ${NEWFLOW} AND ${T})
    WHERE event = 'question_answered' AND nx IN ('step_viewed', 'lesson_completed') AND gap < 120 GROUP BY q, ok ORDER BY q, ok`);

  await section('18. שיעור 2 (2.1) ושיעור חיסכון לכל ילד (0.4): כל שאלה בניסיון ראשון', ['question', 'type', 'answered', 'correct %', 'median sec'], `
    SELECT ${P('question_id')} AS q, any(${P('question_type')}), count() AS n, round(100 * countIf(${P('correct')} = 'true') / n), quantile(0.5)(toFloatOrNull(${P('time_sec')}))
    FROM events WHERE event = 'question_answered' AND ${P('mode')} = 'lesson' AND ${P('is_first_try')} = 'true' AND ${P('retry')} != 'true'
      AND ${P('lesson_id')} IN ('2.1', '0.4', '2.2', '0.5') AND ${NEWFLOW} AND ${T}
    GROUP BY q ORDER BY any(${P('lesson_id')}), min(toInt(${P('step_index')}))`);

  await section('19. שיעור 2 (2.1): כמה אנשים הגיעו לכל כרטיס / שאלה', ['card / question', 'people reached', 'median step number'], `
    SELECT coalesce(nullIf(${P('question_id')}, ''), nullIf(${P('screen_id')}, '')) AS id, uniq(person_id) AS n, quantile(0.5)(toFloatOrNull(${P('step_index')})) AS s
    FROM events WHERE event = 'step_viewed' AND ${P('mode')} = 'lesson' AND ${P('lesson_id')} = '2.1' AND ${NEWFLOW} AND ${T} GROUP BY id ORDER BY s, n DESC`);

  await section('20. מי שסיים את שיעור 1 ביום הראשון (הגל, 28.12+): מה עשה מיד אחרי', ['people', 'answered the personal step', 'picked an hour', 'saw "see you tomorrow"', 'tapped "more" there', 'started lesson 2 that day', 'finished lesson 2 that day', 'opened the calculator after the lesson'], `
    SELECT count(), countIf(pa0), countIf(hour0), countIf(see), countIf(more), countIf(s2), countIf(f2), countIf(calco0) FROM (
      SELECT f.pid AS pid, any(f.pa0) AS pa0, any(f.hour0) AS hour0, any(f.calco0) AS calco0,
        countIf(e.event = 'see_you_shown') > 0 AS see, countIf(e.event = 'see_you_tapped' AND ${E('button')} = 'more') > 0 AS more,
        countIf(e.event = 'lesson_started' AND ${E('lesson_id')} = '2.1') > 0 AS s2, countIf(e.event = 'lesson_completed' AND ${E('lesson_id')} = '2.1') > 0 AS f2
      FROM events e INNER JOIN (${FEAT}) f ON e.person_id = f.pid
      WHERE e.timestamp >= toDateTime('2026-12-28 00:00:00') AND f.d0 >= toDate('2026-12-28') AND has(f.l0ids, '0.2') AND ${EDAY} = f.d0 GROUP BY pid)`);
})().catch((e) => { console.error(e); process.exit(1); });
