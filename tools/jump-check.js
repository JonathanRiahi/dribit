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
  await Promise.all([
    section('arms', async () => print('test groups of new iPhone people since 20.12, Israel', ['joined today', 'reminder copy', 'end screen', 'people', 'finished a lesson', 'reminder on'], await hogql(`SELECT d, cp, bk, count(), countIf(lc > 0), countIf(rn > 0) FROM (SELECT n.d0 = toDate('${DAY}') AS d, e.person_id, argMax(coalesce(${P('rem_copy')}, ''), e.timestamp) AS cp, argMax(coalesce(${P('back')}, ''), e.timestamp) AS bk, countIf(e.event = 'lesson_completed') AS lc, countIf(e.event = 'native_reminder_on') AS rn FROM events e JOIN (${N2}) n ON e.person_id = n.person_id WHERE n.d0 >= toDate('2026-12-20') GROUP BY 1, 2) GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`))),
    section('copy', async () => print('reminder copy test, reminder on, since 20.12', ['joined today', 'group', 'iPhone', 'people', 'tapped a reminder', 'turned off'], await hogql(`SELECT p.d0 = toDate('${DAY}'), x.g, x.ios, count(), countIf(x.taps > 0), countIf(x.offs > 0) FROM (SELECT person_id, argMin(${P('rem_copy')}, timestamp) AS g, max(${IOS_APP}) AS ios, countIf(event = 'push_clicked') AS taps, countIf(event IN ('push_unsubscribed', 'native_reminder_off')) AS offs FROM events WHERE ${P('rem_copy')} IN ('new', 'base') AND ${P('reminders_on')} = 'true' AND timestamp >= toDateTime('2026-12-19 22:00:00') AND ${T} GROUP BY person_id) x JOIN (SELECT person_id, toDate(min(${IL})) AS d0 FROM events WHERE timestamp >= toDateTime('2026-10-01 00:00:00') GROUP BY person_id) p ON x.person_id = p.person_id GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`))),
    section('vip', async () => print('locked benefits since 25.12 13:29, Israel, team out', ['joined today', 'saw a popup', 'tapped', 'benefits opened', 'tapped a company link'], await hogql(`SELECT p.d0 = toDate('${DAY}'), countIf(x.a > 0), countIf(x.b > 0), countIf(x.u > 0), countIf(x.k > 0) FROM (SELECT person_id, countIf(event = 'vip_popup_shown') AS a, countIf(event = 'vip_popup_tapped') AS b, countIf(event = 'vip_unlocked') AS u, countIf(event = 'partner_link_clicked') AS k, argMax(${P('$geoip_country_code')}, timestamp) AS c FROM events WHERE timestamp >= toDateTime('2026-12-25 11:29:00') AND ${T} GROUP BY person_id) x JOIN (SELECT person_id, toDate(min(${IL})) AS d0 FROM events WHERE timestamp >= toDateTime('2026-10-01 00:00:00') GROUP BY person_id) p ON x.person_id = p.person_id WHERE x.c = 'IL' GROUP BY 1 ORDER BY 1`))),
    section('d1', async () => print('next-day return of iPhone people by joining day', ['joined', 'people', 'back the next day'], await hogql(`SELECT d0, count(), countIf(has(ds, addDays(d0, 1))) FROM (SELECT person_id, argMinIf(${P('$geoip_country_code')}, timestamp, ${R.OPEN}) AS c, max(${IOS_APP}) AS ia, toDate(minIf(${IL}, ${R.OPEN})) AS d0, groupUniqArrayIf(toDate(${IL}), ${R.OPEN}) AS ds, countIf(${R.OPEN}) AS n FROM events WHERE timestamp >= toDateTime('2026-10-01 00:00:00') AND ${T} GROUP BY person_id HAVING n > 0) WHERE c = 'IL' AND ia AND d0 >= toDate('2026-12-20') GROUP BY d0 ORDER BY d0`))),
    section('unit1', async () => print('lessons of returners (day 1 or later) since 23.12 10:47', ['lesson', 'people', 'started', 'finished'], await hogql(`SELECT ${P('lesson_id')}, uniq(person_id), countIf(event = 'lesson_started'), countIf(event = 'lesson_completed') FROM events WHERE event IN ('lesson_started', 'lesson_completed') AND timestamp >= toDateTime('2026-12-23 08:47:00') AND ${T} AND ${P('$geoip_country_code')} = 'IL' AND toFloat(${P('day_n')}) >= 1 GROUP BY 1 ORDER BY 1`))),
    section('share', async () => print('sharing and the discharge calculator results since 10.12, Israel', ['event', 'from or tool', 'joined today', 'people', 'times'], await hogql(`SELECT e.event, coalesce(nullIf(${P('from')}, ''), ${P('tool_id')}, '-'), p.d0 = toDate('${DAY}'), uniq(e.person_id), count() FROM events e JOIN (SELECT person_id, toDate(min(${IL})) AS d0 FROM events WHERE timestamp >= toDateTime('2026-10-01 00:00:00') GROUP BY person_id) p ON e.person_id = p.person_id WHERE e.timestamp >= toDateTime('2026-12-09 22:00:00') AND ${T} AND ${P('$geoip_country_code')} = 'IL' AND (startsWith(e.event, 'share_') OR (e.event = 'tool_completed' AND ${P('tool_id')} = 'left_at_discharge')) GROUP BY 1, 2, 3 ORDER BY 1, 2, 3 LIMIT 60`)))
  ]);
})().catch((e) => { console.error(e); process.exit(1); });
