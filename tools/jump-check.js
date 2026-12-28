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
    section('ask', async () => print('the reminder on the first day, iPhone', ['when', 'people', 'finished a lesson', 'saw the ask', 'tapped to turn on', 'reminder on', 'phone refused', 'said not now', 'finished a lesson and on', 'on at the end (last state)'], await hogql(`
      SELECT w, count(), countIf(lc > 0), countIf(sh > 0), countIf(asked > 0), countIf(ison > 0), countIf(den > 0 AND ison = 0), countIf(dec > 0 AND ison = 0), countIf(ison > 0 AND lc > 0), countIf(lst = 'true') FROM (
        SELECT n.w AS w, e.person_id, countIf(e.event = 'lesson_completed') AS lc, countIf(e.event = 'push_popup_shown') AS sh, countIf(e.event = 'push_asked') AS asked, countIf(e.event IN ('push_subscribed', 'native_reminder_on')) AS ison,
          countIf(e.event = 'push_denied') AS den, countIf(e.event = 'push_declined') AS dec, argMax(${P('reminders_on')}, e.timestamp) AS lst FROM ${J('1 = 1')} GROUP BY 1, 2) GROUP BY w ORDER BY w DESC`))),
    section('where', async () => print('where the ask was first shown, and how many turned it on', ['when', 'place', 'saw', 'on'], await hogql(`
      SELECT w, pl, count(), countIf(ison > 0) FROM (SELECT n.w AS w, e.person_id, argMinIf(coalesce(nullIf(${P('placement')}, ''), 'home'), e.timestamp, e.event = 'push_popup_shown') AS pl, countIf(e.event = 'push_popup_shown') AS sh, countIf(e.event IN ('push_subscribed', 'native_reminder_on')) AS ison FROM ${J('1 = 1')} GROUP BY 1, 2 HAVING sh > 0) WHERE w != '19.11-19.12' GROUP BY w, pl ORDER BY w DESC, 3 DESC`))),
    section('partner', async () => print('benefits: people per event on the first day', ['when', 'event', 'place or kind', 'partner', 'people', 'times'], await hogql(`
      SELECT n.w, e.event, coalesce(nullIf(${P('place')}, ''), nullIf(${P('kind')}, ''), '-'), coalesce(${P('partner_id')}, '-'), uniq(e.person_id), count() FROM ${J("(startsWith(e.event, 'partner_') OR startsWith(e.event, 'vip_'))")} AND n.w != '19.11-19.12' GROUP BY 1, 2, 3, 4 ORDER BY 1 DESC, 2, 5 DESC LIMIT 200`))),
    section('partner total', async () => print('benefits: people in all on the first day', ['when', 'people', 'saw the locked benefits popup', 'tapped the popup', 'saw the profile card', 'saw an offer itself', 'benefits opened (500 points)', 'tapped a company link', '500 points or more', '200-499 points', 'lessons finished 2+'], await hogql(`
      SELECT w, count(), countIf(vs > 0), countIf(vt > 0), countIf(pv > 0), countIf(os > 0), countIf(vu > 0), countIf(lk > 0), countIf(xp >= 500), countIf(xp >= 200 AND xp < 500), countIf(l2 >= 2) FROM (
        SELECT n.w AS w, e.person_id, countIf(e.event = 'vip_popup_shown') AS vs, countIf(e.event = 'vip_popup_tapped') AS vt, countIf(e.event = 'partner_profile_viewed') AS pv, countIf(e.event IN ('partner_offer_seen', 'partner_offer_viewed')) AS os, countIf(e.event = 'vip_unlocked') AS vu,
          countIf(e.event = 'partner_link_clicked') AS lk, max(toFloat(${P('xp_total')})) AS xp, uniqIf(${P('lesson_id')}, e.event = 'lesson_completed') AS l2 FROM ${J('1 = 1')} GROUP BY 1, 2) WHERE w != '19.11-19.12' GROUP BY w ORDER BY w DESC`)))
  ]);
})().catch((e) => { console.error(e); process.exit(1); });
