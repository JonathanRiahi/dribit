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
// the goal id of the personal step: PostHog answers null for properties.goal although the events carry it (28.12), so it
// is read from the event's JSON
const GOAL = "JSONExtractString(toString(properties), 'goal')";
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

  // per person: first open, country of first open, which surfaces they ever used
  const PER = `
    SELECT person_id, min(timestamp) AS t0, argMin(${CTRY}, timestamp) AS c,
      max(${ANDROID_APP}) AS aa, max(${IOS_APP}) AS ia, max(${ANDROID_WEB}) AS aw,
      uniq(toDate(${IL})) AS days
    FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id`;
  const LESSON = `
    SELECT person_id, countIf(event = 'lesson_started') > 0 AS st, countIf(event = 'lesson_completed') > 0 AS fin
    FROM events WHERE event IN ('lesson_started', 'lesson_completed') AND ${SINCE} AND ${T} GROUP BY person_id`;

  print('סה"כ מאז 1.10 (אנשים שפתחו את האפליקציה)', ['group', 'people', 'IL', 'abroad', 'started a lesson', 'finished 1+ lesson', 'active 2+ days'], await hogql(`
    SELECT g, count(), countIf(c = 'IL'), countIf(c != 'IL'), countIf(st), countIf(fin), countIf(days >= 2) FROM (
      SELECT p.*, coalesce(l.st, 0) AS st, coalesce(l.fin, 0) AS fin FROM (${PER}) p LEFT JOIN (${LESSON}) l ON p.person_id = l.person_id
    ) ARRAY JOIN arrayFilter(x -> x != '', ['all', if(aa, 'android app (TWA)', ''), if(aw, 'android web browser', ''), if(ia, 'iPhone App Store app', '')]) AS g
    GROUP BY g ORDER BY count() DESC`));

  print('אנדרואיד: אנשים חדשים באפליקציה (TWA) לפי שבוע', ['week from', 'new android app people', 'IL'], await hogql(`
    SELECT toStartOfWeek(toTimeZone(t, 'Asia/Jerusalem'), 1) AS w, count(), countIf(c = 'IL') FROM (
      SELECT person_id, min(timestamp) AS t, argMin(${CTRY}, timestamp) AS c FROM events
      WHERE ${OPEN} AND ${SINCE} AND ${T} AND ${ANDROID_APP} GROUP BY person_id
    ) GROUP BY w ORDER BY w`));

  print(`לפי יום (${DAYS} ימים אחרונים)`, ['day', 'people opened', 'IL', 'new', 'new IL', 'returning', 'android app', 'android web', 'iPhone app', 'finished a lesson'], await hogql(`
    SELECT x.d, x.a, x.ai, coalesce(n.n, 0), coalesce(n.ni, 0), x.a - coalesce(n.n, 0), x.aa, x.aw, x.ia, coalesce(f.f, 0) FROM
      (SELECT toDate(${IL}) AS d, uniq(person_id) AS a, uniqIf(person_id, ${CTRY} = 'IL') AS ai,
          uniqIf(person_id, ${ANDROID_APP}) AS aa, uniqIf(person_id, ${ANDROID_WEB}) AS aw, uniqIf(person_id, ${IOS_APP}) AS ia
        FROM events WHERE ${OPEN} AND timestamp >= now() - INTERVAL ${DAYS + 1} DAY AND ${T} GROUP BY d) x
    LEFT JOIN
      (SELECT toDate(toTimeZone(t0, 'Asia/Jerusalem')) AS d, count() AS n, countIf(c = 'IL') AS ni FROM (${PER}) GROUP BY d) n ON x.d = n.d
    LEFT JOIN
      (SELECT toDate(${IL}) AS d, uniq(person_id) AS f FROM events
        WHERE event = 'lesson_completed' AND timestamp >= now() - INTERVAL ${DAYS + 1} DAY AND ${T} GROUP BY d) f ON x.d = f.d
    WHERE x.d >= toDate(toTimeZone(now(), 'Asia/Jerusalem')) - ${DAYS}
    ORDER BY x.d`));


  print('לפי שעה: היום ואתמול (ישראל)', ['day', 'hour', 'people opened', 'IL', 'new', 'new IL', 'new iPhone app', 'new android web', 'new other', 'started a lesson (new)', 'finished a lesson (new)'], await hogql(`
    SELECT toDate(toTimeZone(p.t0, 'Asia/Jerusalem')) AS d, toHour(toTimeZone(p.t0, 'Asia/Jerusalem')) AS h, 0, 0, count(), countIf(p.c = 'IL'),
      countIf(p.ia), countIf(p.aw AND NOT p.ia), countIf(NOT p.ia AND NOT p.aw), countIf(coalesce(l.st, 0)), countIf(coalesce(l.fin, 0))
    FROM (${PER}) p LEFT JOIN (${LESSON}) l ON p.person_id = l.person_id
    WHERE toDate(toTimeZone(p.t0, 'Asia/Jerusalem')) >= toDate(toTimeZone(now(), 'Asia/Jerusalem')) - 1
    GROUP BY d, h ORDER BY d, h`));

  print('אנשים שפתחו לפי שעה: היום ואתמול', ['day', 'hour', 'people opened', 'IL', 'iPhone app'], await hogql(`
    SELECT toDate(${IL}) AS d, toHour(${IL}) AS h, uniq(person_id), uniqIf(person_id, ${CTRY} = 'IL'), uniqIf(person_id, ${IOS_APP})
    FROM events WHERE ${OPEN} AND timestamp >= now() - INTERVAL 2 DAY AND ${T}
      AND toDate(${IL}) >= toDate(toTimeZone(now(), 'Asia/Jerusalem')) - 1
    GROUP BY d, h ORDER BY d, h`));


  // yesterday and today, one row per group: new (first open that day) vs returning (first open earlier)
  for (const [label, off] of [['אתמול', 1], ['היום עד עכשיו', 0]]) {
    print(`${label} (ישראל): חדשים מול חוזרים`, ['group', 'people', 'IL', 'iPhone app', 'android web', 'started a lesson that day', 'finished a lesson that day', 'iPhone app finished a lesson that day'], await hogql(`
      SELECT if(toDate(toTimeZone(p.t0, 'Asia/Jerusalem')) = y.d, 'new', 'returning') AS g, count(), countIf(a.c = 'IL'), countIf(a.ia), countIf(a.aw AND NOT a.ia),
        countIf(a.st), countIf(a.fin), countIf(a.ia AND a.fin)
      FROM (
        SELECT person_id, argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia, max(${ANDROID_WEB}) AS aw,
          countIf(event = 'lesson_started') > 0 AS st, countIf(event = 'lesson_completed') > 0 AS fin
        FROM events WHERE timestamp >= now() - INTERVAL 3 DAY AND ${T}
          AND toDate(${IL}) = toDate(toTimeZone(now(), 'Asia/Jerusalem')) - ${off}
          AND event IN ('app_opened', 'day_started', 'lesson_started', 'lesson_completed')
        GROUP BY person_id HAVING countIf(${OPEN}) > 0
      ) a JOIN (${PER}) p ON a.person_id = p.person_id
      CROSS JOIN (SELECT toDate(toTimeZone(now(), 'Asia/Jerusalem')) - ${off} AS d) y
      GROUP BY g ORDER BY g`));
  }

  print('אנשים פעילים בטווח', ['window', 'people', 'IL', 'android app', 'iPhone app'], await hogql(`
    SELECT w, uniq(person_id), uniqIf(person_id, c = 'IL'), uniqIf(person_id, aa), uniqIf(person_id, ia) FROM (
      SELECT person_id, ${CTRY} AS c, ${ANDROID_APP} AS aa, ${IOS_APP} AS ia, timestamp AS ts FROM events
      WHERE ${OPEN} AND timestamp >= now() - INTERVAL 30 DAY AND ${T}
    ) ARRAY JOIN arrayFilter(x -> x != '', ['30 days', if(ts >= now() - INTERVAL 7 DAY, '7 days', '')]) AS w
    GROUP BY w ORDER BY w`));

  // cohorts since the App Store launch (19.11): people whose first open is on or after 19.11, by period and segment
  // v0 = the app version of the first open; src = where the person came from (acquisition_source, 0.50+; someone from
  // before gets what the app could still tell when they next opened it, or '(before 0.50)')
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
  await section('המדד הרשמי. מאז 19.11: אנשים חדשים לפי תקופה וקבוצה (activation = סיימו שיעור ביום הראשון)',
    ['period', 'segment', 'new', 'started a lesson', 'finished 1+', 'activation (lesson on day 0)', 'finished 3+', 'active 2+ days', ...R.HEAD], `
    SELECT b, g, count(), countIf(st), countIf(fin), countIf(fin0), countIf(nfin >= 3), countIf(length(ds) >= 2), ${R.cols()}
    FROM (
      SELECT *, g FROM (${COH}) ${SEG}
      WHERE g != '1 IL all' OR c = 'IL'
    ) ARRAY JOIN arrayFilter(x -> x != '', ['1 all 19.11+', if(d0 >= toDate('2026-11-21'), '2 month goal 21.11+', ''),
        if(d0 <= toDate('2026-11-25'), '3 week 19-25.11', ''), if(d0 >= toDate('2026-11-26') AND d0 <= toDate('2026-12-02'), '4 week 26.11-2.12', ''),
        if(d0 >= toDate('2026-12-03'), '5 from 3.12 (reminder ask after lesson 1)', ''), if(${V50('v0')}, '6 first open on app 0.50+', '')]) AS b
    GROUP BY b, g ORDER BY b, g`);

  await section('מאיפה הגיעו (acquisition_source), חדשים מישראל מאז 19.11. (before 0.50) = עוד לא פתחו את האפליקציה בגרסה 0.50 ומעלה',
    ['source', 'new', 'started a lesson', 'finished 1+', 'activation (lesson on day 0)', 'finished 3+', ...R.HEAD], `
    SELECT src, count(), countIf(st), countIf(fin), countIf(fin0), countIf(nfin >= 3), ${R.cols()}
    FROM (${COH}) WHERE c = 'IL' GROUP BY src ORDER BY count() DESC`);

  print('מאז 19.11: חדשים מישראל לפי יום ראשון (כמה התחילו, סיימו, חזרו למחרת)', ['first day', 'new IL', 'iPhone app', 'started', 'finished 1+', 'came back next day', 'active 2+ days',
      'iPhone started', 'iPhone finished 1+', 'iPhone came back next day', 'iPhone finished lesson on day 0', 'of them came back next day'], await hogql(`
    SELECT d0, count(), countIf(ia), countIf(st), countIf(fin), countIf(has(ds, addDays(d0, 1))), countIf(length(ds) >= 2),
      countIf(ia AND st), countIf(ia AND fin), countIf(ia AND has(ds, addDays(d0, 1))),
      countIf(ia AND fin0), countIf(ia AND fin0 AND has(ds, addDays(d0, 1)))
    FROM (${COH}) WHERE c = 'IL' GROUP BY d0 ORDER BY d0`));

  // ---------- 28.12 (Jonathan): people who came back in the first week, but not the next day ----------
  // Only opens the app already sends, so past weeks are here too. The weeks are the rows of the gate board in the
  // experiments sheet: Thursday to Wednesday since 19.11, and Sunday to Saturday from 20.12 (the meeting week; the two
  // overlap, never add them). lesson = finished a lesson on one of those later days, not only opened the app.
  const LATER = `
    SELECT co.d0 AS d0, co.ia AS ia, co.ds AS ds, co.td AS td, le.lds AS lds FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia,
        groupUniqArray(toDate(${IL})) AS ds, ${R.TODAY} AS td FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) co LEFT JOIN (
      SELECT person_id, groupUniqArray(toDate(${IL})) AS lds FROM events WHERE event = 'lesson_completed' AND ${SINCE} AND ${T} GROUP BY person_id
    ) le ON co.person_id = le.person_id WHERE co.c = 'IL' AND co.d0 >= toDate('2026-11-19')`;
  const E7 = `countIf(${R.can7('d0', 'td')})`, LT = R.later('d0', 'ds', 'td'), RD = R.returnDays('d0', 'ds');
  const laterRows = (by, where) => hogql(`
    SELECT b, g, count(), ${E7}, countIf(${R.can7('d0', 'td')} AND ${R.d1('d0', 'ds', 'td')}), countIf(${LT}), ${R.pct(`countIf(${LT})`, E7)},
      countIf(${LT} AND arrayExists(x -> x >= addDays(d0, 2) AND x <= addDays(d0, 7), lds)), countIf(${R.w1('d0', 'ds', 'td')}), ${R.pct(`countIf(${R.w1('d0', 'ds', 'td')})`, E7)},
      countIf(${R.can7('d0', 'td')} AND ${RD} >= 2), countIf(${LT} AND ${RD} >= 2),
      countIf(NOT ${R.can7('d0', 'td')} AND ${R.can1('d0', 'td')} AND NOT has(ds, addDays(d0, 1)) AND ${RD} >= 1)
    FROM (
      SELECT d0, ds, td, lds, ia, b FROM (SELECT d0, ds, td, lds, ia FROM (${LATER}) WHERE ${where}) ARRAY JOIN ${by} AS b
    ) ARRAY JOIN arrayFilter(x -> x != '', ['1 IL all', if(ia, '2 iPhone app', '')]) AS g GROUP BY b, g ORDER BY g, b`);
  try {
    print('חזרו בשבוע הראשון, אבל לא למחרת (ימים 2 עד 7). חדשים מישראל, רק מי שהשבוע הראשון שלו כבר נגמר',
      ['joined', 'segment', 'new', 'first week over', 'back the next day', 'NOT the next day, back on days 2-7', '%', 'of them finished a lesson on days 2-7', 'back at all in week 1', '%',
        'back on 2+ days of the week', 'of the days 2-7 people: on 2+ days', 'first week not over yet: already back, not the next day'],
      [].concat(await laterRows("['0 all since 19.11', concat('1 Thu-Wed ', toString(addDays(toDate('2026-11-19'), 7 * intDiv(dateDiff('day', toDate('2026-11-19'), d0), 7))))]", '1 = 1'),
        await laterRows("[concat('2 Sun-Sat ', toString(addDays(toDate('2026-12-20'), 7 * intDiv(dateDiff('day', toDate('2026-12-20'), d0), 7))))]", "d0 >= toDate('2026-12-20')")));
  } catch (e) { console.log(`\n=== חזרו בשבוע הראשון, אבל לא למחרת === FAILED: ${String(e.message || e).slice(0, 300)}`); }

  // ---------- 0.50: the new events ----------
  const SINCE19 = "timestamp >= toDateTime('2026-11-19 00:00:00', 'Asia/Jerusalem')";
  const ILP = `person_id IN (SELECT person_id FROM (SELECT person_id, argMin(${CTRY}, timestamp) AS c FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id) WHERE c = 'IL')`;

  // the reminder ask: who saw it, who tapped "on", and how it ended. The old events (since 19.11) and the new single
  // one (reminder_ask_result, 0.50+)
  await section('בקשת התזכורת מאז 19.11 (אנשים מישראל): הוצגה, לחצו להדליק, ומה יצא',
    ['where it was shown', 'saw the ask', 'tapped to turn on', 'reminder on', 'the phone refused', 'tapped "not now"', '% on of those who saw'], `
    SELECT pl, count(), countIf(asked), countIf(ison), countIf(denied AND NOT ison), countIf(declined AND NOT ison), ${R.pct('countIf(ison)', 'count()')} FROM (
      SELECT person_id, argMin(if(${P('placement')} IN ('', 'null'), 'home popup', ${P('placement')}), timestamp) AS pl, 1 AS shown
      FROM events WHERE event = 'push_popup_shown' AND ${SINCE19} AND ${T} AND ${ILP} GROUP BY person_id
    ) s LEFT JOIN (
      SELECT person_id, countIf(event = 'push_asked') > 0 AS asked, countIf(event IN ('push_subscribed', 'native_reminder_on')) > 0 AS ison,
        countIf(event = 'push_denied') > 0 AS denied, countIf(event = 'push_declined') > 0 AS declined
      FROM events WHERE event IN ('push_asked', 'push_subscribed', 'native_reminder_on', 'push_denied', 'push_declined') AND ${SINCE19} AND ${T} GROUP BY person_id
    ) r ON s.person_id = r.person_id
    GROUP BY pl ORDER BY count() DESC`);
  await section('בקשת התזכורת מגרסה 0.50: איך כל בקשה נגמרה (reminder_ask_result)',
    ['asked from', 'result', 'with a goal for tomorrow', 'times', 'people'], `
    SELECT ${P('from')}, ${P('result')}, ${P('goal_set')}, count(), uniq(person_id)
    FROM events WHERE event = 'reminder_ask_result' AND ${SINCE19} AND ${T} AND ${ILP} GROUP BY 1, 2, 3 ORDER BY 4 DESC`);

  // a lesson left in the middle. Someone who leaves and never opens the app again sends nothing, so this reads the last
  // step each person saw in a lesson they started and did not finish (works for every version since 0.41).
  const LEFT = `
    SELECT person_id, lid, maxIf(si, ev = 'step_viewed') AS last_step, maxIf(sc, ev = 'step_viewed') AS steps,
      argMaxIf(sk, si, ev = 'step_viewed') AS kind, argMaxIf(sid, si, ev = 'step_viewed') AS what
    FROM (
      SELECT person_id, event AS ev, ${P('lesson_id')} AS lid, toInt(properties.step_index) AS si, toInt(properties.step_count) AS sc, ${P('step_kind')} AS sk,
        if(${P('step_kind')} = 'question', ${P('question_id')}, ${P('screen_id')}) AS sid
      FROM events WHERE ((event = 'step_viewed' AND ${P('mode')} = 'lesson') OR event = 'lesson_completed') AND ${SINCE19} AND ${T} AND ${ILP}
    ) GROUP BY person_id, lid
    HAVING countIf(ev = 'step_viewed') > 0 AND countIf(ev = 'lesson_completed') = 0`;
  await section('שיעורים שננטשו באמצע מאז 19.11 (אנשים מישראל שהתחילו שיעור ולא סיימו אותו), לפי שיעור',
    ['lesson', 'started and did not finish', 'left on screens 1-2', 'left before the middle', 'left after the middle', 'median % of the lesson seen'], `
    SELECT lid, count(), countIf(last_step <= 1), countIf(last_step > 1 AND last_step * 2 < steps), countIf(last_step * 2 >= steps),
      round(median(100 * (last_step + 1) / greatest(steps, 1)))
    FROM (${LEFT}) GROUP BY lid ORDER BY count() DESC LIMIT 12`);
  await section('שיעור 1 (0.2): באיזה מסך עצרו מי שלא סיים (מאז 19.11, ישראל). המסך הראשון = 1',
    ['stopped on screen', 'of', 'kind', 'card or question', 'people'], `
    SELECT last_step + 1, max(steps), any(kind), any(what), count() FROM (${LEFT}) WHERE lid = '0.2' GROUP BY last_step ORDER BY last_step`);
  await section('lesson_abandoned מגרסה 0.50 (נשלח כשיוצאים בכפתור, או בפתיחה הבאה אם שיעור נשאר פתוח)',
    ['lesson', 'reason', 'stopped on a', 'times', 'people', 'median % seen', 'came back the same day'], `
    SELECT ${P('lesson_id')}, ${P('reason')}, ${P('step_kind')}, count(), uniq(person_id), round(median(toInt(properties.pct))), countIf(${P('same_day')} = 'true')
    FROM events WHERE event = 'lesson_abandoned' AND ${SINCE19} AND ${T} AND ${ILP} GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 30`);

  // the battery: who it stopped. energy_depleted = a lesson used the last bar; energy_empty_seen = the empty card on
  // home; lesson_blocked_by_energy = a lesson card opened with a timer instead of the start button (0.50+).
  // Before 0.50 only lesson_completed with energy_left 0 tells that a battery ran out.
  await section('סוללה: את מי היא עצרה (ישראל, מאז 19.11)',
    ['what happened', 'times', 'people', 'first day', 'last day'], `
    SELECT k, count(), uniq(person_id), toString(min(toDate(${IL}))), toString(max(toDate(${IL}))) FROM (
      SELECT person_id, timestamp, multiIf(event = 'lesson_completed', '1 a lesson used the last bar (all versions)', event = 'energy_depleted', '2 energy_depleted (0.50+)',
        event = 'energy_empty_seen', '3 saw the empty card on home (0.50+)', event = 'lesson_blocked_by_energy', concat('4 lesson blocked: ', ${P('place')}, ' (0.50+)'),
        '5 the "battery is empty" sheet (energy_empty)') AS k
      FROM events WHERE ${SINCE19} AND ${T} AND ${ILP} AND (event IN ('energy_depleted', 'energy_empty_seen', 'lesson_blocked_by_energy', 'energy_empty')
        OR (event = 'lesson_completed' AND ${P('energy_free')} = 'false' AND ${P('energy_left')} = '0'))
    ) GROUP BY k ORDER BY k`);

  // the personal step at the end of lesson 1 (0.50): the funnel, and whether those who set a goal came back
  const PA = `
    SELECT p.person_id AS person_id, p.d0 AS d0, p.ds AS ds, ${R.TODAY} AS td, coalesce(e.shown, 0) AS shown, coalesce(e.ans, 0) AS ans, coalesce(e.done, 0) AS done,
      coalesce(e.skip, 0) AS skip, coalesce(e.gshown, 0) AS gshown, coalesce(e.gcheck, 0) AS gcheck, coalesce(e.gok, 0) AS gok, coalesce(e.again, 0) AS again,
      coalesce(e.goal, '') AS goal, coalesce(e.fin, 0) AS fin
    FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c, groupUniqArray(toDate(${IL})) AS ds,
        argMin(${P('app_version')}, timestamp) AS v0
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) p LEFT JOIN (
      SELECT person_id, countIf(event = 'practical_action_shown') > 0 AS shown, countIf(event = 'practical_action_answered') > 0 AS ans,
        countIf(event = 'practical_action_completed') > 0 AS done, countIf(event = 'practical_action_skipped') > 0 AS skip,
        countIf(event = 'practical_goal_shown') > 0 AS gshown, countIf(event = 'practical_goal_checked') > 0 AS gcheck,
        countIf(event = 'practical_goal_checked' AND ${P('ok')} = 'true') > 0 AS gok, countIf(event = 'practical_goal_again') > 0 AS again,
        argMaxIf(${GOAL}, timestamp, event = 'practical_action_completed') AS goal, countIf(event = 'lesson_completed') > 0 AS fin
      FROM events WHERE ${SINCE19} AND ${T} AND event IN ('lesson_completed', 'practical_action_shown', 'practical_action_answered', 'practical_action_completed',
        'practical_action_skipped', 'practical_goal_shown', 'practical_goal_checked', 'practical_goal_again') GROUP BY person_id
    ) e ON p.person_id = e.person_id
    WHERE p.c = 'IL' AND ${V50('p.v0')}`;
  await section('הצעד האישי בסוף שיעור 1 (חדשים מישראל שפתחו לראשונה בגרסה 0.50+): המשפך',
    ['new on 0.50+', 'finished a lesson', 'saw the step', 'tapped an amount', 'set a goal for tomorrow', 'skipped', 'saw the goal card on a later day', 'answered how it went', 'said they met it', 'set the goal again'], `
    SELECT count(), countIf(fin), countIf(shown), countIf(ans), countIf(done), countIf(skip AND NOT done), countIf(gshown), countIf(gcheck), countIf(gok), countIf(again) FROM (${PA})`);
  await section('הצעד האישי: איזה יעד נבחר, ומי חזר (אותה הגדרה של D1 / D7)',
    ['group', 'people', ...R.HEAD], `
    SELECT multiIf(done, concat('1 set a goal: ', goal), shown AND ans, '2 gave an amount, no goal', shown, '3 saw the step and skipped', fin, '4 finished a lesson, never saw the step', '5 did not finish a lesson') AS k,
      count(), ${R.cols()}
    FROM (${PA}) GROUP BY k ORDER BY k`);


  // 0.74.1 (25.12.2026): the return card (one ready goal, "how much was it today?", four weeks) and the reminder offer to
  // whoever leaves the first lesson in the middle. People from Israel, by app; `card` and `answer` exist only from 0.74.1
  const RC = `timestamp >= toDateTime('2026-12-25 00:00:00', 'Asia/Jerusalem') AND ${T} AND ${CTRY} = 'IL'`;
  await section('כרטיס החזרה (מ-0.74.1, 25.12, ישראל), אנשים לפי פלטפורמה. "עוד לא קניתי" הוא לא תשובה סופית',
    ['platform', 'goal up-to-X set', 'opened other goals', 'saw the question', 'final answer', 'no purchase', 'within the goal', 'over', 'only "not yet"', 'late offer seen', 'late offer yes', 'four weeks seen', 'four weeks tapped'], `
    SELECT if(ia, 'iPhone app', 'web'), countIf(cap), countIf(chg), countIf(q), countIf(fin), countIf(a0), countIf(a1), countIf(a2), countIf(ny AND NOT fin), countIf(late), countIf(lyes), countIf(w), countIf(wt) FROM (
      SELECT person_id, max(${IOS_APP}) AS ia, countIf(event = 'practical_action_completed' AND ${GOAL} = 'cap') > 0 AS cap, countIf(event = 'practical_goal_change') > 0 AS chg,
        countIf(event = 'practical_goal_shown' AND ${P('card')} IN ('amount', 'land_amount')) > 0 AS q, countIf(event = 'practical_goal_checked' AND ${P('answer')} IN ('none', 'under', 'over')) > 0 AS fin,
        countIf(event = 'practical_goal_checked' AND ${P('answer')} = 'none') > 0 AS a0, countIf(event = 'practical_goal_checked' AND ${P('answer')} = 'under') > 0 AS a1,
        countIf(event = 'practical_goal_checked' AND ${P('answer')} = 'over') > 0 AS a2, countIf(event = 'practical_goal_not_yet') > 0 AS ny,
        countIf(event = 'practical_goal_shown' AND ${P('card')} = 'late') > 0 AS late, countIf(event = 'practical_goal_late' AND ${P('yes')} = 'true') > 0 AS lyes,
        countIf(event = 'four_weeks_shown') > 0 AS w, countIf(event = 'four_weeks_tapped') > 0 AS wt
      FROM events WHERE ${RC} AND event IN ('practical_action_completed', 'practical_goal_change', 'practical_goal_shown', 'practical_goal_checked', 'practical_goal_not_yet',
        'practical_goal_late', 'four_weeks_shown', 'four_weeks_tapped') GROUP BY person_id
    ) GROUP BY 1 ORDER BY 1`);
  await section('תזכורת למי שיצא באמצע שיעור 1 (מ-0.74.1, 25.12, ישראל), אנשים לפי פלטפורמה',
    ['platform', 'left lesson 1 (quit or back)', 'saw the offer', 'turned on', 'not now', 'phone refused', 'came back from that reminder'], `
    SELECT if(ia, 'iPhone app', 'web'), countIf(lft), countIf(s), countIf(o), countIf(nn), countIf(d), countIf(c) FROM (
      SELECT person_id, max(${IOS_APP}) AS ia, countIf(event = 'lesson_exited' AND ${P('lesson_id')} = '0.2' AND ${P('first_time')} = 'true' AND ${P('reason')} IN ('quit', 'back')) > 0 AS lft,
        countIf(event = 'push_popup_shown' AND ${P('placement')} = 'lesson_exit') > 0 AS s, countIf(event = 'reminder_ask_result' AND ${P('from')} = 'lesson_exit' AND ${P('result')} = 'on') > 0 AS o,
        countIf(event = 'reminder_ask_result' AND ${P('from')} = 'lesson_exit' AND ${P('result')} = 'not_now') > 0 AS nn,
        countIf(event = 'reminder_ask_result' AND ${P('from')} = 'lesson_exit' AND ${P('result')} = 'denied') > 0 AS d, countIf(event = 'push_clicked' AND ${P('kind')} = 'resume') > 0 AS c
      FROM events WHERE ${RC} AND event IN ('lesson_exited', 'push_popup_shown', 'reminder_ask_result', 'push_clicked') GROUP BY person_id
    ) GROUP BY 1 ORDER BY 1`);

  // ---------- 6.12.2026 (leak-fix plan, step 0): does what is already built work? ----------
  // a) D1 of the people who finished a lesson on their first day, split by whether a reminder was on by the end of that
  //    day (push_subscribed on the web, native_reminder_on in the iPhone app). Says whether the reminder is worth chasing.
  const REM = `
    SELECT p.person_id AS person_id, p.d0 AS d0, p.ds AS ds, ${R.TODAY} AS td, coalesce(e.fin0, 0) AS fin0, coalesce(e.rem0, 0) AS rem0,
      coalesce(e.asked0, 0) AS asked0, p.ia AS ia
    FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c, groupUniqArray(toDate(${IL})) AS ds,
        max(${IOS_APP}) AS ia
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) p LEFT JOIN (
      SELECT e.person_id AS person_id,
        countIf(e.event = 'lesson_completed' AND toDate(${IL}) = f.d0) > 0 AS fin0,
        countIf(e.event IN ('push_subscribed', 'native_reminder_on') AND toDate(${IL}) = f.d0) > 0 AS rem0,
        countIf(e.event = 'push_popup_shown' AND toDate(${IL}) = f.d0) > 0 AS asked0
      FROM events e INNER JOIN (
        SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0 FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
      ) f ON e.person_id = f.person_id
      WHERE e.event IN ('lesson_completed', 'push_subscribed', 'native_reminder_on', 'push_popup_shown') AND ${SINCE} AND ${T}
      GROUP BY e.person_id
    ) e ON p.person_id = e.person_id
    WHERE p.c = 'IL' AND p.d0 >= toDate('2026-11-19')`;
  await section('תיקון הדליפות, בדיקה 0א: D1 של מי שסיים שיעור ביום הראשון, לפי האם הייתה לו תזכורת דלוקה בסוף אותו יום (חדשים מישראל מאז 19.11)',
    ['group', 'people', ...R.HEAD], `
    SELECT multiIf(NOT fin0, '3 did not finish a lesson on day 0', rem0, '1 finished + reminder on', asked0, '2a finished, asked, reminder off', '2b finished, never asked') AS k,
      count(), ${R.cols()}
    FROM (${REM}) GROUP BY k ORDER BY k`);
  await section('בדיקה 0א, לפי פלטפורמה: מסיימי יום 0 בלבד',
    ['platform', 'reminder on', 'people', ...R.HEAD], `
    SELECT if(ia, 'iPhone app', 'web'), rem0, count(), ${R.cols()} FROM (${REM}) WHERE fin0 GROUP BY 1, 2 ORDER BY 1, 2`);

  // b) the goal card on the next days (0.50): of the people who set a goal, who opened the app on days 1-7 after it, and did
  //    that open show the card (practical_goal_shown) and carry goal_due on day_started? 0 shown with returns = a fault.
  await section('בדיקה 0ב: כרטיס היעד. מי שקבע יעד (0.50+, ישראל), חזר בימים 1-7 אחריו, והאם הכרטיס הופיע',
    ['set a goal', 'opened on days 1-7 after', 'day_started with goal_due=true', 'saw the card (practical_goal_shown)', 'answered it', 'opened on a later day in another app/browser (surface changed)'], `
    SELECT count(), countIf(back), countIf(due), countIf(gshown), countIf(gcheck), countIf(back AND surf_changed) FROM (
      SELECT g.gpid, g.gd AS gd,
        countIf(${OPEN} AND toDate(${IL}) > g.gd AND toDate(${IL}) <= addDays(g.gd, 7)) > 0 AS back,
        countIf(e.event = 'day_started' AND ${P('goal_due')} = 'true') > 0 AS due,
        countIf(e.event = 'practical_goal_shown') > 0 AS gshown,
        countIf(e.event = 'practical_goal_checked') > 0 AS gcheck,
        uniqIf(${P('surface')}, ${OPEN} AND toDate(${IL}) > g.gd) > 0 AND argMinIf(${P('surface')}, timestamp, ${OPEN} AND toDate(${IL}) > g.gd) != any(g.surf) AS surf_changed
      FROM (
        SELECT person_id AS pid, event, timestamp, properties FROM events
        WHERE ${SINCE19} AND ${T} AND (${OPEN} OR event IN ('practical_goal_shown', 'practical_goal_checked'))
      ) e INNER JOIN (
        SELECT person_id AS gpid, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS gd, argMin(${P('surface')}, timestamp) AS surf
        FROM events WHERE event = 'practical_action_completed' AND ${SINCE19} AND ${T} AND ${ILP} GROUP BY person_id
      ) g ON e.pid = g.gpid
      GROUP BY g.gpid, g.gd
    )`);

  // ---------- 0.53: the KPI list of the analysis document (section 14) ----------
  // activation within 24 hours and time to first value, from the timestamps themselves (so it works for every version)
  const FV = `
    SELECT person_id, minIf(timestamp, ${OPEN}) AS t0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, countIf(event = 'lesson_completed') > 0 AS fin,
      greatest(0, dateDiff('minute', minIf(timestamp, ${OPEN}), minIf(timestamp, event = 'lesson_completed'))) AS mins
    FROM events WHERE (${OPEN} OR event = 'lesson_completed') AND ${SINCE} AND ${T} GROUP BY person_id HAVING countIf(${OPEN}) > 0`;
  await section('מדדי המסמך: הפעלה תוך 24 שעות וזמן עד ערך ראשון. חדשים מישראל מאז 19.11 לפי שבוע (ראשון עד שבת) של הפתיחה הראשונה',
    ['week from', 'new IL', 'finished a first lesson', 'within 24 hours (activation)', 'activation %', 'median minutes to the end of lesson 1',
      'within 10 min', '10-60 min', '1-24 hours', 'later than 24 hours'], `
    SELECT toString(toStartOfWeek(toDate(toTimeZone(t0, 'Asia/Jerusalem')), 0)) AS w, count(), countIf(fin), countIf(fin AND mins <= 1440),
      ${R.pct('countIf(fin AND mins <= 1440)', 'count()')}, round(medianIf(mins, fin)),
      countIf(fin AND mins <= 10), countIf(fin AND mins > 10 AND mins <= 60), countIf(fin AND mins > 60 AND mins <= 1440), countIf(fin AND mins > 1440)
    FROM (${FV}) WHERE c = 'IL' AND toDate(toTimeZone(t0, 'Asia/Jerusalem')) >= toDate('2026-11-19') GROUP BY w ORDER BY w`);
  await section('first_value_completed מגרסה 0.53: כמה זמן מהפתיחה הראשונה עד סוף השיעור הראשון (נמדד במכשיר; "-" = פתחו לראשונה לפני 0.53)',
    ['time from first open', 'people', 'in the first visit'], `
    SELECT ${P('time_band')}, uniq(person_id), uniqIf(person_id, ${P('same_session')} = 'true')
    FROM events WHERE event = 'first_value_completed' AND ${SINCE19} AND ${T} AND ${ILP} GROUP BY 1 ORDER BY 2 DESC`);

  // D30: the exact day and rolling, for everyone new from Israel since 1.10, by the month of the first open
  await section('D30 (יום 30 בדיוק, ולצידו "יום 30 ומעלה"). חדשים מישראל מאז 1.10 לפי חודש הפתיחה הראשונה',
    ['first open in', 'new IL', ...R.HEAD30], `
    SELECT toString(toStartOfMonth(d0)) AS m, count(), ${R.cols30()}
    FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c,
        groupUniqArray(toDate(${IL})) AS ds, ${R.TODAY} AS td
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) WHERE c = 'IL' GROUP BY m ORDER BY m`);

  // the weekly "north star": people with 2+ meaningful actions on 2+ different days (opening the app is not one)
  await section('המדד השבועי (North Star): אנשים מישראל עם 2+ פעולות משמעותיות ב-2+ ימים שונים, לפי שבוע (ראשון עד שבת). השבוע האחרון עוד לא נגמר',
    ['week from', 'opened the app', 'did 1+ meaningful action', 'finished 1+ lesson', '2+ actions on 2+ days (north star)', '% of those who opened'], `
    SELECT toString(wk), count(), countIf(acts >= 1), countIf(lessons >= 1), countIf(acts >= 2 AND days >= 2), ${R.pct('countIf(acts >= 2 AND days >= 2)', 'count()')}
    FROM (
      SELECT person_id, toStartOfWeek(toDate(${IL}), 0) AS wk, countIf(event IN ${R.MEANINGFUL}) AS acts,
        uniqIf(toDate(${IL}), event IN ${R.MEANINGFUL}) AS days, countIf(event = 'lesson_completed') AS lessons
      FROM events WHERE (${OPEN} OR event IN ${R.MEANINGFUL}) AND timestamp >= now() - INTERVAL 63 DAY AND ${T} AND ${ILP}
      GROUP BY person_id, wk
    ) GROUP BY wk ORDER BY wk`);

  // return by segment: the status people picked (it is asked after the first lesson, so everyone here finished one)
  await section('חזרה לפי סטטוס (מי שבחרו סטטוס; חדשים מישראל מאז 19.11)', ['status', 'people', ...R.HEAD], `
    SELECT st, count(), ${R.cols()} FROM (
      SELECT p.d0 AS d0, p.ds AS ds, ${R.TODAY} AS td, s.st AS st FROM (
        SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c, groupUniqArray(toDate(${IL})) AS ds
        FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
      ) p JOIN (
        SELECT person_id, argMax(${P('status')}, timestamp) AS st FROM events WHERE event = 'status_set' AND ${SINCE} AND ${T} GROUP BY person_id
      ) s ON p.person_id = s.person_id
      WHERE p.c = 'IL' AND p.d0 >= toDate('2026-11-19')
    ) GROUP BY st ORDER BY count() DESC`);

  // 0.59: the answer-effects A/B test (config.answerFx): new people from Israel split by the group their first app 0.59+
  // event carried (fx = 'rich' | 'base', sticky per device). D1 / D7 by the same definition, lesson 1 finished on day 0,
  // and questions answered on day 0. Read with the 95% range in mind: tens of people per group is an indication only.
  await section('האפקטים בתשובה נכונה (0.59): ה-A/B נסגר ב-0.60 בהחלטת יהונתן, rich לכולם. הטבלה היא רק של 10.12, לפני השינוי',
    ['fx', 'people', 'finished a lesson on day 0', 'answers on day 0 (avg)', ...R.HEAD], `
    SELECT fx, count(), countIf(l0), round(avg(a0), 1), ${R.cols()} FROM (
      SELECT p.d0 AS d0, p.ds AS ds, ${R.TODAY} AS td, f.fx AS fx, has(p.ld, p.d0) AS l0, countEqual(p.qd, p.d0) AS a0 FROM (
        SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c,
          groupUniqArrayIf(toDate(${IL}), ${OPEN}) AS ds, groupArrayIf(toDate(${IL}), event = 'lesson_completed') AS ld,
          groupArrayIf(toDate(${IL}), event = 'question_answered') AS qd
        FROM events WHERE (${OPEN} OR event IN ('lesson_completed', 'question_answered')) AND ${SINCE} AND ${T} GROUP BY person_id
      ) p JOIN (
        SELECT person_id, argMin(${P('fx')}, timestamp) AS fx FROM events
        WHERE ${P('fx')} IN ('rich', 'base') AND timestamp >= toDateTime('2026-12-10 00:00:00') AND ${T} GROUP BY person_id
      ) f ON p.person_id = f.person_id
      WHERE p.c = 'IL' AND p.d0 >= toDate('2026-12-10')
    ) GROUP BY fx ORDER BY fx`);

  // invites and the viral K: K = new people who came through an invite and finished a lesson / people who were active
  await section('הזמנות ו-K ויראלי (ישראל, מאז 19.11). K = חדשים שהגיעו מהזמנה וסיימו שיעור, חלקי כל מי שפתח את האפליקציה בתקופה',
    ['opened the app', 'tapped "send to a friend"', 'sent an invite', 'invites sent', 'new people who came from an invite', 'of them finished a lesson', 'invites per active person', 'K'], `
    SELECT count(), countIf(tapped), countIf(sent > 0), sum(sent), countIf(isnew AND invited), countIf(isnew AND invited AND fin),
      round(sum(sent) / count(), 2), round(countIf(isnew AND invited AND fin) / count(), 3)
    FROM (
      SELECT person_id, argMin(${CTRY}, timestamp) AS c, countIf(event = 'share_clicked') > 0 AS tapped, countIf(event = 'invite_reward') AS sent,
        countIf(event = 'lesson_completed') > 0 AS fin,
        countIf(${P('acquisition_source')} IN ('friend_invite', 'group_invite') OR (event = 'first_open' AND (${P('friend_link')} = 'true' OR ${P('group_link')} = 'true' OR ${P('ref')} = 'share'))) > 0 AS invited
      FROM events WHERE ${SINCE19} AND ${T} AND (${OPEN} OR event IN ('share_clicked', 'invite_reward', 'lesson_completed', 'first_open')) GROUP BY person_id
    ) a JOIN (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) >= toDate('2026-11-19') AS isnew FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) n ON a.person_id = n.person_id
    WHERE c = 'IL'`);

  // what people still know: right answers inside the lesson, next to questions that came back days later (0.53+ knows
  // the day a lesson was learned; a question from a lesson learned before 0.53 has no age)
  await section('זכירה: אחוז תשובות נכונות בשיעור עצמו, מול שאלות שחזרו אחרי כמה ימים (ישראל, מאז 19.11, בלי ניסיון חוזר באותו שיעור)',
    ['when the question was asked', 'answers', 'people', '% right'], `
    SELECT k, count(), uniq(person_id), round(100 * countIf(ok) / count()) FROM (
      SELECT person_id, ${P('correct')} = 'true' AS ok, multiIf(${P('review')} != 'true', '0 in the lesson, first time',
        ${P('recall_band')} = 'same_day', '1 came back the same day', ${P('recall_band')} = '1-2', '2 came back after 1-2 days',
        ${P('recall_band')} = '3-7', '3 came back after 3-7 days', ${P('recall_band')} = '8+', '4 came back after 8+ days',
        '5 came back, age unknown (learned before 0.53)') AS k
      FROM events WHERE event = 'question_answered' AND ${SINCE19} AND ${T} AND ${ILP} AND ${P('retry')} != 'true' AND ${P('guess')} != 'true'
        AND (${P('review')} = 'true' OR ${P('is_first_try')} = 'true')
    ) GROUP BY k ORDER BY k`);

  // tools as a reason to come back: opened on 2+ different days (all versions), and tool_returned (0.53+)
  await section('כלים: מי חזר לאותו כלי ביום אחר (ישראל, מאז 19.11)',
    ['tool', 'people who opened it', 'opens', 'opened it on 2+ days', '% on 2+ days', 'went on to a lesson from it'], `
    SELECT o.tool, o.people, o.opens, o.back, ${R.pct('o.back', 'o.people')}, coalesce(l.n, 0) FROM (
      SELECT tool, count() AS people, sum(n) AS opens, countIf(days >= 2) AS back FROM (
        SELECT person_id, ${P('tool_id')} AS tool, count() AS n, uniq(toDate(${IL})) AS days
        FROM events WHERE event = 'tool_opened' AND ${SINCE19} AND ${T} AND ${ILP} GROUP BY person_id, tool
      ) GROUP BY tool
    ) o LEFT JOIN (
      SELECT ${P('tool_id')} AS tool, uniq(person_id) AS n FROM events WHERE event = 'lesson_started_from_tool' AND ${SINCE19} AND ${T} AND ${ILP} GROUP BY tool
    ) l ON o.tool = l.tool ORDER BY o.people DESC`);

  // the lesson card: of the people who opened a lesson's card, how many went into the lesson (0.53+)
  await section('כרטיס השיעור מגרסה 0.53: מי פתח את הכרטיס ומי נכנס לשיעור (ישראל)',
    ['lesson', 'opened the card', 'card offered to start', 'card was locked', 'card showed an empty battery', 'started the lesson', '% started of those offered'], `
    SELECT lid, uniqIf(person_id, ev = 'lesson_viewed'), uniqIf(person_id, ev = 'lesson_viewed' AND st IN ('start', 'resume', 'replay')),
      uniqIf(person_id, ev = 'lesson_viewed' AND st = 'locked'), uniqIf(person_id, ev = 'lesson_viewed' AND st = 'battery_empty'),
      uniqIf(person_id, ev != 'lesson_viewed'),
      ${R.pct("uniqIf(person_id, ev != 'lesson_viewed')", "uniqIf(person_id, ev = 'lesson_viewed' AND st IN ('start', 'resume', 'replay'))")}
    FROM (
      SELECT person_id, event AS ev, ${P('lesson_id')} AS lid, ${P('state')} AS st
      FROM events WHERE event IN ('lesson_viewed', 'lesson_started', 'lesson_resumed') AND ${SINCE19} AND ${T} AND ${ILP} AND ${V53(P('app_version'))}
    ) GROUP BY lid ORDER BY 2 DESC LIMIT 15`);

  // 0.52's card on the done screen of lesson 1: from the personal step's answer to the release calculator
  await section('הכרטיס בסוף שיעור 1 שפותח את המחשבון, מגרסה 0.52 (ישראל)',
    ['step', 'people'], `
    SELECT k, uniq(person_id) FROM (
      SELECT person_id, multiIf(event = 'practical_action_answered', '1 answered the personal step (the card is offered after it)',
        event = 'tool_opened', '2 opened the calculator from the card',
        event = 'tool_completed', '3 reached a result in the calculator',
        '4 went on to a lesson from the calculator') AS k
      FROM events WHERE ${SINCE19} AND ${T} AND ${ILP} AND ${V52(P('app_version'))} AND (event = 'practical_action_answered'
        OR (event = 'tool_opened' AND ${P('from')} = 'lesson1_step') OR (event = 'tool_completed' AND ${P('from')} = 'lesson1_step')
        OR (event = 'lesson_started_from_tool' AND ${P('tool_from')} = 'lesson1_step'))
    ) GROUP BY k ORDER BY k`);

  // 0.51's simulation "לשרוד עד המשכורת": offered, started, finished, and how it ended
  await section('הסימולציה, מגרסה 0.51: הוצעה, התחילו, סיימו (ישראל)',
    ['step', 'people', 'times'], `
    SELECT k, uniq(person_id), count() FROM (
      SELECT person_id, multiIf(event = 'simulation_offered', '1 saw the circle on the path', event = 'simulation_started', '2 started',
        event = 'simulation_completed', concat('3 finished: ', ${P('outcome')}), event = 'simulation_exited', '4 left in the middle',
        concat('5 rated: ', ${P('v')})) AS k
      FROM events WHERE event IN ('simulation_offered', 'simulation_started', 'simulation_completed', 'simulation_exited', 'simulation_rated')
        AND ${SINCE19} AND ${T} AND ${ILP}
    ) GROUP BY k ORDER BY k`);

  // the partner (broker) funnel: who reached a place where the referral offers are visible, and who tapped a link
  const PEV = "('lesson_completed', 'partner_profile_viewed', 'partner_teaser_viewed', 'partner_teaser_tapped', 'partner_card_viewed', 'partner_offer_viewed', 'partner_offer_opened', 'partner_more_opened', 'partner_link_clicked', 'partner_terms_clicked', 'partner_selfcheck', 'invest_intent')";
  const OPENP = "toString(properties.open) IN ('true', '1')";
  const PF = `
    SELECT p.d0 AS d0, p.c AS c, coalesce(e.fin, 0) AS fin, coalesce(e.fin3, 0) AS fin3, coalesce(e.f05, 0) AS f05,
      coalesce(e.plock, 0) AS plock, coalesce(e.popen, 0) AS popen, coalesce(e.tv, 0) AS tv, coalesce(e.tt, 0) AS tt, coalesce(e.cv, 0) AS cv,
      coalesce(e.ov, 0) AS ov, coalesce(e.oo, 0) AS oo, coalesce(e.lk, 0) AS lk, coalesce(e.tm, 0) AS tm, coalesce(e.ii, 0) AS ii
    FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) p LEFT JOIN (
      SELECT person_id, countIf(event = 'lesson_completed') > 0 AS fin, countIf(event = 'lesson_completed') >= 3 AS fin3,
        countIf(event = 'lesson_completed' AND toString(properties.lesson_id) = '0.5') > 0 AS f05,
        countIf(event = 'partner_profile_viewed' AND NOT ${OPENP}) > 0 AS plock, countIf(event = 'partner_profile_viewed' AND ${OPENP}) > 0 AS popen,
        countIf(event = 'partner_teaser_viewed') > 0 AS tv, countIf(event = 'partner_teaser_tapped') > 0 AS tt, countIf(event = 'partner_card_viewed') > 0 AS cv,
        countIf(event = 'partner_offer_viewed') > 0 AS ov, countIf(event IN ('partner_offer_opened', 'partner_more_opened')) > 0 AS oo,
        countIf(event = 'partner_link_clicked') > 0 AS lk, countIf(event = 'partner_terms_clicked') > 0 AS tm, countIf(event = 'invest_intent') > 0 AS ii
      FROM events WHERE event IN ${PEV} AND ${SINCE} AND ${T} GROUP BY person_id
    ) e ON p.person_id = e.person_id`;
  print('משפך השותפים (אנשים): מי הגיע למקום שבו רואים את ההטבות, ומי לחץ', ['who', 'opened the app', 'finished 1+ lesson', 'finished 3+', 'finished lesson 0.5', 'profile card seen LOCKED', 'profile card seen OPEN',
    'offer card after a lesson seen', 'offer card tapped', 'comparison in unit page seen', 'offer after 5.2 seen', 'saw offers anywhere', 'opened an offer tray', 'tapped a partner link', 'tapped terms', 'answered invest intent'], await hogql(`
    SELECT g, count(), countIf(fin), countIf(fin3), countIf(f05), countIf(plock), countIf(popen), countIf(tv), countIf(tt), countIf(cv), countIf(ov),
      countIf(popen OR tv OR cv OR ov), countIf(oo), countIf(lk), countIf(tm), countIf(ii)
    FROM (${PF}) ARRAY JOIN arrayFilter(x -> x != '', [if(c = 'IL', '1 IL since 1.10', ''), if(c = 'IL' AND d0 >= toDate('2026-11-19'), '2 IL since 19.11', ''),
      if(c = 'IL' AND d0 >= toDate('2026-11-29'), '3 IL since 29.11 (0.45)', ''), if(c != 'IL', '4 abroad since 1.10', '')]) AS g
    GROUP BY g ORDER BY g`));

  print('לחיצות על קישורי שותפים, לפי שותף ומקום (בלי הצוות)', ['partner', 'place', 'taps', 'people', 'taps since 19.11', 'people since 19.11', 'first tap', 'last tap'], await hogql(`
    SELECT toString(properties.partner_id), toString(properties.place), count(), uniq(person_id),
      countIf(timestamp >= toDateTime('2026-11-19 00:00:00', 'Asia/Jerusalem')), uniqIf(person_id, timestamp >= toDateTime('2026-11-19 00:00:00', 'Asia/Jerusalem')),
      toString(toDate(min(${IL}))), toString(toDate(max(${IL})))
    FROM events WHERE event = 'partner_link_clicked' AND ${SINCE} AND ${T} GROUP BY 1, 2 ORDER BY 3 DESC`));

  print('אירועי שותפים לפי סוג (בלי הצוות)', ['event', 'detail', 'events', 'people', 'events since 19.11', 'people since 19.11'], await hogql(`
    SELECT event, multiIf(event = 'partner_profile_viewed', if(${OPENP}, 'open', 'locked'), event IN ('partner_teaser_viewed', 'partner_teaser_tapped', 'partner_offer_viewed'), concat('lesson ', toString(properties.lesson_id)),
        event = 'invest_intent', toString(properties.answer), event IN ('partner_offer_opened', 'partner_more_opened', 'partner_terms_clicked', 'partner_selfcheck'), concat(toString(properties.partner_id), ' @ ', toString(properties.place)), '') AS d,
      count(), uniq(person_id), countIf(timestamp >= toDateTime('2026-11-19 00:00:00', 'Asia/Jerusalem')), uniqIf(person_id, timestamp >= toDateTime('2026-11-19 00:00:00', 'Asia/Jerusalem'))
    FROM events WHERE event IN ${PEV} AND event != 'lesson_completed' AND event != 'partner_link_clicked' AND ${SINCE} AND ${T} GROUP BY event, d ORDER BY event, 3 DESC`));
  // 0.53: the offers that were really on the screen (half of the card for a second), and what happened after a tap on
  // a link: back in the app after how long. partner_profile_viewed above counts the profile being drawn, also for
  // people who never scrolled down to the card.
  await section('שותפים מגרסה 0.53: ההצעה באמת הייתה על המסך, נפתחה, נלחצה, וכמה זמן נשארו בדף של השותף (בלי הצוות)',
    ['place', 'partner', 'offer was on screen (people)', 'opened the card', 'answered the self-check', 'tapped the link', 'came back to the app',
      'back within 10 s', 'back in 10-60 s', 'back in 1-5 min', 'back after 5+ min'], `
    SELECT ${P('place')}, ${P('partner_id')}, uniqIf(person_id, event = 'partner_offer_seen'), uniqIf(person_id, event IN ('partner_offer_opened', 'partner_more_opened')),
      uniqIf(person_id, event = 'partner_selfcheck'), uniqIf(person_id, event = 'partner_link_clicked'), uniqIf(person_id, event = 'partner_link_returned'),
      countIf(event = 'partner_link_returned' AND ${P('away_band')} = '<10s'), countIf(event = 'partner_link_returned' AND ${P('away_band')} = '10-60s'),
      countIf(event = 'partner_link_returned' AND ${P('away_band')} = '1-5m'), countIf(event = 'partner_link_returned' AND ${P('away_band')} = '5m+')
    FROM events WHERE event IN ('partner_offer_seen', 'partner_offer_opened', 'partner_more_opened', 'partner_selfcheck', 'partner_link_clicked', 'partner_link_returned')
      AND ${SINCE19} AND ${T} AND ${V53(P('app_version'))} GROUP BY 1, 2 ORDER BY 1, 3 DESC`);
  // 0.60: the reminder-ask A/B test (config.reminderAskTest, E20): new people from Israel split by the group their first
  // app 0.60+ event carried (rem_ask = 'preview' | 'base', sticky per device, independent of the 0.59 fx groups). Primary:
  // % who turned the reminder on among those who saw a day-0 ask; then D1 by the one definition. Tens of people per group
  // is an indication only (read the 95% range): the plan reads it at about 100 people shown per group.
  await section('ניסוי בקשת התזכורת (0.60, A/B, E20): חדשים מישראל לפי קבוצה. preview = מראים את התזכורת של מחר, base = כמו קודם',
    ['rem_ask', 'first open', 'people', 'finished a lesson on day 0', 'saw a day-0 ask', 'turned it on (day 0)', '% on of those who saw', ...R.HEAD], `
    SELECT ra, plat, count(), countIf(l0), countIf(sh), countIf(sh AND ron), ${R.pct('countIf(sh AND ron)', 'countIf(sh)')}, ${R.cols()} FROM (
      SELECT p.d0 AS d0, p.ds AS ds, ${R.TODAY} AS td, f.ra AS ra, if(p.ios0, 'iPhone', 'web/other') AS plat, has(p.ld, p.d0) AS l0, has(p.sd, p.d0) AS sh, has(p.od, p.d0) AS ron FROM (
        SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, argMinIf(${IOS_APP}, timestamp, ${OPEN}) AS ios0,
          groupUniqArrayIf(toDate(${IL}), ${OPEN}) AS ds, groupArrayIf(toDate(${IL}), event = 'lesson_completed') AS ld,
          groupArrayIf(toDate(${IL}), event = 'push_popup_shown' AND ${P('placement')} IN ('pa_goal', 'done')) AS sd,
          groupArrayIf(toDate(${IL}), event IN ('native_reminder_on', 'push_subscribed') OR (event = 'reminder_ask_result' AND ${P('result')} = 'on')) AS od
        FROM events WHERE (${OPEN} OR event IN ('lesson_completed', 'push_popup_shown', 'native_reminder_on', 'push_subscribed', 'reminder_ask_result')) AND ${SINCE} AND ${T}
        GROUP BY person_id
      ) p JOIN (
        SELECT person_id, argMin(${P('rem_ask')}, timestamp) AS ra FROM events
        WHERE ${P('rem_ask')} IN ('preview', 'base') AND timestamp >= toDateTime('2026-12-10 00:00:00') AND ${T} GROUP BY person_id
      ) f ON p.person_id = f.person_id
      WHERE p.c = 'IL' AND p.d0 >= toDate('2026-12-10')
    ) GROUP BY ra, plat ORDER BY ra, plat`);
  await section('ניסוי בקשת התזכורת: בדיקה שהחלוקה עובדת (אנשים לפי rem_ask, ולפי fx אם ניסוי הצלילים חי)', ['rem_ask', 'fx', 'people'], `
    SELECT ${P('rem_ask')}, ${P('fx')}, uniq(person_id) FROM events WHERE ${P('rem_ask')} IN ('preview', 'base') AND timestamp >= toDateTime('2026-12-10 00:00:00') AND ${T}
    GROUP BY 1, 2 ORDER BY 1, 2`);
  // 0.68.1: the reminder wording test (config.reminderCopyTest; Jonathan 19.12: "ותראה מה נותן יותר אנשים שנכנסים").
  // Every event carries rem_copy = 'new' | 'base'. People = anyone whose events since 20.12 say reminders_on, split by
  // their first group. Primary: % of them who opened the app from a reminder tap (push_clicked) at least once; also taps
  // per person, days with a tap, who turned reminders off, and D1 of new people in each group. Taps without a group
  // (older app versions) are left out. Tens of people per group is an indication only.
  await section('ניסוי נוסח ההתראות (0.68.1, A/B): new = הנוסח החדש, base = הישן. מי שהתזכורת דלוקה אצלו, ומי נכנס מלחיצה על תזכורת',
    ['rem_copy', 'iPhone app', 'people with reminders on', 'tapped a reminder (people)', '% tapped', 'taps', 'days with a tap', 'turned reminders off', 'reminders planned (logs)'], `
    SELECT g, if(ios, 'iPhone', 'web/other'), count(), countIf(taps > 0), round(100 * countIf(taps > 0) / count(), 1), sum(taps), sum(tapdays), countIf(off), sum(planned) FROM (
      SELECT person_id, argMin(${P('rem_copy')}, timestamp) AS g, max(${IOS_APP}) AS ios,
        countIf(event = 'push_clicked') AS taps, uniqIf(toDate(${IL}), event = 'push_clicked') AS tapdays,
        max(event IN ('push_unsubscribed', 'native_reminder_off')) AS off, countIf(event = 'reminders_planned') AS planned
      FROM events WHERE ${P('rem_copy')} IN ('new', 'base') AND ${P('reminders_on')} = 'true' AND timestamp >= toDateTime('2026-12-20 00:00:00', 'Asia/Jerusalem') AND ${T}
      GROUP BY person_id
    ) GROUP BY g, 2 ORDER BY g, 2`);
  await section('ניסוי נוסח ההתראות: על מה לחצו (סוג, כותרת), לפי קבוצה', ['rem_copy', 'kind', 'title', 'taps', 'people'], `
    SELECT ${P('rem_copy')}, ${P('kind')}, ${P('rem_title')}, count(), uniq(person_id) FROM events
    WHERE event = 'push_clicked' AND ${P('rem_copy')} IN ('new', 'base') AND timestamp >= toDateTime('2026-12-20 00:00:00', 'Asia/Jerusalem') AND ${T}
    GROUP BY 1, 2, 3 ORDER BY 1, 4 DESC LIMIT 60`);
  // 0.60: three more A/B tests (config.returnLandTest E21, valueFirstTest E16, lessonShortTest E22). Each event carries
  // ret / val / short for the tests the device is in. Tens of people per group is an indication only.
  // E21: a "return day" = a day with return_open (the first open of a later day) for someone eligible (a finished
  // lesson and a status), not through a reminder tap. Primary: the share of return days that end with a finished lesson.
  await section('ניסוי המסך כשחוזרים (0.60, A/B, E21): ימי חזרה לפי קבוצה. focus = כרטיס השיעור הבא נפתח מיד, base = מסך הבית',
    ['ret', 'opened in', 'people', 'return days', 'ended with a finished lesson', '% of return days', 'started a lesson', '% started', 'people who finished a lesson on a return day'], `
    SELECT r.ret, if(r.ios, 'iPhone', 'web/other'), uniq(r.person_id), count(), countIf(l.fin > 0), ${R.pct('countIf(l.fin > 0)', 'count()')}, countIf(l.st > 0), ${R.pct('countIf(l.st > 0)', 'count()')}, uniqIf(r.person_id, l.fin > 0) FROM (
      SELECT person_id, toDate(${IL}) AS d, argMin(${P('ret')}, timestamp) AS ret, argMin(${IOS_APP}, timestamp) AS ios FROM events
      WHERE event = 'return_open' AND ${P('eligible')} = 'true' AND ${P('land')} != 'push' AND ${P('ret')} IN ('focus', 'base') AND ${CTRY} = 'IL' AND ${T}
        AND timestamp >= toDateTime('2026-12-10 00:00:00') GROUP BY person_id, d
    ) r LEFT JOIN (
      SELECT person_id, toDate(${IL}) AS d, countIf(event = 'lesson_completed') AS fin, countIf(event = 'lesson_started') AS st FROM events
      WHERE event IN ('lesson_completed', 'lesson_started') AND timestamp >= toDateTime('2026-12-10 00:00:00') AND ${T} GROUP BY person_id, d
    ) l ON r.person_id = l.person_id AND r.d = l.d
    GROUP BY r.ret, 2 ORDER BY r.ret, 2`);
  await section('ניסוי המסך כשחוזרים: return_open לפי קבוצה ומה נפתח (land)', ['ret', 'land', 'events', 'people'], `
    SELECT ${P('ret')}, ${P('land')}, count(), uniq(person_id) FROM events WHERE event = 'return_open' AND timestamp >= toDateTime('2026-12-10 00:00:00') AND ${T} GROUP BY 1, 2 ORDER BY 1, 2`);
  // E16 and E22: new people from Israel by the group their first event carried
  const NEWBY = (prop, arms) => `
    SELECT f.g AS g, if(p.ios0, 'iPhone', 'web/other') AS plat, count(), countIf(p.s0), ${R.pct('countIf(p.s0)', 'count()')}, countIf(p.l0), ${R.pct('countIf(p.l0)', 'count()')}, ${R.pct('countIf(p.l0)', 'countIf(p.s0)')}, countIf(p.l02), ${R.cols('p.d0', 'p.ds', 'td')} FROM (
      SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, argMinIf(${IOS_APP}, timestamp, ${OPEN}) AS ios0, ${R.TODAY} AS td,
        groupUniqArrayIf(toDate(${IL}), ${OPEN}) AS ds, has(groupArrayIf(toDate(${IL}), event = 'lesson_started'), d0) AS s0,
        has(groupArrayIf(toDate(${IL}), event = 'lesson_completed'), d0) AS l0, countEqual(groupArrayIf(toDate(${IL}), event = 'lesson_completed'), d0) >= 2 AS l02
      FROM events WHERE (${OPEN} OR event IN ('lesson_started', 'lesson_completed')) AND ${SINCE} AND ${T} GROUP BY person_id
    ) p JOIN (
      SELECT person_id, argMin(${P(prop)}, timestamp) AS g FROM events
      WHERE ${P(prop)} IN (${arms}) AND timestamp >= toDateTime('2026-12-10 00:00:00') AND ${T} GROUP BY person_id
    ) f ON p.person_id = f.person_id
    WHERE p.c = 'IL' AND p.d0 >= toDate('2026-12-10') GROUP BY g, plat ORDER BY g, plat`;
  const NEWHEAD = ['first open', 'people', 'started a lesson on day 0', '% started', 'finished a lesson on day 0', '% finished', '% finished of starters', 'finished 2+ on day 0', ...R.HEAD];
  await section('ניסוי ערך לפני לימוד (0.60, A/B, E16, מ-14.12): חדשים מישראל לפי קבוצה. value = המחשבון לפני שיעור 1, base = כמו קודם',
    ['val', ...NEWHEAD], NEWBY('val', "'value', 'base'"));
  await section('ניסוי ערך לפני לימוד: כמה מקבוצת value ראו את המחשבון, הגיעו לתוצאה והמשיכו ממנו לשיעור', ['saw the calculator first', 'got a result', 'went on to the lesson from it'], `
    SELECT uniqIf(person_id, event = 'value_first_shown'), uniqIf(person_id, event = 'tool_completed' AND ${P('from')} = 'value_first'),
      uniqIf(person_id, event = 'lesson_started_from_tool' AND ${P('val')} = 'value')
    FROM events WHERE event IN ('value_first_shown', 'tool_completed', 'lesson_started_from_tool') AND timestamp >= toDateTime('2026-12-10 00:00:00') AND ${T} AND ${CTRY} = 'IL'`);
  await section('ניסוי שיעור 1 קצר (0.60, A/B, E22, כבוי עד שמדליקים): חדשים מישראל לפי קבוצה. short = 3 כרטיסים ו-3 שאלות, base = 5 ו-5',
    ['short', ...NEWHEAD], NEWBY('short', "'short', 'base'"));
  // 0.67.0: the returners' done screen test (config.returnBackTest, E36; every event carries back = 'new' | 'base').
  // A return day = an open on a later day than the first open, after a lesson was finished on an earlier day (the app's
  // returner()), from 20.12 (live 19.12 23:35 IL). Primary (E36): % of return days followed by another open within
  // 7 days (only days at least 7 days old). Split by where the person first opened. Tens per group = direction only.
  await section('ניסוי מסך הסיום לחוזרים (0.67, A/B): ימי חזרה מ-20.12 לפי קבוצה. new = מסך "עוד שיעור", כרטיס הכסף ותיבות "אצלך", base = כמו 0.66. again = חזרו שוב תוך 7 ימים (רק ימים שעברו עליהם 7 ימים)',
    ['back', 'first open', 'people', 'return days', 'days with a finished lesson', '% finished', 'days the new done screen showed', 'days old enough for again', 'came back again within 7 days', '% again'], `
    SELECT arm, if(ios0, 'iPhone', 'web/other'), uniq(person_id), count(), countIf(has(ld, d)), ${R.pct('countIf(has(ld, d))', 'count()')},
      countIf(has(fd, d)), countIf(d + 7 < today()), countIf(d + 7 < today() AND arrayExists(x -> x > d AND x <= d + 7, od)),
      ${R.pct('countIf(d + 7 < today() AND arrayExists(x -> x > d AND x <= d + 7, od))', 'countIf(d + 7 < today())')}
    FROM (
      SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c,
        argMinIf(${IOS_APP}, timestamp, ${OPEN}) AS ios0, argMaxIf(${P('back')}, timestamp, ${P('back')} IN ('new', 'base')) AS arm,
        groupUniqArrayIf(toDate(${IL}), ${OPEN}) AS od, groupUniqArrayIf(toDate(${IL}), event = 'lesson_completed') AS ld,
        groupUniqArrayIf(toDate(${IL}), event = 'done_focus_shown') AS fd
      FROM events WHERE (${OPEN} OR event IN ('lesson_completed', 'done_focus_shown')) AND ${SINCE} AND ${T} GROUP BY person_id HAVING countIf(${OPEN}) > 0
    ) ARRAY JOIN od AS d
    WHERE c = 'IL' AND arm IN ('new', 'base') AND d > d0 AND d >= toDate('2026-12-20') AND arrayExists(x -> x < d, ld)
    GROUP BY arm, 2 ORDER BY arm, 2`);
  await section('ניסוי מסך הסיום לחוזרים: האירועים החדשים לפי קבוצה (מ-19.12, ישראל)', ['back', 'event', 'events', 'people'], `
    SELECT ${P('back')}, event, count(), uniq(person_id) FROM events
    WHERE event IN ('done_focus_shown', 'money_metric_shown', 'money_day_logged', 'money_amount_set', 'echo_shown') AND timestamp >= toDateTime('2026-12-19 21:35:00') AND ${T} AND ${ILP}
    GROUP BY 1, 2 ORDER BY 1, 2`);
  // 0.76.0 "the turn for tomorrow" (config.tomorrow; the research of 26-27.12 on next-day return). Everyone new gets it,
  // so there is no A/B: the group is the people whose first open already ran 0.76 or later, read against the numbers
  // before it (in the experiments sheet: start 65%, finish lesson 1 46%, reminder on 14%, D1 18%, a lesson on day 1 ~4%).
  // "started a lesson" keeps its meaning: on a first open the lesson opens by itself, and lesson_started is sent only
  // with the person's first act in it (the app's heldSend).
  const V76 = (v) => `match(${v}, '^(0\\\\.(7[6-9]|[89][0-9])|[1-9])')`;
  const CAN1 = R.can1('d0', 'td');
  await section('תור למחר (0.76, לכולם, בלי A/B): חדשים מישראל שהפתיחה הראשונה שלהם כבר בגרסה 0.76 ומעלה. reminder on = הדליקו תזכורת ביום הראשון (אייפון: native_reminder_on, דפדפן: push_subscribed)',
    ['first open', 'people', 'started a lesson on day 0', '% started', 'finished a lesson on day 0', '% finished', 'saw "see you tomorrow" on day 0', 'picked an hour on day 0 (iPhone app)',
      'reminder on on day 0', '% reminder on', ...R.HEAD, 'finished a lesson on day 1', '% of D1 eligible', 'answered the goal on the day-after screen on day 1'], `
    SELECT if(ios0, 'iPhone', 'web/other') AS plat, count(), countIf(s0), ${R.pct('countIf(s0)', 'count()')}, countIf(l0), ${R.pct('countIf(l0)', 'count()')},
      countIf(sy0), countIf(tp0), countIf(r0), ${R.pct('countIf(r0)', 'count()')}, ${R.cols('d0', 'ds', 'td')},
      countIf(${CAN1} AND l1), ${R.pct(`countIf(${CAN1} AND l1)`, `countIf(${CAN1})`)}, countIf(${CAN1} AND g1)
    FROM (
      SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, argMinIf(${IOS_APP}, timestamp, ${OPEN}) AS ios0,
        argMinIf(${P('app_version')}, timestamp, ${OPEN}) AS v0, ${R.TODAY} AS td, groupUniqArrayIf(toDate(${IL}), ${OPEN}) AS ds,
        has(groupArrayIf(toDate(${IL}), event = 'lesson_started'), d0) AS s0, has(groupArrayIf(toDate(${IL}), event = 'lesson_completed'), d0) AS l0,
        has(groupArrayIf(toDate(${IL}), event = 'see_you_shown'), d0) AS sy0, has(groupArrayIf(toDate(${IL}), event = 'time_pick_chosen'), d0) AS tp0,
        has(groupArrayIf(toDate(${IL}), event IN ('native_reminder_on', 'push_subscribed')), d0) AS r0,
        has(groupArrayIf(toDate(${IL}), event = 'lesson_completed'), addDays(d0, 1)) AS l1,
        has(groupArrayIf(toDate(${IL}), event = 'practical_goal_checked' AND ${P('place')} = 'land'), addDays(d0, 1)) AS g1
      FROM events WHERE (${OPEN} OR event IN ('lesson_started', 'lesson_completed', 'see_you_shown', 'time_pick_chosen', 'native_reminder_on', 'push_subscribed', 'practical_goal_checked'))
        AND ${SINCE} AND ${T} GROUP BY person_id HAVING countIf(${OPEN}) > 0
    ) WHERE c = 'IL' AND ${V76('v0')} GROUP BY plat ORDER BY plat`);
  await section('תור למחר: האירועים החדשים (ישראל, גרסה 0.76 ומעלה). detail = השעה שנבחרה, הכפתור, מאיפה הגיעו', ['event', 'detail', 'events', 'people'], `
    SELECT event, multiIf(event = 'time_pick_chosen', ${P('option')}, event = 'see_you_tapped', ${P('button')}, event = 'see_you_shown', ${P('when')}, event IN ('land_shown', 'status_asked'), ${P('from')},
        event = 'land_left', ${P('how')}, event = 'lesson_started', ${P('held')}, event = 'practical_goal_checked', ${P('answer')}, '') AS detail, count(), uniq(person_id) FROM events
    WHERE (event IN ('first_open_lesson', 'time_pick_shown', 'time_pick_chosen', 'time_pick_skipped', 'see_you_shown', 'see_you_tapped', 'status_asked', 'land_shown', 'land_next_tapped', 'land_home_tapped', 'land_left', 'time_change_chosen')
        OR (event = 'start_screen_tapped' AND ${P('screen')} = 'lesson') OR (event = 'lesson_started' AND ${P('held')} IN ('tap', 'resume', 'act'))
        OR (event = 'practical_goal_checked' AND ${P('place')} = 'land'))
      AND timestamp >= toDateTime('2026-12-27 00:00:00') AND ${V76(P('app_version'))} AND ${T} AND ${ILP} GROUP BY 1, 2 ORDER BY 1, 2`);
  // 0.79.0, the iPhone app from the build that knows the quiet permission (config.tomorrow.quiet and .reask; the fifth
  // fix of the same research). 1. One quiet message, the day after, for someone who started the first lesson and left it
  // in the middle. Nobody is asked for it, so there is no A/B: the group is the people it was planned for. Before it,
  // 15 of 115 people who did not finish lesson 1 on their first day opened the app the next day (13%). Set in advance
  // (the experiments sheet): read after 30 to 42 people whose message went out (planned and not cancelled); keep with
  // 3 taps or more and 2 lessons or more finished after a tap; stop with no tap at all, after a check that it arrives.
  // "turned it off" / "kept it loud" = the phone's own two buttons under the message, read from the permission changing
  // on a later open (notif_permission, before = provisional, via = phone: not through a question of the app).
  await section('ההודעה השקטה (0.79, אפליקציית האייפון, ישראל): מי שהתחיל את השיעור הראשון ויצא באמצע. went out = תוכננה, לא בוטלה, והשעה שלה כבר עברה',
    ['people planned', 'dropped: lesson finished first', 'dropped: reminder turned on', 'dropped: said no / blocked', 'went out', 'tapped it', 'back in the lesson from the tap',
      'finished a lesson after a tap', 'finished lesson 1 at all', 'opened the app the day after (D1 eligible)', 'D1 eligible', '% D1', 'turned it off on the phone', 'kept it loud on the phone'], `
    SELECT count(), countIf(why = 'finished'), countIf(why = 'reminder'), countIf(why IN ('declined', 'blocked')), countIf(ifNull(why, '') = '' AND due <= now()), countIf(tap), countIf(res), countIf(fint), countIf(fin),
      countIf(${R.can1('d0', 'td')} AND has(ds, addDays(d0, 1))), countIf(${R.can1('d0', 'td')}), ${R.pct(`countIf(${R.can1('d0', 'td')} AND has(ds, addDays(d0, 1)))`, `countIf(${R.can1('d0', 'td')})`)},
      countIf(off), countIf(loud)
    FROM (
      SELECT person_id, toDate(toTimeZone(minIf(timestamp, event = 'quiet_planned'), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, ${R.TODAY} AS td,
        groupUniqArrayIf(toDate(${IL}), ${OPEN}) AS ds, argMaxIf(${P('reason')}, timestamp, event = 'quiet_cancelled') AS why,
        addMinutes(maxIf(timestamp, event = 'quiet_planned'), toInt(60 * toFloat(argMaxIf(properties.hours_ahead, timestamp, event = 'quiet_planned')))) AS due,
        countIf(event = 'push_clicked' AND ${P('kind')} = 'quiet') > 0 AS tap, countIf(event = 'lesson_resumed' AND ${P('from')} = 'quiet_reminder') > 0 AS res,
        countIf(event = 'lesson_completed' AND ${P('quiet_tap')} = 'true') > 0 AS fint, countIf(event = 'lesson_completed') > 0 AS fin,
        countIf(event = 'notif_permission' AND ${P('before')} = 'provisional' AND ${P('permission')} = 'denied' AND ${P('via')} = 'phone') > 0 AS off,
        countIf(event = 'notif_permission' AND ${P('before')} = 'provisional' AND ${P('permission')} = 'granted' AND ${P('via')} = 'phone') > 0 AS loud
      FROM events WHERE (${OPEN} OR event IN ('quiet_planned', 'quiet_cancelled', 'push_clicked', 'lesson_resumed', 'lesson_completed', 'notif_permission'))
        AND timestamp >= toDateTime('2026-12-27 00:00:00') AND ${T} GROUP BY person_id HAVING countIf(event = 'quiet_planned') > 0
    ) WHERE c = 'IL'`);
  // 2. The hour for tomorrow asked once more, of someone whose reminder is off, at the end of the first lesson they
  // finish with a streak of two days or more (the same hour screen, with the streak on top). perm before = what the
  // phone's permission was when it asked: provisional = the quiet permission was in place.
  await section('השאלה על השעה, פעם נוספת כשהרצף חי (0.79, אפליקציית האייפון, ישראל): shown = ראו את המסך, chosen = בחרו שעה, skipped = "בלי תזכורת"',
    ['event', 'detail', 'events', 'people'], `
    SELECT event, multiIf(event = 'time_pick_chosen', ${P('option')}, event = 'time_pick_shown', concat('streak ', ${P('streak')}),
        event = 'reminder_ask_result', concat(${P('result')}, ', perm before ', ${P('perm_before')}), event = 'native_reminder_on', concat('perm before ', ${P('perm_before')}), '') AS detail,
      count(), uniq(person_id) FROM events
    WHERE ((event IN ('time_pick_shown', 'time_pick_chosen', 'time_pick_skipped') AND ${P('reask')} = 'true')
        OR (event IN ('reminder_ask_result', 'native_reminder_on', 'push_denied') AND ${P('from')} = 'time_reask'))
      AND timestamp >= toDateTime('2026-12-27 00:00:00') AND ${T} AND ${ILP} GROUP BY 1, 2 ORDER BY 1, 2`);
  // 0.87.0: one ready offer for tomorrow's reminder instead of three hours (config.oneOfferTest, ask1 = 'one' | 'base'), the
  // iPhone app, the end of lesson 1. Primary: % with the reminder on among those who saw the screen; guard: D1 of the same
  // people. Before it (27-30.12): 497 saw the three hours, 178 skipped, 242 ended with the reminder on (49%).
  await section('הצעה אחת לתזכורת (0.87, A/B, אפליקציית האייפון, ישראל): מי שראה את המסך בסוף שיעור 1. one = הצעה אחת, base = שלוש שעות',
    ['ask1', 'saw the screen', 'said yes / picked an hour', 'skipped', 'refused on the phone', 'reminder on', '% on of those who saw', 'opened "another hour"', ...R.HEAD], `
    SELECT g, count(), countIf(ch), countIf(sk), countIf(dn), countIf(ron), ${R.pct('countIf(ron)', 'count()')}, countIf(mo), ${R.cols('d0', 'ds', 'td')} FROM (
      SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c, ${R.TODAY} AS td, groupUniqArrayIf(toDate(${IL}), ${OPEN}) AS ds,
        argMinIf(${P('ask1')}, timestamp, event = 'time_pick_shown' AND ${P('reask')} != 'true' AND ${P('reminders_on')} != 'true') AS g,
        countIf(event = 'time_pick_chosen' AND ${P('reask')} != 'true') > 0 AS ch, countIf(event = 'time_pick_skipped' AND ${P('reask')} != 'true') > 0 AS sk,
        countIf(event = 'push_denied' AND ${P('from')} = 'time_pick') > 0 AS dn, countIf(event = 'native_reminder_on' AND ${P('from')} = 'time_pick') > 0 AS ron, countIf(event = 'time_pick_more') > 0 AS mo
      FROM events WHERE (${OPEN} OR event IN ('time_pick_shown', 'time_pick_chosen', 'time_pick_skipped', 'time_pick_more', 'push_denied', 'native_reminder_on')) AND ${SINCE} AND ${T}
      GROUP BY person_id HAVING countIf(${OPEN}) > 0
    ) WHERE c = 'IL' AND g IN ('one', 'base') GROUP BY g ORDER BY g`);
})().catch((e) => { console.error(e.message); process.exit(1); });
