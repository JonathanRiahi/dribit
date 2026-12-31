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
  const D = (x) => `toDate(toTimeZone(${x}, 'Asia/Jerusalem'))`;
  const F = `SELECT person_id AS pid, min(timestamp) AS t0, ${D('min(timestamp)')} AS d0, argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id`;
  const E1 = `SELECT person_id AS pid2, timestamp AS ts, event AS ev FROM events WHERE (${OPEN} OR event IN ('lesson_completed', 'native_reminder_on')) AND ${SINCE} AND ${T}`;
  const PP = `SELECT f.pid AS pid, any(f.d0) AS d, minIf(e.ts, e.ev IN ('app_opened', 'day_started') AND ${D('e.ts')} = f.d0 + 1) AS back, countIf(e.ev IN ('app_opened', 'day_started') AND ${D('e.ts')} = f.d0 + 1) AS nb, countIf(e.ev = 'lesson_completed' AND ${D('e.ts')} = f.d0) AS l0, countIf(e.ev = 'lesson_completed' AND ${D('e.ts')} = f.d0 + 1) AS l1, countIf(e.ev = 'native_reminder_on' AND ${D('e.ts')} = f.d0) AS r0
    FROM (${F}) f JOIN (${E1}) e ON f.pid = e.pid2 WHERE f.c = 'IL' AND f.ia GROUP BY f.pid, f.d0`;
  const TODAY = D('now()');
  const CLK = "formatDateTime(toTimeZone(now(), 'Asia/Jerusalem'), '%H:%i')";
  const HM = (x) => `formatDateTime(toTimeZone(${x}, 'Asia/Jerusalem'), '%H:%i')`;
  const DT = (x) => `toDate(toTimeZone(${x}, 'Asia/Jerusalem'))`;
  await section('READ TIME', ['Israel'], `SELECT formatDateTime(toTimeZone(now(), 'Asia/Jerusalem'), '%Y-%m-%d %H:%i')`);
  await section('installs, people', ['country', ...HEAD], `SELECT if(c = 'IL', 'IL', 'other'), ${COLS} FROM (${PER}) GROUP BY 1`);
  await section('Android home screen, IL, by day', ['day', 'people'], `SELECT toDate(toTimeZone(h0, 'Asia/Jerusalem')) AS d, count() FROM (SELECT person_id, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, minIf(timestamp, ${HOME}) AS h0, countIf(${HOME}) AS nh, countIf(${OPEN}) AS n FROM events WHERE ${SINCE} AND ${T} GROUP BY person_id HAVING n > 0 AND nh > 0) WHERE c = 'IL' GROUP BY 1 ORDER BY 1 DESC LIMIT 4`);
  await section('iPhone app first opens by day since 29.12 14:00 (all countries)', ['day', 'people'], `SELECT ${DT('t0')} AS d, count() FROM (SELECT person_id, minIf(timestamp, ${OPEN}) AS t0, countIf(${OPEN}) AS n FROM events WHERE ${IOS_APP} AND ${SINCE} AND ${T} GROUP BY person_id HAVING n > 0) WHERE t0 >= toDateTime('2026-12-29 14:00:00', 'Asia/Jerusalem') GROUP BY d ORDER BY d`);
  const N = `SELECT f.pid AS pid, any(f.d0) AS d, any(f.t0) AS t0, any(f.ia) AS ia, minIf(e.ts, e.ev = 'lesson_completed') AS lt, minIf(e.ts, e.ev = 'native_reminder_on') AS rt, countIf(e.ev = 'lesson_completed' AND ${DT('e.ts')} = f.d0) AS l0, countIf(e.ev = 'lesson_started' AND ${DT('e.ts')} = f.d0) AS s0, countIf(e.ev = 'native_reminder_on' AND ${DT('e.ts')} = f.d0) AS r0 FROM (${F}) f JOIN (SELECT person_id AS pid2, timestamp AS ts, event AS ev FROM events WHERE (${OPEN} OR event IN ('lesson_completed', 'lesson_started', 'native_reminder_on')) AND ${SINCE} AND ${T}) e ON f.pid = e.pid2 WHERE f.c = 'IL' GROUP BY f.pid`;
  await section('new IL joiners up to this clock time, by day', ['day', 'iPhone', 'joined', 'started (day so far)', 'finished before this clock time', 'reminder on before this clock time'], `SELECT d, ia, count(), countIf(s0 > 0), countIf(l0 > 0 AND ${HM('lt')} <= ${CLK}), countIf(r0 > 0 AND ${HM('rt')} <= ${CLK}) FROM (${N}) WHERE d >= ${TODAY} - 2 AND ${HM('t0')} <= ${CLK} GROUP BY 1, 2 ORDER BY 1, 2`);
  const B = `SELECT person_id AS pid3, timestamp AS ts, event AS ev FROM events WHERE (${OPEN} OR event = 'lesson_completed') AND timestamp >= toDateTime('2026-12-28 00:00:00', 'Asia/Jerusalem') AND ${T}`;
  await section('returning IL people: day opened x joined, up to this clock time', ['day', 'joined', 'iPhone', 'people', 'finished a lesson'], `SELECT x, multiIf(d = x - 1, '1 day before', d = x - 2, '2 days before', 'older'), ia, count(), countIf(nl > 0) FROM (SELECT f.pid AS pid, any(f.d0) AS d, any(f.ia) AS ia, ${DT('b.ts')} AS x, countIf(b.ev != 'lesson_completed') AS no, countIf(b.ev = 'lesson_completed') AS nl FROM (${F}) f JOIN (${B}) b ON f.pid = b.pid3 WHERE f.c = 'IL' AND ${HM('b.ts')} <= ${CLK} AND ${DT('b.ts')} > f.d0 GROUP BY f.pid, x) WHERE no > 0 AND x >= ${TODAY} - 1 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`);
  await section('next-day return by joining day: whole day / before this clock time', ['joined', 'people', 'back whole next day', 'back before now-time', 'finished lesson day 0', 'of them back before now-time', 'of them back whole day', 'finished a lesson the next day'], `SELECT multiIf(d >= toDate('2026-12-28'), toString(d), '19.11-27.12') AS g, count(), countIf(nb > 0), countIf(nb > 0 AND ${HM('back')} <= ${CLK}), countIf(l0 > 0), countIf(l0 > 0 AND nb > 0 AND ${HM('back')} <= ${CLK}), countIf(l0 > 0 AND nb > 0), countIf(l1 > 0) FROM (${PP}) WHERE d >= toDate('2026-11-19') AND d < ${TODAY} GROUP BY g ORDER BY g`);
  await section('30.12 joiners by lesson and reminder', ['lesson day 0', 'reminder day 0', 'people', 'back today', 'finished a lesson today'], `SELECT l0 > 0, r0 > 0, count(), countIf(nb > 0), countIf(l1 > 0) FROM (${PP}) WHERE d = ${TODAY} - 1 GROUP BY 1, 2 ORDER BY 1, 2`);

  const A = `SELECT person_id AS pid4, ${DT('timestamp')} AS x, event AS ev, ${P('from')} AS fr, ${P('partner_id')} AS pt FROM events WHERE event IN ('grant_ask_shown', 'calculator_used', 'calculator_opened', 'native_reminder_on', 'partner_profile_viewed', 'partner_offer_seen', 'partner_offer_opened', 'partner_more_opened', 'partner_link_clicked', 'tool_opened', 'app_opened') AND timestamp >= toDateTime('2026-12-28 00:00:00', 'Asia/Jerusalem') AND ${HM('timestamp')} <= ${CLK} AND ${T}`;
  const U = (c) => `uniqIf(a.pid4, ${c})`;
  const CALC = `(a.ev = 'grant_ask_shown' OR (a.ev = 'calculator_used' AND a.fr != 'lesson'))`;
  await section('actions up to this clock time, iPhone IL', ['day', 'joined that day', 'people', 'opened grant calculator', 'calculated the grant', 'reminder on', 'offers card drawn', 'offer on screen', 'opened an offer', 'tapped a link', 'opened a tool'], `SELECT a.x AS x, f.d0 = a.x AS nw, uniq(a.pid4), ${U(`a.ev = 'calculator_opened' AND a.fr != 'lesson'`)}, ${U(CALC)}, ${U(`a.ev = 'native_reminder_on'`)}, ${U(`a.ev = 'partner_profile_viewed'`)}, ${U(`a.ev = 'partner_offer_seen'`)}, ${U(`a.ev IN ('partner_offer_opened', 'partner_more_opened')`)}, ${U(`a.ev = 'partner_link_clicked'`)}, ${U(`a.ev = 'tool_opened'`)} FROM (${A}) a JOIN (${F}) f ON a.pid4 = f.pid WHERE f.c = 'IL' AND f.ia GROUP BY x, nw ORDER BY x, nw`);
  await section('link taps since 28.12, by day, all people', ['day', 'partner', 'place', 'people'], `SELECT ${DT('timestamp')} AS d, ${P('partner_id')}, ${P('place')}, uniq(person_id) FROM events WHERE event = 'partner_link_clicked' AND timestamp >= toDateTime('2026-12-28 00:00:00', 'Asia/Jerusalem') AND ${T} GROUP BY 1, 2, 3 ORDER BY 1`);
  await section('today by hour, iPhone IL new', ['hour', 'people'], `SELECT formatDateTime(toTimeZone(t0, 'Asia/Jerusalem'), '%H') AS h, count() FROM (${F}) WHERE c = 'IL' AND ia AND d0 = ${TODAY} GROUP BY h ORDER BY h`);
})().catch((e) => { console.error(e.message); process.exit(1); });
