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

  // one-off (21.12, not for main): how many people ever reached a streak of 2+ days
  const ST = `
    SELECT p.person_id AS pid, p.d0 AS d0, p.ia AS ia, p.lastd AS lastd, greatest(ifNull(s.best, 0), ifNull(o.best, 0)) AS best, ifNull(o.cur, 0) AS cur FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia,
        max(toDate(${IL})) AS lastd
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) p LEFT JOIN (
      SELECT person_id, max(greatest(toInt64OrZero(${P('streak')}), toInt64OrZero(${P('best_streak')}))) AS best FROM events
      WHERE event = 'streak_extended' AND ${SINCE} AND ${T} GROUP BY person_id
    ) s ON p.person_id = s.person_id LEFT JOIN (
      SELECT person_id, max(toInt64OrZero(${P('streak')})) AS best, argMax(toInt64OrZero(${P('streak')}), timestamp) AS cur FROM events
      WHERE event = 'app_opened' AND ${SINCE} AND ${T} GROUP BY person_id
    ) o ON p.person_id = o.person_id
    WHERE p.c = 'IL' AND p.d0 >= toDate('2026-11-21')`;
  const HEAD = ['people', 'best 0', 'best 1', 'best 2+', 'best 3+', 'best 7+', 'opened in last 7 days', 'of them streak now 2+'];
  const COLS = `count(), countIf(best = 0), countIf(best = 1), countIf(best >= 2), countIf(best >= 3), countIf(best >= 7),
      countIf(lastd >= today() - 7), countIf(lastd >= today() - 7 AND cur >= 2)`;
  await section('streak since 21.11, new IL, iPhone app', HEAD, `SELECT ${COLS} FROM (${ST}) WHERE ia`);
  await section('streak since 21.11, new IL, web/Android', HEAD, `SELECT ${COLS} FROM (${ST}) WHERE NOT ia`);
  await section('streak since 21.11, new IL, iPhone, by first-day week', ['week', ...HEAD], `SELECT toStartOfWeek(d0, 0), ${COLS} FROM (${ST}) WHERE ia GROUP BY 1 ORDER BY 1`);
})().catch((e) => { console.error(e.message); process.exit(1); });
