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
  // one-off (29.12, not for main): downloads so far, and who runs iOS 1.0.2 (App Store since 29.12 01:23)
  const REL = "toDateTime('2026-12-29 01:23:00', 'Asia/Jerusalem')";
  await section('READ TIME', ['Israel'], `SELECT formatDateTime(toTimeZone(now(), 'Asia/Jerusalem'), '%Y-%m-%d %H:%i')`);
  await section('installs, people', ['country', ...HEAD], `SELECT if(c = 'IL', 'IL', 'other'), ${COLS} FROM (${PER}) GROUP BY 1`);
  await section('Android home screen, IL, by day of the first home-screen event', ['day', 'people'], `SELECT toDate(toTimeZone(h0, 'Asia/Jerusalem')) AS d, count() FROM (SELECT person_id, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, minIf(timestamp, ${HOME}) AS h0, countIf(${HOME}) AS nh, countIf(${OPEN}) AS n FROM events WHERE ${SINCE} AND ${T} GROUP BY person_id HAVING n > 0 AND nh > 0) WHERE c = 'IL' GROUP BY d ORDER BY d DESC LIMIT 5`);
  const I = `SELECT person_id AS pid, minIf(timestamp, ${OPEN}) AS t0, countIf(${OPEN}) AS n, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c,
    countIf(timestamp >= ${REL} AND ${OPEN}) AS nr, argMinIf(${P('native_version')}, timestamp, ${P('native_version')} != '') AS v0, argMaxIf(${P('native_version')}, timestamp, ${P('native_version')} != '') AS v1, countIf(${P('native_version')} = '1.0.2' AND timestamp >= ${REL}) AS n102, minIf(timestamp, ${P('native_version')} = '1.0.2') AS t102
    FROM events WHERE ${IOS_APP} AND ${SINCE} AND ${T} GROUP BY person_id HAVING n > 0`;
  await section('iPhone app, first opens by Israel hour since 28.12 17:00 (all countries)', ['hour', 'people'], `SELECT formatDateTime(toStartOfHour(toTimeZone(t0, 'Asia/Jerusalem')), '%d.%m %H'), count() FROM (${I}) WHERE t0 >= toDateTime('2026-12-28 17:00:00', 'Asia/Jerusalem') GROUP BY 1 ORDER BY 1`);
  await section('iPhone app, opened since 1.0.2 came out', ['joined after the release', 'first version', 'version now', 'people', 'IL'], `SELECT t0 >= ${REL}, v0, v1, count(), countIf(c = 'IL') FROM (${I}) WHERE nr > 0 GROUP BY 1, 2, 3 ORDER BY 1, 4 DESC`);
  await section('iPhone app, everyone ever: version last seen', ['version', 'people', 'opened since the release'], `SELECT v1, count(), countIf(nr > 0) FROM (${I}) GROUP BY 1 ORDER BY 2 DESC`);
  await section('new after the release, by hour and version', ['hour', '1.0.2', 'older'], `SELECT toHour(toTimeZone(t0, 'Asia/Jerusalem')), countIf(v0 = '1.0.2'), countIf(v0 != '1.0.2') FROM (${I}) WHERE t0 >= ${REL} GROUP BY 1 ORDER BY 1`);
  await section('events since the release carrying a native version', ['with', 'without'], `SELECT countIf(${P('native_version')} != ''), countIf(${P('native_version')} = '') FROM events WHERE ${IOS_APP} AND ${OPEN} AND timestamp >= ${REL} AND ${T}`);
  await section('new today on the iPhone app', ['country', 'people', 'started a lesson', 'finished a lesson', 'reminder on'], `SELECT if(c = 'IL', 'IL', 'other'), count(), countIf(s > 0), countIf(l > 0), countIf(r > 0) FROM (SELECT person_id, minIf(timestamp, ${OPEN}) AS t0, countIf(${OPEN}) AS n, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, countIf(event = 'lesson_started') AS s, countIf(event = 'lesson_completed') AS l, countIf(event = 'native_reminder_on') AS r FROM events WHERE ${IOS_APP} AND ${SINCE} AND ${T} GROUP BY person_id HAVING n > 0) WHERE t0 >= toDateTime('2026-12-29 00:00:00', 'Asia/Jerusalem') GROUP BY 1`);
})().catch((e) => { console.error(e.message); process.exit(1); });
