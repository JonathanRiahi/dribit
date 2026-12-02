/* Users check (29.11.2026): how many people use the app in total, how many on the Android app,
   and how many open it each day (Israel time). Counts only (the Actions log of this repository is public).
   Team devices are left out (tools/team.js). Same secrets as the other reports. */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
const DAYS = /^\d{1,3}$/.test(process.env.DAYS || '') ? Number(process.env.DAYS) : 21;
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');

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
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const CTRY = "toString(properties.$geoip_country_code)";
const ANDROID_APP = "(toString(properties.source) = 'android' OR toString(properties.surface) = 'android_app')";
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const ANDROID_WEB = `(toString(properties.$os) = 'Android' AND NOT ${ANDROID_APP})`;
const OPEN = "event IN ('app_opened', 'day_started')";
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Users check, last ${DAYS} days (Israel time). Now: ${now[0] && now[0][0]}`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());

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

  // 2.12: who the Android app people are: country and hour of the first app open (bursts from abroad = Google's test devices?), lessons, known from the web before
  print('אנדרואיד (אפליקציה מ-Play): לפי מדינה ושעת הכניסה הראשונה לאפליקציה', ['country', 'first app open (IL hour)', 'people', 'started a lesson', 'finished 1+', 'were on the web before', 'opened on 2+ days'], await hogql(`
    SELECT a.c, formatDateTime(toStartOfHour(toTimeZone(a.t, 'Asia/Jerusalem')), '%d.%m %H:00') AS h, count(), countIf(coalesce(l.st, 0)), countIf(coalesce(l.fin, 0)),
      countIf(p.t0 < a.t - INTERVAL 1 HOUR), countIf(p.days >= 2) FROM (
      SELECT person_id, min(timestamp) AS t, argMin(${CTRY}, timestamp) AS c FROM events
      WHERE ${OPEN} AND ${SINCE} AND ${T} AND ${ANDROID_APP} GROUP BY person_id
    ) a LEFT JOIN (${PER}) p ON a.person_id = p.person_id LEFT JOIN (${LESSON}) l ON a.person_id = l.person_id
    GROUP BY a.c, h ORDER BY h, a.c`));

  // 2.12: are the Android app people from abroad real phones or test devices: same device shape, seconds inside, events
  print('אנדרואיד (אפליקציה מ-Play): לפי מדינה וסוג מכשיר (גרסת אנדרואיד, מסך, גרסת כרום), כמה שניות בפנים', ['country', 'android', 'screen', 'chrome', 'people', 'events per person (avg)', 'seconds inside (min)', 'seconds inside (max)', 'started a lesson'], await hogql(`
    SELECT c, osv, scr, br, count(), round(avg(n), 1), min(secs), max(secs), countIf(st) FROM (
      SELECT person_id, argMin(${CTRY}, timestamp) AS c, argMin(toString(properties.$os_version), timestamp) AS osv,
        argMin(concat(toString(properties.$screen_width), 'x', toString(properties.$screen_height)), timestamp) AS scr,
        argMin(toString(properties.$browser_version), timestamp) AS br, count() AS n,
        dateDiff('second', min(timestamp), max(timestamp)) AS secs, countIf(event = 'lesson_started') > 0 AS st
      FROM events WHERE ${SINCE} AND ${T} AND person_id IN (SELECT person_id FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} AND ${ANDROID_APP})
      GROUP BY person_id
    ) GROUP BY c, osv, scr, br ORDER BY c, count() DESC`));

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
    print(`${label} (ישראל): חדשים מול חוזרים`, ['group', 'people', 'IL', 'iPhone app', 'android web', 'started a lesson that day', 'finished a lesson that day'], await hogql(`
      SELECT if(toDate(toTimeZone(p.t0, 'Asia/Jerusalem')) = y.d, 'new', 'returning') AS g, count(), countIf(a.c = 'IL'), countIf(a.ia), countIf(a.aw AND NOT a.ia),
        countIf(a.st), countIf(a.fin)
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
  const COH = `
    SELECT p.d0 AS d0, p.c AS c, p.ia AS ia, p.ds AS ds, coalesce(l.st, 0) AS st, coalesce(l.fin, 0) AS fin, coalesce(l.nfin, 0) AS nfin,
      toDate(toTimeZone(now(), 'Asia/Jerusalem')) AS td
    FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c,
        max(${IOS_APP}) AS ia, groupUniqArray(toDate(${IL})) AS ds
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) p LEFT JOIN (
      SELECT person_id, countIf(event = 'lesson_started') > 0 AS st, countIf(event = 'lesson_completed') > 0 AS fin, countIf(event = 'lesson_completed') AS nfin
      FROM events WHERE event IN ('lesson_started', 'lesson_completed') AND ${SINCE} AND ${T} GROUP BY person_id
    ) l ON p.person_id = l.person_id
    WHERE p.d0 >= toDate('2026-11-19')`;
  print('מאז 19.11: אנשים חדשים לפי תקופה וקבוצה (D1 = נכנסו גם ביום שאחרי היום הראשון; רק מי שעבר אצלו יום מלא)',
    ['period', 'segment', 'new', 'started a lesson', 'finished 1+', 'finished 3+', 'D1 eligible', 'D1 came back', 'active 2+ days', 'D7+ eligible', 'came back day 7 or later'], await hogql(`
    SELECT b, g, count(), countIf(st), countIf(fin), countIf(nfin >= 3),
      countIf(d0 <= addDays(td, -2)), countIf(d0 <= addDays(td, -2) AND has(ds, addDays(d0, 1))), countIf(length(ds) >= 2),
      countIf(d0 <= addDays(td, -8)), countIf(d0 <= addDays(td, -8) AND arrayExists(x -> x >= addDays(d0, 7), ds))
    FROM (
      SELECT *, g FROM (${COH})
      ARRAY JOIN arrayFilter(x -> x != '', ['1 IL all', if(c = 'IL' AND ia, '2 IL iPhone app', ''), if(c = 'IL' AND NOT ia, '3 IL web', ''), if(c != 'IL', '4 abroad', '')]) AS g
      WHERE g != '1 IL all' OR c = 'IL'
    ) ARRAY JOIN arrayFilter(x -> x != '', ['1 all 19.11+', if(d0 >= toDate('2026-11-21'), '2 month goal 21.11+', ''),
        if(d0 <= toDate('2026-11-25'), '3 week 19-25.11', ''), if(d0 >= toDate('2026-11-26'), '4 week 26.11+', '')]) AS b
    GROUP BY b, g ORDER BY b, g`));

  print('מאז 19.11: חדשים מישראל לפי יום ראשון (כמה התחילו, סיימו, חזרו למחרת)', ['first day', 'new IL', 'iPhone app', 'started', 'finished 1+', 'came back next day', 'active 2+ days'], await hogql(`
    SELECT d0, count(), countIf(ia), countIf(st), countIf(fin), countIf(has(ds, addDays(d0, 1))), countIf(length(ds) >= 2)
    FROM (${COH}) WHERE c = 'IL' GROUP BY d0 ORDER BY d0`));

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
})().catch((e) => { console.error(e.message); process.exit(1); });
