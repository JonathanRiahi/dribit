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

  const COH = `
    SELECT p.d0 AS d0, p.c AS c, p.ia AS ia, p.ds AS ds, p.v0 AS v0, coalesce(l.st, 0) AS st, coalesce(l.fin, 0) AS fin, coalesce(l.nfin, 0) AS nfin,
      coalesce(l.fl, toDate('1970-01-01')) = p.d0 AS fin0,
      multiIf(coalesce(a.ads, '') = 'true', 'apple_ads', coalesce(s.src, '') != '', s.src, '(before 0.50)') AS src,
      ${R.TODAY} AS td
    FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c,
        max(${IOS_APP}) AS ia, groupUniqArray(toDate(${IL})) AS ds, argMin(${P('app_version')}, timestamp) AS v0
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) p LEFT JOIN (
      SELECT person_id, countIf(event = 'lesson_started') > 0 AS st, countIf(event = 'lesson_completed') > 0 AS fin, countIf(event = 'lesson_completed') AS nfin,
        minIf(toDate(${IL}), event = 'lesson_completed') AS fl
      FROM events WHERE event IN ('lesson_started', 'lesson_completed') AND ${SINCE} AND ${T} GROUP BY person_id
    ) l ON p.person_id = l.person_id
    LEFT JOIN (
      SELECT person_id, argMin(${P('acquisition_source')}, timestamp) AS src
      FROM events WHERE ${SINCE} AND ${T} AND ${P('acquisition_source')} NOT IN ('', 'null') GROUP BY person_id
    ) s ON p.person_id = s.person_id
    LEFT JOIN (
      SELECT person_id, argMax(${P('apple_ads')}, timestamp) AS ads
      FROM events WHERE event = 'install_attribution' AND ${SINCE} AND ${T} GROUP BY person_id
    ) a ON p.person_id = a.person_id
    WHERE p.d0 >= toDate('2026-11-19')`;
  const SEG = `ARRAY JOIN arrayFilter(x -> x != '', ['1 IL all', if(c = 'IL' AND ia, '2 IL iPhone app', ''), if(c = 'IL' AND NOT ia, '3 IL web', ''), if(c != 'IL', '4 abroad', '')]) AS g`;

  const ILP = `person_id IN (SELECT person_id FROM (SELECT person_id, argMin(${CTRY}, timestamp) AS c FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id) WHERE c = 'IL')`;

  const D = `toDate(${IL})`;
  await section('SHARE LINK first opens', ['day', 'country', 'os', 'people', 'opened the calculator', 'got a result', 'started a lesson'], `
    SELECT d, c, os, count(), countIf(t), countIf(r), countIf(l) FROM (
      SELECT person_id, min(${D}) AS d, argMin(${CTRY}, timestamp) AS c, argMin(${P('$os')}, timestamp) AS os,
        countIf(event = 'tool_opened') > 0 AS t, countIf(event = 'tool_completed') > 0 AS r, countIf(event = 'lesson_started') > 0 AS l,
        countIf(event = 'first_open' AND (${P('source')} = 'share_left' OR ${P('ref')} LIKE '%share_left%' OR ${P('acquisition_detail')} LIKE '%share_left%')) > 0 AS sh
      FROM events WHERE timestamp >= toDateTime('2026-12-10 00:00:00', 'Asia/Jerusalem') AND ${T} GROUP BY person_id) WHERE sh GROUP BY d, c, os ORDER BY d, c`);
  await section('SHARE events any', ['event', 'from', 'il people', 'people', 'times'], `
    SELECT event, ${P('from')}, uniqIf(person_id, ${CTRY} = 'IL'), uniq(person_id), count() FROM events WHERE event LIKE '%share%' AND timestamp >= toDateTime('2026-12-10 00:00:00', 'Asia/Jerusalem') AND ${T} GROUP BY 1, 2 ORDER BY 1`);
  await section('RETURNERS, lessons since 23.12 10:47 (first open on an earlier day, a finished lesson on an earlier day)', ['unit 1', 'event', 'people', 'person-lessons'], `
    SELECT u, countIf(s), countIf(s AND f), uniqIf(person_id, s), uniqIf(person_id, s AND f) FROM (
      SELECT e.person_id AS person_id, ${P('lesson_id').replace('properties', 'e.properties')} AS l, l IN ('0.2', '2.1', '0.5', '0.3', '0.1', '0.4') AS u,
        countIf(e.event = 'lesson_started') > 0 AS s, countIf(e.event = 'lesson_completed') > 0 AS f
      FROM events e JOIN (SELECT person_id, minIf(${D}, ${OPEN}) AS d0, minIf(timestamp, event = 'lesson_completed') AS fl, countIf(event = 'lesson_completed') AS n FROM events
        WHERE (${OPEN} OR event = 'lesson_completed') AND ${SINCE} AND ${T} GROUP BY person_id HAVING n > 0) p ON e.person_id = p.person_id
      WHERE e.event IN ('lesson_started', 'lesson_completed') AND e.timestamp >= toDateTime('2026-12-23 10:47:00', 'Asia/Jerusalem') AND e.${ILP}
        AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) > p.d0 AND toDate(toTimeZone(p.fl, 'Asia/Jerusalem')) < toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem'))
      GROUP BY person_id, l) GROUP BY u`);
})().catch((e) => { console.error(e.message); process.exit(1); });
