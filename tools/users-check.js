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
  // one-off (29.12, not for main): people whose picked reminder hour has passed today, and who came in after it
  await section('READ TIME', ['Israel'], `SELECT formatDateTime(toTimeZone(now(), 'Asia/Jerusalem'), '%Y-%m-%d %H:%i')`);
  const D0 = "toStartOfDay(toTimeZone(now(), 'Asia/Jerusalem'))";
  const PICK = "event IN ('time_pick_chosen', 'time_change_chosen')";
  const rows = await hogql(`SELECT p.op, p.h, p.m, p.ev, r.isOn, r.onHour, o.ia, o.c, o.d0 = toDate(${D0}) - 1, o.opens, o.any, o.taps, o.lessons FROM
    (SELECT person_id AS pid, argMax(${P('option')}, timestamp) AS op, argMax(${P('hour')}, timestamp) AS h, argMax(event, timestamp) AS ev,
      argMax(toHour(${IL}) * 60 + toMinute(${IL}) - toFloat(ifNull(nullIf(${P('sec')}, ''), '0')) / 60, timestamp) AS m
      FROM events WHERE ${PICK} AND ${SINCE} AND timestamp < ${D0} AND ${T} GROUP BY person_id) p
    LEFT JOIN (SELECT person_id AS pid, argMax(event, timestamp) = 'native_reminder_on' AS isOn, argMax(${P('hour')}, timestamp) AS onHour FROM events WHERE event IN ('native_reminder_on', 'native_reminder_off') AND ${SINCE} AND ${T} GROUP BY person_id) r ON p.pid = r.pid
    LEFT JOIN (SELECT person_id AS pid, max(${IOS_APP}) AS ia, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0,
      arrayStringConcat(groupUniqArrayIf(500)(toString(toHour(${IL}) * 60 + toMinute(${IL})), ${OPEN} AND timestamp >= ${D0}), ',') AS opens,
      arrayStringConcat(groupUniqArrayIf(1440)(toString(toHour(${IL}) * 60 + toMinute(${IL})), timestamp >= ${D0}), ',') AS any,
      arrayStringConcat(groupUniqArrayIf(100)(toString(toHour(${IL}) * 60 + toMinute(${IL})), event = 'push_clicked' AND timestamp >= ${D0}), ',') AS taps,
      arrayStringConcat(groupUniqArrayIf(100)(toString(toHour(${IL}) * 60 + toMinute(${IL})), event = 'lesson_completed' AND timestamp >= ${D0}), ',') AS lessons
      FROM events WHERE ${SINCE} AND ${T} GROUP BY person_id) o ON p.pid = o.pid LIMIT 5000`);
  const nm = (await hogql(`SELECT toHour(toTimeZone(now(), 'Asia/Jerusalem')) * 60 + toMinute(toTimeZone(now(), 'Asia/Jerusalem'))`))[0][0];
  const mins = (s) => String(s || '').split(',').filter(Boolean).map(Number);
  const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.round(m % 60)).padStart(2, '0');
  const ppl = rows.map(([op, h, m, ev, on, onHour, ia, c, y, opens, any, taps, lessons]) => {
    const fixed = { eve: 1200, noon: 780, morning: 480 }[op];
    const due = fixed != null ? fixed : op === 'same' ? Math.max(0, Math.min(1430, Math.round(m / 10) * 10) - 30) : h === '' || h === null ? null : Number(h) * 60;
    return { op, h: Number(h), due, ev, on: !!Number(on), ia: !!Number(ia), il: c === 'IL', y: !!Number(y), opens: mins(opens), any: mins(any), taps: mins(taps), lessons: mins(lessons) };
  });
  console.log(`\npeople with a pick before today: ${ppl.length}, reminder on ${ppl.filter((p) => p.on).length}, now ${hm(nm)}`);
  console.log('same: derived hour differs from the event hour: ' + ppl.filter((p) => p.op === 'same' && p.ev === 'time_pick_chosen' && Math.floor(p.due / 60) !== p.h).length + ' of ' + ppl.filter((p) => p.op === 'same').length);
  const table = (title, list, key) => {
    const g = {}; list.forEach((p) => { const k = key(p); (g[k] = g[k] || []).push(p); });
    print(title, ['due', 'people', 'learned before (no message)', 'got a message', 'of them opened before it', 'opened after it', 'any event after it', 'tapped it', 'lesson after it'], Object.keys(g).sort().map((k) => {
      const l = g[k], got = l.filter((p) => !p.lessons.some((x) => x < p.due));
      return [k, l.length, l.length - got.length, got.length, got.filter((p) => p.opens.some((x) => x < p.due)).length, got.filter((p) => p.opens.some((x) => x >= p.due)).length,
        got.filter((p) => p.any.some((x) => x >= p.due)).length, got.filter((p) => p.taps.some((x) => x >= p.due)).length, got.filter((p) => p.lessons.some((x) => x >= p.due)).length];
    }));
  };
  const act = ppl.filter((p) => p.on && p.ia && p.il && p.due !== null);
  table('iPhone IL, reminder on, by hour (all hours)', act, (p) => (p.due <= nm ? 'passed ' : 'later  ') + hm(Math.floor(p.due / 60) * 60));
  table('iPhone IL, reminder on, 14:00-15:59 by minute', act.filter((p) => p.due >= 840 && p.due < 960), (p) => hm(p.due) + ' ' + p.op);
  table('iPhone IL, reminder on, passed: total', act.filter((p) => p.due <= nm), () => 'all');
  table('iPhone IL, reminder on, passed: joined yesterday or before', act.filter((p) => p.due <= nm), (p) => (p.y ? 'joined 28.12' : 'older'));
  table('iPhone IL, reminder NOT on, picked 15:xx', ppl.filter((p) => !p.on && p.ia && p.il && p.due >= 900 && p.due < 960), () => 'off');
  await section('picked today: option x hour', ['option', 'hour', 'event', 'people'], `SELECT ${P('option')}, ${P('hour')}, event, uniq(person_id) FROM events WHERE ${PICK} AND timestamp >= ${D0} AND ${T} GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 60`);
})().catch((e) => { console.error(e.message); process.exit(1); });
