/* Baseline check (18.12.2026, plan to 31.1 version 2). Two numbers written down before the January changes ship,
   so the reads on 19.1 and 30.1 have something to compare against. Counts only, team excluded (tools/team.js).
   1. D1 of the people who finished a lesson on their first day, iPhone App Store app, Israel. Base for the
      "נפתח מחר" card (ships 12.1, read 30.1).
   2. Return after 5 silent days: a "silent spell" = a person opened the app on day L and not on days L+1..L+5.
      Did they open again on days L+6..L+8 (the 3 days after the planned "we will stop reminding you" message)?
      Spells whose day L+6 is in December 2026. Base for "נפסיק להזכיר לך" (ships ~22.12, read 19.1).
   Definitions of an open and of day 0 come from tools/retention-def.js. */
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
async function section(title, head, query) {
  try { print(title, head, await hogql(query)); } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 300)}`); }
}
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const CTRY = 'toString(properties.$geoip_country_code)';
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const OPEN = R.OPEN;
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const TD = "toDate(toTimeZone(now(), 'Asia/Jerusalem'))";

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql("SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))");
  console.log(`Baseline check. Now: ${now[0] && now[0][0]}`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());

  // per person: day 0, country of the first open, the days they opened, iPhone app ever, reminder ever turned on
  const PEOPLE = `
    SELECT o.person_id AS person_id, o.d0 AS d0, o.c AS c, o.ds AS ds, o.ia AS ia, ${TD} AS td,
      coalesce(x.fin0, 0) AS fin0, coalesce(x.rem, 0) AS rem
    FROM (
      SELECT person_id, toDate(min(${IL})) AS d0, argMin(${CTRY}, timestamp) AS c,
        arraySort(groupUniqArray(toDate(${IL}))) AS ds, max(${IOS_APP}) AS ia
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) o LEFT JOIN (
      SELECT e.person_id AS person_id,
        countIf(e.event = 'lesson_completed' AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = f.d0) > 0 AS fin0,
        countIf(e.event IN ('push_subscribed', 'native_reminder_on')) > 0 AS rem
      FROM events e INNER JOIN (
        SELECT person_id, toDate(min(${IL})) AS d0 FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
      ) f ON e.person_id = f.person_id
      WHERE e.event IN ('lesson_completed', 'push_subscribed', 'native_reminder_on') AND ${SINCE} AND ${T}
      GROUP BY e.person_id
    ) x ON o.person_id = x.person_id
    WHERE o.c = 'IL' AND o.d0 >= toDate('2026-11-19')`;

  // 1. D1 of day-0 finishers
  await section('1. חזרה למחרת (D1) של מי שסיים שיעור ביום הראשון, אפליקציית האייפון, ישראל, לפי תקופת הפתיחה הראשונה',
    ['first open', 'new', 'finished a lesson on day 0', 'finish %', ...R.HEAD], `
    SELECT k, count(), countIf(fin0), ${R.pct('countIf(fin0)', 'count()')}, ${R.cols('d0f', 'ds', 'td')} FROM (
      SELECT *, if(fin0, d0, toDate('2100-01-01')) AS d0f,
        arrayJoin(['a 21.11 onward', if(d0 >= toDate('2026-12-03'), 'b 3.12 onward (0.50+)', ''), if(d0 >= toDate('2026-12-06'), 'c 6.12 onward (0.56+)', '')]) AS k
      FROM (${PEOPLE}) WHERE ia AND d0 >= toDate('2026-11-21')
    ) WHERE k != '' GROUP BY k ORDER BY k`);
  await section('1ב. אותו דבר לפי שבוע הפתיחה הראשונה (מסיימי יום 0 בלבד, אייפון, ישראל)',
    ['week starting', 'day-0 finishers', ...R.HEAD], `
    SELECT toString(toStartOfWeek(d0)), count(), ${R.cols()} FROM (${PEOPLE})
    WHERE ia AND fin0 AND d0 >= toDate('2026-11-21') GROUP BY 1 ORDER BY 1`);
  await section('1ג. מסיימי יום 0 באייפון לפי האם התזכורת הודלקה אי פעם',
    ['reminder ever on', 'day-0 finishers', ...R.HEAD], `
    SELECT rem, count(), ${R.cols()} FROM (${PEOPLE}) WHERE ia AND fin0 AND d0 >= toDate('2026-11-21') GROUP BY 1 ORDER BY 1`);

  // 2. silent spells: last open L, next open N (or none). A spell = no open on L+1..L+5. Day L+6 in December and
  //    L+8 already over (so the 3-day window is complete).
  const SPELLS = `
    SELECT person_id, ia, rem, d0, L, N, L = d0 AS after_day0 FROM (
      SELECT person_id, ia, rem, d0, ds, td, ds[i] AS L, if(i < length(ds), ds[i + 1], toDate('2100-01-01')) AS N
      FROM (${PEOPLE}) ARRAY JOIN arrayEnumerate(ds) AS i
    ) WHERE dateDiff('day', L, N) >= 6
      AND addDays(L, 6) >= toDate('2026-12-01') AND addDays(L, 8) <= addDays(td, -1)`;
  const SPELL_COLS = `count(), uniq(person_id),
    countIf(N <= addDays(L, 8)), ${R.pct('countIf(N <= addDays(L, 8))', 'count()')},
    countIf(N > addDays(L, 8) AND N < toDate('2100-01-01')), countIf(N = toDate('2100-01-01'))`;
  const SPELL_HEAD = ['spells', 'people', 'back on days 6-8', 'back 6-8 %', 'back later', 'not back yet'];
  await section('2. חזרה אחרי 5 ימים בלי כניסה (חדשים מישראל מאז 19.11, יום L+6 בדצמבר): כל האנשים, לפי פלטפורמה ותזכורת',
    ['platform', 'reminder ever on', ...SPELL_HEAD], `
    SELECT if(ia, 'iPhone app', 'web/Android'), rem, ${SPELL_COLS} FROM (${SPELLS}) GROUP BY 1, 2 ORDER BY 1, 2`);
  await section('2ב. אותו דבר, אייפון בלבד, לפי האם השקט התחיל ביום הראשון (אחרי יום 0) או אחרי יום מאוחר יותר',
    ['silence started after', 'reminder ever on', ...SPELL_HEAD], `
    SELECT if(after_day0, 'day 0', 'a later day'), rem, ${SPELL_COLS} FROM (${SPELLS}) WHERE ia GROUP BY 1, 2 ORDER BY 1, 2`);
  await section('2ג. כמה אנשים מישראל, שהתזכורת שלהם הודלקה, נכנסו עכשיו לשקט של 5 ימים ויותר (יקבלו את ההודעה ביום הראשון שלה)',
    ['platform', 'people silent 5+ days now', 'of them silent 6-30 days'], `
    SELECT if(ia, 'iPhone app', 'web/Android'), count(), countIf(dateDiff('day', ds[length(ds)], td) <= 30)
    FROM (${PEOPLE}) WHERE rem AND dateDiff('day', ds[length(ds)], td) >= 6 GROUP BY 1 ORDER BY 1`);
})().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
