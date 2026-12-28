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
    section('raw', async () => print('raw groups, no filter: reminder copy', ['when', 'group', 'people', 'finished a lesson', 'saw any ask', 'saw the hour screen', 'chose an hour', 'skipped', 'phone asked', 'phone refused', 'reminder on', 'on from the hour screen'], await hogql(`SELECT w, cp, count(), countIf(lc > 0), countIf(sh > 0), countIf(tp > 0), countIf(ch > 0), countIf(sk > 0), countIf(ak > 0), countIf(dn > 0 AND rn = 0), countIf(rn > 0), countIf(rt > 0) FROM (SELECT n.w AS w, e.person_id AS pid, argMin(if(${P('rem_copy')} IN ('base', 'new'), ${P('rem_copy')}, 'none'), e.timestamp) AS cp, argMin(coalesce(${P('back')}, ''), e.timestamp) AS bk, argMin(${P('app_version')}, e.timestamp) AS v0,
  countIf(e.event = 'lesson_completed') AS lc, countIf(e.event = 'push_popup_shown' AND ${P('placement')} = 'time_pick') AS tp, countIf(e.event = 'push_popup_shown') AS sh, countIf(e.event = 'time_pick_chosen') AS ch, countIf(e.event = 'time_pick_skipped') AS sk,
  countIf(e.event = 'push_asked') AS ak, countIf(e.event = 'push_denied') AS dn, countIf(e.event = 'native_reminder_on') AS rn, countIf(e.event = 'native_reminder_on' AND ${P('from')} = 'time_pick') AS rt FROM ${J('1 = 1')} GROUP BY 1, 2)  GROUP BY 1, 2 ORDER BY 1 DESC, 2`))),
    section('ctl', async () => print('control: the same table by the other test (end screen), which day 0 never shows', ['when', 'group', 'people', 'finished a lesson', 'saw any ask', 'saw the hour screen', 'chose an hour', 'skipped', 'phone asked', 'phone refused', 'reminder on', 'on from the hour screen'], await hogql(`SELECT w, bk, count(), countIf(lc > 0), countIf(sh > 0), countIf(tp > 0), countIf(ch > 0), countIf(sk > 0), countIf(ak > 0), countIf(dn > 0 AND rn = 0), countIf(rn > 0), countIf(rt > 0) FROM (SELECT n.w AS w, e.person_id AS pid, argMin(if(${P('rem_copy')} IN ('base', 'new'), ${P('rem_copy')}, 'none'), e.timestamp) AS cp, argMin(coalesce(${P('back')}, ''), e.timestamp) AS bk, argMin(${P('app_version')}, e.timestamp) AS v0,
  countIf(e.event = 'lesson_completed') AS lc, countIf(e.event = 'push_popup_shown' AND ${P('placement')} = 'time_pick') AS tp, countIf(e.event = 'push_popup_shown') AS sh, countIf(e.event = 'time_pick_chosen') AS ch, countIf(e.event = 'time_pick_skipped') AS sk,
  countIf(e.event = 'push_asked') AS ak, countIf(e.event = 'push_denied') AS dn, countIf(e.event = 'native_reminder_on') AS rn, countIf(e.event = 'native_reminder_on' AND ${P('from')} = 'time_pick') AS rt FROM ${J('1 = 1')} GROUP BY 1, 2)  GROUP BY 1, 2 ORDER BY 1 DESC, 2`))),
    section('ver', async () => print('today only, by first version and copy', ['when', 'group', 'people', 'finished a lesson', 'saw any ask', 'saw the hour screen', 'chose an hour', 'skipped', 'phone asked', 'phone refused', 'reminder on', 'on from the hour screen'], await hogql(`SELECT w, concat(v0, ' ', cp), count(), countIf(lc > 0), countIf(sh > 0), countIf(tp > 0), countIf(ch > 0), countIf(sk > 0), countIf(ak > 0), countIf(dn > 0 AND rn = 0), countIf(rn > 0), countIf(rt > 0) FROM (SELECT n.w AS w, e.person_id AS pid, argMin(if(${P('rem_copy')} IN ('base', 'new'), ${P('rem_copy')}, 'none'), e.timestamp) AS cp, argMin(coalesce(${P('back')}, ''), e.timestamp) AS bk, argMin(${P('app_version')}, e.timestamp) AS v0,
  countIf(e.event = 'lesson_completed') AS lc, countIf(e.event = 'push_popup_shown' AND ${P('placement')} = 'time_pick') AS tp, countIf(e.event = 'push_popup_shown') AS sh, countIf(e.event = 'time_pick_chosen') AS ch, countIf(e.event = 'time_pick_skipped') AS sk,
  countIf(e.event = 'push_asked') AS ak, countIf(e.event = 'push_denied') AS dn, countIf(e.event = 'native_reminder_on') AS rn, countIf(e.event = 'native_reminder_on' AND ${P('from')} = 'time_pick') AS rt FROM ${J('1 = 1')} GROUP BY 1, 2) WHERE w = 'today' GROUP BY 1, 2 ORDER BY 1 DESC, 2`))),
    section('joint', async () => print('today, copy / end screen', ['when', 'group', 'people', 'finished a lesson', 'saw any ask', 'saw the hour screen', 'chose an hour', 'skipped', 'phone asked', 'phone refused', 'reminder on', 'on from the hour screen'], await hogql(`SELECT w, concat(cp, ' / ', bk), count(), countIf(lc > 0), countIf(sh > 0), countIf(tp > 0), countIf(ch > 0), countIf(sk > 0), countIf(ak > 0), countIf(dn > 0 AND rn = 0), countIf(rn > 0), countIf(rt > 0) FROM (SELECT n.w AS w, e.person_id AS pid, argMin(if(${P('rem_copy')} IN ('base', 'new'), ${P('rem_copy')}, 'none'), e.timestamp) AS cp, argMin(coalesce(${P('back')}, ''), e.timestamp) AS bk, argMin(${P('app_version')}, e.timestamp) AS v0,
  countIf(e.event = 'lesson_completed') AS lc, countIf(e.event = 'push_popup_shown' AND ${P('placement')} = 'time_pick') AS tp, countIf(e.event = 'push_popup_shown') AS sh, countIf(e.event = 'time_pick_chosen') AS ch, countIf(e.event = 'time_pick_skipped') AS sk,
  countIf(e.event = 'push_asked') AS ak, countIf(e.event = 'push_denied') AS dn, countIf(e.event = 'native_reminder_on') AS rn, countIf(e.event = 'native_reminder_on' AND ${P('from')} = 'time_pick') AS rt FROM ${J('1 = 1')} GROUP BY 1, 2) WHERE w = 'today' GROUP BY 1, 2 ORDER BY 1 DESC, 2`)))
  ]);
})().catch((e) => { console.error(e); process.exit(1); });
