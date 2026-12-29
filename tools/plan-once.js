/* One-off report (29.12.2026, not for main): numbers for the new work plan after the 28.12 wave.
   Reads events the app already sends. Nothing in the app changes. Israel, team left out, counts only, never an id. */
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
  try { print(title, head, await hogql(query)); } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 400)}`); }
}

const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const DAY = `toDate(${IL})`;
const CTRY = 'toString(properties.$geoip_country_code)';
const OPEN = R.OPEN;
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const P = (k) => `toString(properties.${k})`;
const TODAY = "toDate(toTimeZone(now(), 'Asia/Jerusalem'))";

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Plan numbers (Israel, team out). Now: ${now[0] && now[0][0]}`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());

  // every person from Israel: day 0, iPhone app or not, cohort
  const PPL = `
    SELECT person_id, d0, ia,
      multiIf(d0 = toDate('2026-12-29'), 'c 29.12', d0 = toDate('2026-12-28'), 'b 28.12', d0 >= toDate('2026-11-19'), 'a 19.11-27.12', 'z before') AS coh
    FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) WHERE c = 'IL'`;
  const J = (cols, where) => `SELECT ${cols} FROM events e INNER JOIN (${PPL}) p ON e.person_id = p.person_id WHERE e.${SINCE} AND ${team.not('e.')}${where ? ' AND ' + where : ''}`;

  await section('1. people by cohort (IL)', ['cohort', 'iPhone app', 'people'],
    `SELECT coh, ia, count() FROM (${PPL}) GROUP BY coh, ia ORDER BY coh, ia DESC`);

  // 2. the big table: how many people of each cohort (iPhone app, IL) ever sent each event
  const EV = ['lesson_started', 'lesson_completed', 'first_value_completed', 'value_moment', 'calculator_opened', 'calculator_used', 'calculator_official_clicked',
    'calc_lesson_shown', 'calc_lesson_tapped', 'grant_ask_shown', 'grant_answered', 'grant_example_moved', 'grant_lesson_tapped', 'grant_lesson_started',
    'partner_teaser_viewed', 'partner_teaser_tapped', 'partner_profile_viewed', 'partner_card_viewed', 'partner_offer_seen', 'partner_offer_viewed',
    'partner_stand_seen', 'partner_stand_answered', 'partner_link_clicked', 'partner_terms_clicked', 'partner_followup_shown', 'partner_followup_answered', 'vip_unlocked',
    'invest_intent', 'tools_viewed', 'tool_opened', 'tool_used', 'tool_completed', 'share_clicked', 'share_completed', 'social_registered', 'friends_viewed',
    'group_created', 'group_joined', 'time_pick_shown', 'time_pick_chosen', 'native_reminder_on', 'native_reminder_off', 'push_clicked', 'see_you_shown',
    'land_shown', 'widget_ask_shown', 'widget_ask_tapped', 'review_asked', 'review_link_opened', 'lesson_rated', 'feedback_sent', 'user_feedback_submitted',
    'lesson_exit_reason_answered', 'practical_action_answered', 'goal_set', 'status_set', 'simulation_started', 'practice_completed', 'streak_extended', 'level_up',
    'quiet_planned', 'came_back', 'contact_opened', 'about_opened', 'term_opened', 'lesson_abandoned', 'lesson_exited', 'energy_empty'];
  await section('2. people who ever sent each event, iPhone app IL, by cohort', ['event', '19.11-27.12', '28.12', '29.12'],
    J(`e.event, uniqIf(e.person_id, p.coh = 'a 19.11-27.12'), uniqIf(e.person_id, p.coh = 'b 28.12'), uniqIf(e.person_id, p.coh = 'c 29.12')`,
      `p.ia = 1 AND e.event IN (${EV.map((x) => `'${x}'`).join(', ')})`) + ' GROUP BY e.event ORDER BY e.event');

  // 3. lessons finished on day 0 per person
  await section('3. lessons finished on day 0, iPhone app IL', ['cohort', 'people', '0', '1', '2', '3', '4', '5+', 'used the grant calculator on day 0', 'calculator but no lesson'],
    `SELECT coh, count(), countIf(n = 0), countIf(n = 1), countIf(n = 2), countIf(n = 3), countIf(n = 4), countIf(n >= 5), countIf(calc), countIf(calc AND n = 0) FROM (
       SELECT p.person_id AS pid, any(p.coh) AS coh, uniqIf(e.lid, e.event = 'lesson_completed' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = p.d0) AS n,
         countIf(e.event = 'calculator_used' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = p.d0) > 0 AS calc
       FROM (${PPL}) p LEFT JOIN (SELECT person_id, event, timestamp, toString(properties.lesson_id) AS lid FROM events WHERE ${SINCE} AND ${T} AND event IN ('lesson_completed', 'calculator_used')) e ON e.person_id = p.person_id
       WHERE p.ia = 1 AND p.coh != 'z before' GROUP BY p.person_id
     ) GROUP BY coh ORDER BY coh`);

  // 4. the grant question: last answer per person
  await section('4. "what do we do with the grant?": last answer, iPhone app IL', ['cohort', 'answer', 'people'],
    `SELECT coh, a, count() FROM (` + J(`e.person_id AS pid, any(p.coh) AS coh, argMax(${P('answer').replace('properties', 'e.properties')}, e.timestamp) AS a`, `p.ia = 1 AND e.event = 'grant_answered'`) + ` GROUP BY e.person_id) GROUP BY coh, a ORDER BY coh, count() DESC`);

  // 5. the grant calculator: who are they (first use per person)
  for (const k of ['service_type', 'months_band', 'grant_band', 'total_band', 'pikadon_band', 'lone', 'from']) {
    await section(`5. grant calculator, first use: ${k}, iPhone app IL`, ['cohort', k, 'people'],
      `SELECT coh, v, count() FROM (` + J(`e.person_id AS pid, any(p.coh) AS coh, argMin(${P(k).replace('properties', 'e.properties')}, e.timestamp) AS v`, `p.ia = 1 AND p.coh IN ('b 28.12', 'c 29.12', 'a 19.11-27.12') AND e.event = 'calculator_used'`) + ` GROUP BY e.person_id) GROUP BY coh, v ORDER BY coh, count() DESC`);
  }

  // 6. status
  await section('6. status (last set), iPhone app IL', ['cohort', 'status', 'people'],
    `SELECT coh, v, count() FROM (` + J(`e.person_id AS pid, any(p.coh) AS coh, argMax(${P('status').replace('properties', 'e.properties')}, e.timestamp) AS v`, `p.ia = 1 AND e.event = 'status_set'`) + ` GROUP BY e.person_id) GROUP BY coh, v ORDER BY coh, count() DESC`);

  // 7. offers and links by partner
  await section('7. partner offers and link taps by partner, iPhone app IL', ['cohort', 'event', 'partner', 'place', 'people'],
    J(`p.coh, e.event, ${P('partner_id').replace('properties', 'e.properties')} AS pa, ${P('place').replace('properties', 'e.properties')} AS pl, uniq(e.person_id)`,
      `p.ia = 1 AND p.coh != 'z before' AND e.event IN ('partner_offer_seen', 'partner_offer_viewed', 'partner_link_clicked', 'partner_terms_clicked')`) + ' GROUP BY p.coh, e.event, pa, pl ORDER BY p.coh, e.event, uniq(e.person_id) DESC');
  await section('7b. "where do you stand today?" answers, iPhone app IL', ['cohort', 'answer', 'people'],
    `SELECT coh, v, count() FROM (` + J(`e.person_id AS pid, any(p.coh) AS coh, argMax(${P('answer').replace('properties', 'e.properties')}, e.timestamp) AS v`, `p.ia = 1 AND e.event = 'partner_stand_answered'`) + ` GROUP BY e.person_id) GROUP BY coh, v ORDER BY coh, count() DESC`);
  await section('7c. invest_intent answers, iPhone app IL', ['cohort', 'answer', 'people'],
    `SELECT coh, v, count() FROM (` + J(`e.person_id AS pid, any(p.coh) AS coh, argMax(${P('answer').replace('properties', 'e.properties')}, e.timestamp) AS v`, `p.ia = 1 AND e.event = 'invest_intent'`) + ` GROUP BY e.person_id) GROUP BY coh, v ORDER BY coh, count() DESC`);

  // 8. shares
  await section('8. shares by where from, iPhone app IL', ['cohort', 'event', 'from', 'people', 'times'],
    J(`p.coh, e.event, ${P('from').replace('properties', 'e.properties')} AS f, uniq(e.person_id), count()`,
      `p.ia = 1 AND p.coh != 'z before' AND e.event IN ('share_clicked', 'share_completed', 'share_cancelled')`) + ' GROUP BY p.coh, e.event, f ORDER BY p.coh, e.event, uniq(e.person_id) DESC');
  await section('8b. people who came through a friend link (social_registered invited / deep link), IL', ['cohort', 'event', 'people'],
    J(`p.coh, concat(e.event, ' ', ${P('invited').replace('properties', 'e.properties')}, ' ', ${P('from_link').replace('properties', 'e.properties')}) AS ev, uniq(e.person_id)`,
      `p.coh != 'z before' AND e.event IN ('social_registered', 'deep_link_opened', 'invite_reward', 'friend_reward')`) + ' GROUP BY p.coh, ev ORDER BY p.coh, uniq(e.person_id) DESC');

  // 9. active people
  await section('9. active people, IL (opened the app)', ['window', 'all', 'iPhone app'],
    `SELECT w, uniq(pid), uniqIf(pid, ia = 1) FROM (
       SELECT e.person_id AS pid, p.ia AS ia, arrayJoin(arrayFilter(x -> x != '', [if(toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = ${TODAY}, '1 today', ''),
         if(toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = addDays(${TODAY}, -1), '2 yesterday', ''),
         if(toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) > addDays(${TODAY}, -7), '3 last 7 days', ''),
         if(toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) > addDays(${TODAY}, -30), '4 last 30 days', ''), '5 ever'])) AS w
       FROM events e INNER JOIN (${PPL}) p ON e.person_id = p.person_id WHERE e.${SINCE} AND ${team.not('e.')} AND e.event IN ('app_opened', 'day_started')
     ) GROUP BY w ORDER BY w`);

  // 10. push reach: last known permission and reminder state per person (iPhone app IL)
  await section('10. iPhone app IL: last notif_permission per person', ['cohort', 'permission', 'reminders_on', 'people'],
    `SELECT coh, perm, rem, count() FROM (` + J(`e.person_id AS pid, any(p.coh) AS coh, argMax(${P('permission').replace('properties', 'e.properties')}, e.timestamp) AS perm, argMax(${P('reminders_on').replace('properties', 'e.properties')}, e.timestamp) AS rem`, `p.ia = 1 AND e.event = 'notif_permission'`) + ` GROUP BY e.person_id) GROUP BY coh, perm, rem ORDER BY coh, count() DESC`);
  await section('10b. iPhone app IL: reminder on now (last of native_reminder_on / off)', ['cohort', 'state', 'people'],
    `SELECT coh, st, count() FROM (` + J(`e.person_id AS pid, any(p.coh) AS coh, argMax(e.event, e.timestamp) AS st`, `p.ia = 1 AND e.event IN ('native_reminder_on', 'native_reminder_off')`) + ` GROUP BY e.person_id) GROUP BY coh, st ORDER BY coh, count() DESC`);

  // 11. return so far of the 28.12 joiners, by what they did on day 0
  await section('11. 28.12 iPhone IL joiners: back today, by day-0 behaviour', ['finished a lesson day 0', 'used the grant calculator day 0', 'people', 'back today', 'finished a lesson today', 'used a tool today'],
    `SELECT fin, calc, count(), countIf(back), countIf(lt), countIf(tt) FROM (
       SELECT p.person_id AS pid,
         countIf(e.event = 'lesson_completed' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = p.d0) > 0 AS fin,
         countIf(e.event = 'calculator_used' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = p.d0) > 0 AS calc,
         countIf(e.event IN ('app_opened', 'day_started') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = addDays(p.d0, 1)) > 0 AS back,
         countIf(e.event = 'lesson_completed' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = addDays(p.d0, 1)) > 0 AS lt,
         countIf(e.event IN ('calculator_used', 'tool_used', 'tool_completed') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = addDays(p.d0, 1)) > 0 AS tt
       FROM (${PPL}) p LEFT JOIN (SELECT person_id, event, timestamp FROM events WHERE ${SINCE} AND ${T} AND event IN ('lesson_completed', 'calculator_used', 'tool_used', 'tool_completed', 'app_opened', 'day_started')) e ON e.person_id = p.person_id
       WHERE p.ia = 1 AND p.coh = 'b 28.12' GROUP BY p.person_id
     ) GROUP BY fin, calc ORDER BY fin, calc`);

  // 12. ratings of lessons and exit reasons in the wave
  await section('12. lesson ratings, iPhone app IL', ['cohort', 'rating', 'ratings'],
    J(`p.coh, ${P('rating').replace('properties', 'e.properties')} AS r, count()`, `p.ia = 1 AND p.coh != 'z before' AND e.event = 'lesson_rated'`) + ' GROUP BY p.coh, r ORDER BY p.coh, r');
  await section('12b. why did you stop the lesson, iPhone app IL', ['cohort', 'reason', 'people'],
    J(`p.coh, ${P('reason').replace('properties', 'e.properties')} AS r, uniq(e.person_id)`, `p.ia = 1 AND p.coh != 'z before' AND e.event = 'lesson_exit_reason_answered'`) + ' GROUP BY p.coh, r ORDER BY p.coh, uniq(e.person_id) DESC');

  // 13. which lessons the wave finished (top 12) and which tools
  await section('13. lessons finished by the wave (28-29.12 joiners, iPhone app IL)', ['lesson', 'people'],
    J(`${P('lesson_id').replace('properties', 'e.properties')} AS l, uniq(e.person_id)`, `p.ia = 1 AND p.coh IN ('b 28.12', 'c 29.12') AND e.event = 'lesson_completed'`) + ' GROUP BY l ORDER BY uniq(e.person_id) DESC LIMIT 14');
  await section('13b. tools used by the wave', ['event', 'tool', 'people'],
    J(`e.event, ${P('tool_id').replace('properties', 'e.properties')} AS t, uniq(e.person_id)`, `p.ia = 1 AND p.coh IN ('b 28.12', 'c 29.12') AND e.event IN ('tool_opened', 'tool_used', 'tool_completed', 'calculator_used', 'calculator_opened')`) + ' GROUP BY e.event, t ORDER BY uniq(e.person_id) DESC LIMIT 20');

  // 14. new iPhone IL people per day, last 12 days, and the same for everything else
  await section('14. new IL people per day', ['day', 'iPhone app', 'other'],
    `SELECT d0, countIf(ia = 1), countIf(ia = 0) FROM (${PPL}) WHERE d0 >= addDays(${TODAY}, -12) GROUP BY d0 ORDER BY d0`);

  // 15. older people (joined before 28.12): how many opened the app on 28-29.12 (did the wave wake anyone)
  await section('15. returning people per day (joined earlier), iPhone app IL', ['day', 'people'],
    `SELECT toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) AS d, uniq(e.person_id) FROM events e INNER JOIN (${PPL}) p ON e.person_id = p.person_id
     WHERE e.${SINCE} AND ${team.not('e.')} AND e.event IN ('app_opened', 'day_started') AND p.ia = 1 AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) > p.d0
       AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) >= addDays(${TODAY}, -12) GROUP BY d ORDER BY d`);

  // 16. how many events PostHog received (everything, team and abroad included): per month and the last 6 days
  await section('16. all events received, per month', ['month', 'events'],
    `SELECT toStartOfMonth(${IL}) AS m, count() FROM events WHERE ${SINCE} GROUP BY m ORDER BY m`);
  await section('16b. all events received, last 6 days', ['day', 'events', 'people'],
    `SELECT ${DAY} AS d, count(), uniq(person_id) FROM events WHERE timestamp >= now() - INTERVAL 6 DAY GROUP BY d ORDER BY d`);

  // 17. per day: new iPhone IL people and how many of them used the grant calculator on day 0 (the mark of a tool video)
  await section('17. new iPhone IL per day and grant calculator on day 0', ['day', 'new', 'used the calculator day 0', 'finished a lesson day 0'],
    `SELECT d0, count(), countIf(calc), countIf(fin) FROM (
       SELECT p.person_id AS pid, any(p.d0) AS d0,
         countIf(e.event = 'calculator_used' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = p.d0) > 0 AS calc,
         countIf(e.event = 'lesson_completed' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = p.d0) > 0 AS fin
       FROM (${PPL}) p LEFT JOIN (SELECT person_id, event, timestamp FROM events WHERE ${SINCE} AND ${T} AND event IN ('lesson_completed', 'calculator_used')) e ON e.person_id = p.person_id
       WHERE p.ia = 1 AND p.d0 >= toDate('2026-11-19') GROUP BY p.person_id
     ) GROUP BY d0 ORDER BY d0`);

  // 18. the wave outside the iPhone app: which phones (to size what the missing Play app costs)
  await section('18. new IL people 28-29.12 outside the iPhone app, by system', ['day', 'system', 'people'],
    `SELECT p.d0, argMin(toString(e.properties.$os), e.timestamp) AS os, 1 FROM events e INNER JOIN (${PPL}) p ON e.person_id = p.person_id
     WHERE e.${SINCE} AND ${team.not('e.')} AND p.ia = 0 AND p.coh IN ('b 28.12', 'c 29.12') GROUP BY p.person_id, p.d0 LIMIT 0`);
  await section('18b. same, counted', ['day', 'system', 'people'],
    `SELECT d0, os, count() FROM (
       SELECT p.person_id AS pid, any(p.d0) AS d0, argMin(toString(e.properties.$os), e.timestamp) AS os FROM events e INNER JOIN (${PPL}) p ON e.person_id = p.person_id
       WHERE e.${SINCE} AND ${team.not('e.')} AND p.ia = 0 AND p.coh IN ('b 28.12', 'c 29.12') GROUP BY p.person_id
     ) GROUP BY d0, os ORDER BY d0, count() DESC`);

  // 19. 29.12 joiners by hour so far (is the wave still running)
  await section('19. new iPhone IL people today by hour', ['hour', 'people'],
    `SELECT h, count() FROM (
       SELECT person_id, toHour(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS h, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia
       FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
     ) WHERE c = 'IL' AND ia = 1 AND d0 = ${TODAY} GROUP BY h ORDER BY h`);

  // 20. 28.12 iPhone IL joiners who used the grant calculator on day 0: what came before it and what came after it, that day
  await section('20. 28.12 calculator users: order of lesson and calculator on day 0', ['calculator users', 'finished a lesson before it', 'left a lesson before it (none finished before)', 'started a lesson after it', 'finished a lesson after it', 'no lesson event before it'],
    `SELECT count(), countIf(l_before), countIf(a_before AND NOT l_before), countIf(s_after), countIf(l_after), countIf(NOT l_before AND NOT a_before AND NOT s_before) FROM (
       SELECT c.pid AS pid,
         countIf(e.event = 'lesson_completed' AND e.timestamp < c.tc) > 0 AS l_before,
         countIf(e.event = 'lesson_abandoned' AND e.timestamp < c.tc) > 0 AS a_before,
         countIf(e.event = 'lesson_started' AND e.timestamp < c.tc) > 0 AS s_before,
         countIf(e.event = 'lesson_started' AND e.timestamp > c.tc) > 0 AS s_after,
         countIf(e.event = 'lesson_completed' AND e.timestamp > c.tc) > 0 AS l_after
       FROM (
         SELECT e.person_id AS pid, min(e.timestamp) AS tc FROM events e INNER JOIN (${PPL}) p ON e.person_id = p.person_id
         WHERE e.${SINCE} AND ${team.not('e.')} AND p.ia = 1 AND p.coh = 'b 28.12' AND e.event = 'calculator_used' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = p.d0 GROUP BY e.person_id
       ) c LEFT JOIN (SELECT person_id, event, timestamp FROM events WHERE ${SINCE} AND ${T} AND event IN ('lesson_completed', 'lesson_abandoned', 'lesson_started') AND toDate(toTimeZone(timestamp, 'Asia/Jerusalem')) = toDate('2026-12-28')) e ON e.person_id = c.pid
       GROUP BY c.pid, c.tc
     )`);

  // 21. per week of joining (Sunday to Saturday), iPhone app IL: new, back on days 1-7, back on days 1-7 and did something real
  //     (finished a lesson or used a tool on one of those days). The last weeks are not over yet.
  await section('21. per joining week: new, back in days 1-7, back and did something real', ['week starts', 'new', 'back days 1-7', 'back + lesson or tool', 'back day 1', 'days since the week ended'],
    `SELECT wk, count(), countIf(b17), countIf(m17), countIf(b1), dateDiff('day', addDays(wk, 6), ${TODAY}) FROM (
       SELECT p.person_id AS pid, toStartOfWeek(any(p.d0)) AS wk,
         countIf(e.event IN ('app_opened', 'day_started') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) > p.d0 AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) <= addDays(p.d0, 7)) > 0 AS b17,
         countIf(e.event IN ('lesson_completed', 'calculator_used', 'tool_used', 'tool_completed') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) > p.d0 AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) <= addDays(p.d0, 7)) > 0 AS m17,
         countIf(e.event IN ('app_opened', 'day_started') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = addDays(p.d0, 1)) > 0 AS b1
       FROM (${PPL}) p LEFT JOIN (SELECT person_id, event, timestamp FROM events WHERE ${SINCE} AND ${T} AND event IN ('lesson_completed', 'calculator_used', 'tool_used', 'tool_completed', 'app_opened', 'day_started')) e ON e.person_id = p.person_id
       WHERE p.ia = 1 AND p.d0 >= toDate('2026-11-15') GROUP BY p.person_id
     ) GROUP BY wk ORDER BY wk`);

  // 22. the same split by the first day's behaviour, people who joined 19.11-21.12 (their first week is over)
  await section('22. joined 19.11-21.12, iPhone app IL: back in days 1-7 by day-0 behaviour', ['finished a lesson day 0', 'used the grant calculator day 0', 'people', 'back days 1-7', 'back + lesson or tool', 'back in days 22-30 (only if 30 days passed)', 'people with 30 days passed'],
    `SELECT fin, calc, count(), countIf(b17), countIf(m17), countIf(b2230 AND old30), countIf(old30) FROM (
       SELECT p.person_id AS pid,
         countIf(e.event = 'lesson_completed' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = p.d0) > 0 AS fin,
         countIf(e.event = 'calculator_used' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = p.d0) > 0 AS calc,
         countIf(e.event IN ('app_opened', 'day_started') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) > p.d0 AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) <= addDays(p.d0, 7)) > 0 AS b17,
         countIf(e.event IN ('lesson_completed', 'calculator_used', 'tool_used', 'tool_completed') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) > p.d0 AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) <= addDays(p.d0, 7)) > 0 AS m17,
         countIf(e.event IN ('app_opened', 'day_started') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) >= addDays(p.d0, 22) AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) <= addDays(p.d0, 30)) > 0 AS b2230,
         any(p.d0) <= addDays(${TODAY}, -31) AS old30
       FROM (${PPL}) p LEFT JOIN (SELECT person_id, event, timestamp FROM events WHERE ${SINCE} AND ${T} AND event IN ('lesson_completed', 'calculator_used', 'tool_used', 'tool_completed', 'app_opened', 'day_started')) e ON e.person_id = p.person_id
       WHERE p.ia = 1 AND p.d0 >= toDate('2026-11-19') AND p.d0 <= toDate('2026-12-21') GROUP BY p.person_id
     ) GROUP BY fin, calc ORDER BY fin, calc`);
})().catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
