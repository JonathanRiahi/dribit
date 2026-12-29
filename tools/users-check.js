/* Users check (29.11.2026): how many people use the app in total, how many on the Android app,
   and how many open it each day (Israel time). Counts only (the Actions log of this repository is public).
   Team devices are left out (tools/team.js). Same secrets as the other reports.
   2.12.2026 (app 0.50): "came back" (D1, D7, week 1) has one definition, in tools/retention-def.js, and this report
   also reads the new events: where people came from (acquisition_source), the reminder ask and how it ended, where
   lessons are left in the middle, the battery wall, and the personal step at the end of lesson 1.
   3.12.2026 (app 0.53): the KPI list of the analysis document (section 14): activation within 24 hours, time to first
   value, D30 (exact day and rolling), the weekly "north star", invites and the viral K, what people still know when a
   question comes back days later, tools opened again, the lesson card, and the partner offers that were really on the
   screen. The definitions are in tools/retention-def.js. */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
const DAYS = /^\d{1,3}$/.test(process.env.DAYS || '') ? Number(process.env.DAYS) : 21;
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');
const R = require('./retention-def');

async function api(pathname, body) {
  const r = await fetch(PH_API + pathname, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!r.ok) throw new Error(`PostHog ${pathname} answered ${r.status}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 200)}`);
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
// a section that must not stop the report (new events: a property that no event carries yet can fail a query)
async function section(title, head, query) {
  try { print(title, head, await hogql(query)); } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 300)}`); }
}
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const CTRY = "toString(properties.$geoip_country_code)";
const ANDROID_APP = "(toString(properties.source) = 'android' OR toString(properties.surface) = 'android_app')";
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const ANDROID_WEB = `(toString(properties.$os) = 'Android' AND NOT ${ANDROID_APP})`;
const OPEN = R.OPEN; // the one definition of an open (tools/retention-def.js)
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const P = (k) => `toString(properties.${k})`;
// app 0.50 and later (the version that added the personal step and the new events)
const V50 = (v) => `match(${v}, '^(0\\\\.[5-9][0-9]|[1-9])')`;
// app 0.52 and later (the card at the end of lesson 1 that opens the release calculator)
const V52 = (v) => `match(${v}, '^(0\\\\.(5[2-9]|[6-9][0-9])|[1-9])')`;
// app 0.53 and later (the version that added lesson_viewed, first_value_completed, tool_returned, partner_offer_seen...)
const V53 = (v) => `match(${v}, '^(0\\\\.(5[3-9]|[6-9][0-9])|[1-9])')`;

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Users check, last ${DAYS} days (Israel time). Now: ${now[0] && now[0][0]}`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());
  for (const l of R.LINES) console.log(l);

  // one-off (25.12, not for main): installs by kind, people from Israel
  const AND = `(toString(properties.$os) = 'Android' OR ${P('platform')} = 'android')`;
  const HOME = `(${AND} AND NOT ${ANDROID_APP} AND ((event = 'app_installed' AND ${P('method')} IN ('appinstalled', 'first_standalone_open')) OR ${P('surface')} IN ('android_pwa', 'pwa', 'android_home', 'home_screen') OR ${P('standalone')} = 'true'))`;
  const PER = `SELECT person_id, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0,
    countIf(${OPEN}) AS n, countIf(${IOS_APP}) > 0 AS ia, countIf(${ANDROID_APP}) > 0 AS aa, countIf(${AND}) > 0 AS an, countIf(${HOME}) > 0 AS hs,
    countIf(event = 'app_installed' AND ${AND} AND NOT ${ANDROID_APP}) > 0 AS inst
    FROM events WHERE ${SINCE} AND ${T} GROUP BY person_id HAVING n > 0`;
  const COLS = `count(), countIf(ia), countIf(an), countIf(hs), countIf(inst), countIf(aa), countIf(ia OR hs OR aa), countIf(NOT ia AND NOT hs AND NOT aa)`;
  const HEAD = ['people', 'iPhone app', 'any Android', 'Android home screen', 'Android app_installed event', 'Play app', 'any installed', 'browser only'];
  // one-off (29.12, not for main): who added the iPhone widget (app 1.0.2)
  const W = "event IN ('widget_added', 'widget_removed', 'widget_opened', 'widget_ask_shown', 'widget_ask_tapped', 'shortcut_opened')";
  const D0 = "toStartOfDay(toTimeZone(now(), 'Asia/Jerusalem'))";
  const V2 = `match(${P('native_version')}, '^1\\\\.(0\\\\.([2-9]|[1-9][0-9])|[1-9])')`;
  const X = `SELECT person_id AS pid, minIf(timestamp, ${OPEN}) AS t0, countIf(${OPEN}) AS n, countIf(${V2}) AS v2, max(${IOS_APP}) AS ia, countIf(event = 'widget_added') AS wa, countIf(event = 'widget_removed') AS wr, countIf(event = 'widget_opened') AS wo,
    countIf(event = 'widget_ask_shown') AS sh, countIf(event = 'widget_ask_tapped' AND ${P('action')} = 'how') AS how, countIf(event = 'widget_ask_tapped' AND ${P('action')} = 'later') AS lat, countIf(event = 'lesson_completed') AS l,
    argMaxIf(event, timestamp, event IN ('widget_added', 'widget_removed')) AS lastw, uniqIf(toDate(${IL}), ${OPEN}) AS days FROM events WHERE ${SINCE} AND ${T} GROUP BY person_id HAVING n > 0`;
  await section('READ TIME', ['Israel'], `SELECT formatDateTime(toTimeZone(now(), 'Asia/Jerusalem'), '%Y-%m-%d %H:%i')`);
  await section('people on 1.0.2', ['joined before today', 'people', 'finished 2+ lessons', 'widget ever added', 'removed ever', 'opened from widget', 'popup shown', 'tapped how', 'tapped later', 'added after popup shown'], `SELECT t0 < ${D0}, count(), countIf(l >= 2), countIf(wa > 0), countIf(wr > 0), countIf(wo > 0), countIf(sh > 0), countIf(how > 0), countIf(lat > 0), countIf(wa > 0 AND sh > 0) FROM (${X}) WHERE v2 > 0 AND ia GROUP BY 1`);
  await section('all widget events, team out', ['event', 'action/kinds', 'version', 'app version', 'people', 'events', 'first', 'last'], `SELECT event, concat(${P('action')}, ${P('kinds')}), ${P('native_version')}, ${P('app_version')}, uniq(person_id), count(), formatDateTime(toTimeZone(min(timestamp), 'Asia/Jerusalem'), '%d.%m %H:%i'), formatDateTime(toTimeZone(max(timestamp), 'Asia/Jerusalem'), '%d.%m %H:%i') FROM events WHERE ${W} AND ${T} AND ${SINCE} GROUP BY 1, 2, 3, 4 ORDER BY 1, 5 DESC`);
  await section('all widget events, everyone (team too)', ['event', 'people'], `SELECT event, uniq(person_id) FROM events WHERE ${W} AND ${SINCE} GROUP BY 1`);
})().catch((e) => { console.error(e.message); process.exit(1); });
