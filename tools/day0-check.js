/* Day-0 check (31.12.2026): two splits that the other reports do not have, for the people whose first open was on FROM or
   later (28.12, the day the calculator video took off).
     A. D1 by what a person did on their first day: lessons finished, the calculator, the reminder, the personal step.
     B. The offers by how many days the person had been in the app (active_days) and by their status: how many had an offer
        on the screen, opened one and tapped a link.
   A split is not a cause: whoever does more on the first day also wanted more to begin with. So the calculator, the
   reminder and the personal step are printed apart for people who finished a lesson that day and people who did not.
   Counts only, never an id (the Actions log of this repository is public). Team devices are left out (tools/team.js),
   "came back" comes from tools/retention-def.js. Use: FROM=2026-12-28 node tools/day0-check.js */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const FROM = (process.env.FROM || '2026-12-28').trim();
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
async function section(title, head, query) {
  try {
    const rows = await hogql(query);
    console.log(`\n=== ${title} ===`);
    console.log('  ' + head.join(' | '));
    for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === undefined || x === '' ? '-' : String(x))).join(' | '));
  } catch (e) { failed++; console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 400)}`); }
}

const day = (t) => `toDate(toTimeZone(${t}, 'Asia/Jerusalem'))`;
const P = (k) => `toString(properties.${k})`;
const CTRY = P('$geoip_country_code');
const IOS = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')"; // long before FROM, so an old person is never taken for a new one

(async () => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(FROM)) throw new Error('FROM must look like 2026-12-28.');
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql("SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))");
  console.log(`Day-0 check. Now: ${now[0] && now[0][0]}. Group: new people from Israel, first open ${FROM} or later (Israel time), team out.`);
  console.log('D1 counts only people whose next day is already over. A split shows who came back, not why.');
  const team = await loadTeam(hogql);
  const T = team.not(), TE = team.not('e.');
  console.log(team.line());

  // the group: day 0 and the days they opened the app
  const NEW = `
    SELECT person_id, d0, ds, ia FROM (
      SELECT person_id, ${day('min(timestamp)')} AS d0, groupUniqArray(${day('timestamp')}) AS ds, max(${IOS}) AS ia, argMin(${CTRY}, timestamp) AS c
      FROM events WHERE ${R.OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) WHERE c = 'IL' AND d0 >= toDate('${FROM}')`;
  const on0 = (cond) => `countIf(${cond} AND ${day('e.timestamp')} = p.d0) > 0`;
  // app_opened and day_started keep the people who did nothing else in the count
  const EVENTS = "'app_opened', 'day_started', 'lesson_started', 'lesson_completed', 'calculator_opened', 'calculator_used', 'native_reminder_on', 'push_subscribed', 'time_pick_shown', " +
    "'practical_action_shown', 'practical_action_answered', 'practical_action_completed'";
  const PP = `
    SELECT p.person_id AS pid, p.d0 AS d0, p.ds AS ds, p.ia AS ia, ${R.TODAY} AS td,
      uniqIf(toString(e.properties.lesson_id), e.event = 'lesson_completed' AND ${day('e.timestamp')} = p.d0) AS lc,
      ${on0("e.event = 'lesson_started'")} AS ls,
      ${on0("e.event = 'calculator_opened'")} AS co, ${on0("e.event = 'calculator_used'")} AS cu,
      ${on0("e.event IN ('native_reminder_on', 'push_subscribed')")} AS rem, ${on0("e.event = 'time_pick_shown'")} AS asked,
      ${on0("e.event = 'practical_action_shown'")} AS ps, ${on0("e.event = 'practical_action_answered'")} AS pa,
      ${on0("e.event = 'practical_action_completed'")} AS pg
    FROM events e INNER JOIN (${NEW}) p ON e.person_id = p.person_id
    WHERE e.event IN (${EVENTS}) AND e.timestamp >= toDateTime('${FROM} 00:00:00') - INTERVAL 1 DAY AND ${TE}
    GROUP BY p.person_id, p.d0, p.ds, p.ia`;
  const HEAD = ['new', ...R.HEAD.slice(0, 3)];
  const e1 = `countIf(${R.can1('d0', 'td')})`, n1 = `countIf(${R.d1('d0', 'ds', 'td')})`;
  const by = (title, expr, where) => section(title, ['group', ...HEAD], `SELECT ${expr} AS g, count(), ${e1}, ${n1}, ${R.pct(n1, e1)} FROM (${PP}) WHERE ${where || '1 = 1'} GROUP BY g ORDER BY g`);
  const L = "if(lc > 0, 'finished a lesson, ', 'no lesson, ')";

  await by('A0. חזרה למחרת לפי יום הפתיחה הראשונה', 'toString(d0)');
  await by('A0b. חזרה למחרת לפי משטח', "if(ia, 'iPhone app', 'web / other')");
  await by('A1. חזרה למחרת לפי מספר השיעורים שסיימו ביום הראשון', "multiIf(lc = 0 AND NOT ls, '0 never started', lc = 0, '1 started, none finished', lc = 1, '2 one lesson', lc = 2, '3 two lessons', '4 three or more')");
  await by('A2. חזרה למחרת לפי המחשבון ביום הראשון', `concat(${L}, multiIf(cu, 'calculator used', co, 'calculator opened only', 'no calculator'))`);
  await by('A3. חזרה למחרת לפי התזכורת ביום הראשון', `concat(${L}, multiIf(rem, 'reminder on', asked, 'saw the hour question, not on', 'not asked'))`);
  await by('A4. חזרה למחרת לפי הצעד האישי ביום הראשון', `concat(${L}, multiIf(pg, 'answered and chose a goal', pa, 'answered, no goal', ps, 'saw it, no answer', 'did not see it'))`);

  // B. every person counts once in each group they were in: the days and the status are read at the moment of the event
  const OFFER = `
    SELECT e.person_id AS pid, e.event AS ev, toFloat(e.properties.active_days) AS ad, toString(e.properties.status) AS st, p.ia AS ia
    FROM events e JOIN (${NEW}) p ON e.person_id = p.person_id
    WHERE e.event IN ('day_started', 'partner_profile_viewed', 'partner_teaser_viewed', 'partner_teaser_tapped', 'partner_offer_seen', 'partner_offer_opened', 'partner_more_opened', 'partner_stand_answered', 'partner_link_clicked')
      AND e.timestamp >= toDateTime('${FROM} 00:00:00') - INTERVAL 1 DAY AND ${TE}`;
  const who = (c) => `uniqIf(pid, ${c})`;
  const OHEAD = ['people in the group', 'profile card', 'card after a lesson', 'tapped that card', 'an offer on the screen', 'opened an offer', 'answered "where do you stand"', 'tapped a link', 'link taps per 1,000 people'];
  const OCOLS = [who('1 = 1'), who("ev = 'partner_profile_viewed'"), who("ev = 'partner_teaser_viewed'"), who("ev = 'partner_teaser_tapped'"), who("ev = 'partner_offer_seen'"),
    who("ev IN ('partner_offer_opened', 'partner_more_opened')"), who("ev = 'partner_stand_answered'"), who("ev = 'partner_link_clicked'"),
    `round(1000 * ${who("ev = 'partner_link_clicked'")} / ${who('1 = 1')}, 1)`].join(', ');
  const offers = (title, expr) => section(title, ['group', ...OHEAD], `SELECT ${expr} AS g, ${OCOLS} FROM (${OFFER}) GROUP BY g ORDER BY g`);
  await offers('B0. ההטבות: כל הקבוצה', "'all'");
  await offers('B1. ההטבות לפי מספר הימים שהאדם היה באפליקציה עד אז', "multiIf(ad IS NULL OR ad < 2, 'day 1', ad < 3, 'day 2', ad < 4, 'day 3', ad < 7, 'days 4-6', 'day 7 or more')");
  await offers('B2. ההטבות לפי סטטוס (sadir = בשירות, pre = לפני שחרור, post = אחרי שחרור, civ = לא בצבא)', "if(st IS NULL OR st IN ('', 'null'), '(no status yet)', st)");
  await section('B3. "עוד אין לי כסף בצד": מתי יהיה (partner_when_answered)', ['answer', 'people'], `
    SELECT toString(e.properties.answer), uniq(e.person_id) FROM events e JOIN (${NEW}) p ON e.person_id = p.person_id
    WHERE e.event = 'partner_when_answered' AND e.timestamp >= toDateTime('${FROM} 00:00:00') - INTERVAL 1 DAY AND ${TE} GROUP BY 1 ORDER BY 2 DESC`);
  if (failed) { console.error(`${failed} sections failed`); process.exit(1); }
})().catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
