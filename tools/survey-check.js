/* Survey check (29.12.2026, Jonathan: "תראה לי אחוזים, כמה מילאו, כמה לא מילאו, בסקרים שבתוך האפליקציה").
   Every question the app asks: how many people saw it, answered, closed it, or did neither. Per person, team excluded.
   Counts only: no ids and never free text (the Actions log of this repository is public). */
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
const jobs = [];
function section(title, head, query) { jobs.push({ title, head, query }); }
async function runAll() {
  const out = new Array(jobs.length);
  let next = 0;
  await Promise.all([0, 1, 2].map(async () => { // three at a time
    while (next < jobs.length) {
      const i = next++, j = jobs[i];
      try { out[i] = (await hogql(j.query)).map((r) => '  ' + r.map((x) => (x === null || x === undefined || x === '' ? '-' : String(x))).join(' | ')).join('\n'); }
      catch (e) { out[i] = '  FAILED: ' + String(e.message || e).slice(0, 400); }
    }
  }));
  jobs.forEach((j, i) => console.log(`\n=== ${j.title} ===\n  ${j.head.join(' | ')}\n${out[i]}`));
}
const P = (k) => `toString(properties.${k})`;
const RATING = "JSONExtractString(properties, 'rating')"; // PostHog types `rating` as a number, so the words read empty
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const CUT = "toDateTime('2026-12-27 22:00:00')"; // 28.12 00:00 in Israel: the day of the jump in downloads

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(`Survey check. Now: ${now[0][0]} (Israel). Since 1.10.\n${team.line()}`);
  const ILP = `person_id IN (SELECT person_id FROM events WHERE ${R.OPEN} AND ${SINCE} GROUP BY person_id HAVING argMin(toString(properties.$geoip_country_code), timestamp) = 'IL')`;

  // shown / answered / closed, per person. An answer or a close counts only for someone the question was shown to.
  const FH = ['group', 'saw', 'answered', 'answered %', 'closed, never answered', 'closed %', 'neither', 'neither %', 'times shown', 'times answered', 'first shown', 'last shown'];
  function fill(title, seen, ans, close) {
    const per = (label, extra) => `
      SELECT '${label}' AS g, count() AS n, countIf(a > 0) AS ka, round(100 * ka / n) AS pa, countIf(a = 0 AND c > 0) AS kc, round(100 * kc / n),
        countIf(a = 0 AND c = 0) AS kn, round(100 * kn / n), sum(s), sum(a), toString(min(f)), toString(max(l)) FROM (
        SELECT person_id, countIf(${seen}) AS s, countIf(${ans}) AS a, countIf(${close || '1 = 0'}) AS c, minIf(toDate(${IL}), ${seen}) AS f, maxIf(toDate(${IL}), ${seen}) AS l
        FROM events WHERE ${SINCE} AND ${T} AND ((${seen}) OR (${ans})${close ? ` OR (${close})` : ''})${extra} GROUP BY person_id HAVING s > 0)`;
    section('FILL ' + title, FH, [per('1 all', ''), per('2 Israel', ` AND ${ILP}`), per('3 Israel until 27.12', ` AND ${ILP} AND timestamp < ${CUT}`),
      per('4 Israel from 28.12', ` AND ${ILP} AND timestamp >= ${CUT}`)].join(' UNION ALL ') + ' ORDER BY g');
  }
  const E = (n) => `event = '${n}'`;
  fill('exit question', E('lesson_exit_reason_shown'), E('lesson_exit_reason_answered'), E('lesson_exit_reason_skipped'));
  fill('what got in the way (0.84)', E('feedback_reason_shown'), E('feedback_reason_answered'));
  fill('challenge: want more like this? (saw = finished a challenge)', E('simulation_completed'), E('simulation_rated'));
  fill('grant question', E('grant_ask_shown'), E('grant_answered'));
  fill('invest question, end of 5.2 (saw = finished 5.2)', `event = 'lesson_completed' AND ${P('lesson_id')} = '5.2'`, E('invest_intent'));
  fill('feedback call invitation', E('user_feedback_prompt_shown'), E('user_feedback_prompt_accepted'), E('user_feedback_prompt_dismissed'));
  fill('stars + text form (saw = the form opened, measured since 24.11)', `event = 'sheet_opened' AND ${P('sheet')} IN ('feedback', 'rate', 'fbinv-write')`, E('feedback_sent'));
  fill('contact us', E('contact_opened'), E('contact_sent'));
  fill('contact us, tapped a channel', E('contact_opened'), E('contact_channel'));
  fill('offers: where do you stand today', E('partner_stand_seen'), E('partner_stand_answered'));
  fill('offers: how did opening go', E('partner_followup_shown'), E('partner_followup_answered'));
  fill('lesson 1: small spending a day', E('practical_action_shown'), E('practical_action_answered'), E('practical_action_skipped'));
  fill('lesson 1: goal for tomorrow', E('practical_action_answered'), E('practical_action_completed'), E('practical_action_skipped'));
  fill('when to remind tomorrow', E('time_pick_shown'), E('time_pick_chosen'), E('time_pick_skipped'));
  fill('status (own screen, since 0.76)', E('status_asked'), E('status_set'));
  fill('did you meet the goal', E('practical_goal_shown'), E('practical_goal_checked'));

  // the lesson rating row: no "shown" event. The base = a lesson finished by a person, without the screens that hide the row
  const rated = (label, extra) => `
    SELECT '${label}' AS g, uniq(person_id), count() AS n, countIf(h > 0), countIf(h = 0) AS open, uniqIf(person_id, h = 0) AS po, countIf(r > 0) AS k, uniqIf(person_id, r > 0) AS pr, round(100 * countIf(r > 0 AND h = 0) / open), round(100 * uniqIf(person_id, r > 0 AND h = 0) / po) FROM (
      SELECT person_id, ${P('lesson_id')} AS l, countIf(event = 'lesson_completed') AS c, countIf(event IN ('see_you_shown', 'first_done_lean_shown', 'done_focus_shown')) AS h, countIf(event = 'lesson_rated') AS r
      FROM events WHERE event IN ('lesson_completed', 'lesson_rated', 'see_you_shown', 'first_done_lean_shown', 'done_focus_shown') AND ${SINCE} AND ${T}${extra} GROUP BY person_id, l HAVING c > 0)`;
  section('LESSON RATING base', ['group', 'people finished', 'lessons finished (person x lesson)', 'of them row hidden', 'row on the page', 'people with row', 'lessons rated', 'people who rated', '% of lessons with row', '% of people with row'],
    [rated('1 all', ''), rated('2 Israel', ` AND ${ILP}`), rated('3 Israel until 27.12', ` AND ${ILP} AND timestamp < ${CUT}`), rated('4 Israel from 28.12', ` AND ${ILP} AND timestamp >= ${CUT}`)].join(' UNION ALL ') + ' ORDER BY g');

  // the answers themselves
  const by = (title, event, expr, extra) => section('ANSWERS ' + title, ['value', 'people', 'people until 27.12', 'people from 28.12', 'taps', 'Israel people'], `
    SELECT ${expr} AS v, uniq(person_id), uniqIf(person_id, timestamp < ${CUT}), uniqIf(person_id, timestamp >= ${CUT}), count(), uniqIf(person_id, ${ILP})
    FROM events WHERE event = '${event}' AND ${SINCE} AND ${T}${extra ? ' AND ' + extra : ''} GROUP BY v ORDER BY 2 DESC LIMIT 60`);
  by('exit question', 'lesson_exit_reason_answered', P('reason'));
  by('exit question, how it was closed', 'lesson_exit_reason_skipped', P('how'));
  // 0.83.3: the order is random. pos = the place of the tapped answer (1 = the top button)
  by('exit question since the random order (0.83.3): place of the answer', 'lesson_exit_reason_answered', P('pos'), `${P('pos')} IN ('1', '2', '3', '4', '5', '6')`);
  by('exit question since the random order (0.83.3): reason', 'lesson_exit_reason_answered', P('reason'), `${P('pos')} IN ('1', '2', '3', '4', '5', '6')`);
  by('what got in the way (0.84), by lesson', 'feedback_reason_answered', `concat(${P('lesson_id')}, ' / ', ${P('reason')})`);
  by('the question that was not clear (0.84)', 'feedback_question_picked', P('question_id'));
  by('exit question since the random order (0.83.3): lesson, place, reason', 'lesson_exit_reason_answered', `concat(${P('lesson_id')}, ' / ', ${P('pos')}, ' / ', ${P('reason')})`, `${P('pos')} IN ('1', '2', '3', '4', '5', '6')`);
  by('exit question by lesson', 'lesson_exit_reason_answered', `concat(${P('lesson_id')}, ' / ', ${P('reason')})`);
  by('lesson rating', 'lesson_rated', RATING);
  section('ANSWERS lesson rating by lesson', ['lesson', 'people rated', 'great', 'ok', 'not clear'], `
    SELECT ${P('lesson_id')} AS l, uniq(person_id) AS n, uniqIf(person_id, ${RATING} = 'great'), uniqIf(person_id, ${RATING} = 'ok'), uniqIf(person_id, ${RATING} = 'hard')
    FROM events WHERE event = 'lesson_rated' AND ${SINCE} AND ${T} GROUP BY l ORDER BY n DESC`);
  by('challenge', 'simulation_rated', P('v'));
  by('grant', 'grant_answered', P('answer'));
  by('invest intent', 'invest_intent', P('answer'));
  by('offers stand', 'partner_stand_answered', P('answer'));
  by('offers fear', 'partner_fear_answered', P('answer'));
  by('offers when', 'partner_when_answered', P('answer'));
  by('offers follow-up', 'partner_followup_answered', P('answer'));
  by('offers self check (removed 27.12)', 'partner_selfcheck', P('answer'));
  by('status', 'status_set', P('status'));
  by('lesson 1: zero a day', 'practical_action_answered', P('zero'));
  by('lesson 1: goal', 'practical_action_completed', P('goal'));
  by('did you meet the goal', 'practical_goal_checked', P('ok'));
  by('when to remind', 'time_pick_chosen', P('option'));
  by('stars + text form', 'feedback_sent', `concat('stars ', toString(properties.rating), ' / ', ${P('context')}, ' / ', ${P('lesson_id')}, ' / ', if(${P('text')} IN ('', 'null'), 'no text', 'has text'), ' / ', toString(toDate(${IL})))`);
  by('feedback invitation: channel', 'user_feedback_prompt_accepted', P('channel'));
  by('contact channel', 'contact_channel', P('channel'));
  by('App Store rating asked (Apple does not say if shown or answered)', 'review_asked', P('why'));
  by('App Store row in the profile', 'review_link_opened', P('from'));

  // is "no time" a real answer? seconds until the tap, and whether the person went on
  section('EXIT: seconds from question to answer, by reason', ['reason', 'answers', 'median sec', 'under 2 sec'], `
    SELECT r, count(), round(quantile(0.5)(d), 1), countIf(d < 2) FROM (
      SELECT person_id, anyIf(${P('reason')}, event = 'lesson_exit_reason_answered') AS r,
        dateDiff('millisecond', minIf(timestamp, event = 'lesson_exit_reason_shown'), minIf(timestamp, event = 'lesson_exit_reason_answered')) / 1000 AS d, countIf(event = 'lesson_exit_reason_answered') AS a
      FROM events WHERE event IN ('lesson_exit_reason_shown', 'lesson_exit_reason_answered') AND ${SINCE} AND ${T} GROUP BY person_id HAVING a > 0) GROUP BY r ORDER BY 2 DESC`);
  section('EXIT: what they did after it (first answer)', ['reason (or none)', 'people', 'finished a lesson later', '%', 'opened on a later day', '%'], `
    SELECT r, count() AS n, countIf(fin > 0) AS f, round(100 * f / n), countIf(later > 0) AS o, round(100 * o / n) FROM (
      SELECT q.pid AS pid, q.r AS r, countIf(e.event = 'lesson_completed' AND e.timestamp > q.t) AS fin,
        countIf(e.event IN ('app_opened', 'day_started') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) > toDate(toTimeZone(q.t, 'Asia/Jerusalem'))) AS later
      FROM (SELECT person_id AS pid, minIf(timestamp, event = 'lesson_exit_reason_shown') AS t, if(countIf(event = 'lesson_exit_reason_answered') > 0, argMinIf(${P('reason')}, timestamp, event = 'lesson_exit_reason_answered'), 'not answered') AS r
            FROM events WHERE event IN ('lesson_exit_reason_shown', 'lesson_exit_reason_answered') AND ${SINCE} AND ${T} GROUP BY pid HAVING countIf(event = 'lesson_exit_reason_shown') > 0) q
      INNER JOIN events e ON e.person_id = q.pid WHERE e.timestamp >= toDateTime('2026-12-01 00:00:00') GROUP BY pid, r) GROUP BY r ORDER BY n DESC`);
  section('EXIT: who is asked. People from Israel who started a lesson since 3.12', ['started', 'never finished any', 'never finished: saw the question', 'never finished: answered'], `
    SELECT count(), countIf(f = 0) AS nf, countIf(f = 0 AND s > 0), countIf(f = 0 AND a > 0) FROM (
      SELECT person_id, countIf(event = 'lesson_started') AS st, countIf(event = 'lesson_completed') AS f, countIf(event = 'lesson_exit_reason_shown') AS s, countIf(event = 'lesson_exit_reason_answered') AS a
      FROM events WHERE event IN ('lesson_started', 'lesson_completed', 'lesson_exit_reason_shown', 'lesson_exit_reason_answered') AND timestamp >= toDateTime('2026-12-03 16:00:00') AND ${T} AND ${ILP} GROUP BY person_id HAVING st > 0)`);
  section('People who opened the app', ['group', 'people', 'answered or rated at least one opinion question', '%'], `
    SELECT 'Israel', count() AS n, countIf(a > 0) AS k, round(100 * k / n) FROM (
      SELECT person_id, countIf(${R.OPEN}) AS o, countIf(event IN ('lesson_exit_reason_answered', 'lesson_rated', 'simulation_rated', 'feedback_sent', 'contact_sent', 'user_feedback_prompt_accepted')) AS a
      FROM events WHERE ${SINCE} AND ${T} AND ${ILP} GROUP BY person_id HAVING o > 0)`);
  await runAll();
})().catch((e) => { console.error(e); process.exit(1); });
