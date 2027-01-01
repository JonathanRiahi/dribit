/* Partner deep check (27.12.2026, research "how do more people tap the link and open an account"):
   a closer read of the road to the trading-account offers than the partner section of Users check.
   What it adds: the funnel since the offers were locked behind points (app 0.74, 25.12), how many new people ever
   reach the points that open them, what people answer to the "do you have the deposit" question, who the people
   that saw the offers are (lessons done, status, platform, how many days in), and the weekly trend.
   Counts only, never an id (the Actions log of this repository is public). Team devices are left out (tools/team.js).
   One-off: runs on a push to its branch. Same secrets as the other reports. */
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
async function section(title, head, query) {
  try { print(title, head, await hogql(query)); } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 400)}`); }
}

const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const CTRY = "toString(properties.$geoip_country_code)";
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const OPEN = R.OPEN;
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const P = (k) => `toString(properties.${k})`;
const N = (k) => `toFloat(properties.${k})`;
// app 0.53 and later (partner_offer_seen), and 0.74 and later (the offers locked behind points, with popups)
const V53 = `match(${P('app_version')}, '^(0\\\\.(5[3-9]|[6-9][0-9])|[1-9])')`;
const V74 = `match(${P('app_version')}, '^(0\\\\.(7[4-9]|[89][0-9])|[1-9])')`;
const YES = (k) => `${P(k)} IN ('true', '1')`;

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Partner deep check (Israel time). Now: ${now[0] && now[0][0]}`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());

  // one row per person: day 0, country of the first open, ever used the iPhone app
  const PP = `
    SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, min(timestamp) AS t0,
      argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia
    FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id`;

  // 1. since the lock (app 0.74+, from 25.12): everyone from Israel who used that version, by platform
  await section('1. מאז הנעילה (גרסה 0.74 ומעלה, מ-25.12): אנשים מישראל לפי פלטפורמה',
    ['platform', 'used 0.74+', 'of them new since 25.12', 'finished a lesson', 'popup after a lesson', 'popup on a new day', 'popup "opened"',
      'popup: tapped lesson', 'popup: tapped later', 'popup: tapped see offers', 'unlocked (vip_unlocked)', 'profile card drawn LOCKED', 'profile card drawn OPEN',
      'lesson-end card LOCKED', 'lesson-end card OPEN', 'an offer really on screen', 'opened an offer', 'answered the deposit question', 'answered yes', 'tapped a link'], `
    SELECT if(p.ia, 'iPhone app', 'web/other') AS plat, count(), countIf(p.d0 >= toDate('2026-12-25')),
      countIf(e.fin), countIf(e.pa), countIf(e.pb), countIf(e.po), countIf(e.tl), countIf(e.tla), countIf(e.ts), countIf(e.un),
      countIf(e.plock), countIf(e.popen), countIf(e.tvl), countIf(e.tvo), countIf(e.seen), countIf(e.oo), countIf(e.sc), countIf(e.scy), countIf(e.lk)
    FROM (
      SELECT person_id,
        countIf(event = 'lesson_completed') > 0 AS fin,
        countIf(event = 'vip_popup_shown' AND ${P('kind')} = 'after') > 0 AS pa,
        countIf(event = 'vip_popup_shown' AND ${P('kind')} = 'back') > 0 AS pb,
        countIf(event = 'vip_popup_shown' AND ${P('kind')} = 'open') > 0 AS po,
        countIf(event = 'vip_popup_tapped' AND ${P('action')} = 'lesson') > 0 AS tl,
        countIf(event = 'vip_popup_tapped' AND ${P('action')} = 'later') > 0 AS tla,
        countIf(event = 'vip_popup_tapped' AND ${P('action')} = 'see') > 0 AS ts,
        countIf(event = 'vip_unlocked') > 0 AS un,
        countIf(event = 'partner_profile_viewed' AND NOT ${YES('open')}) > 0 AS plock,
        countIf(event = 'partner_profile_viewed' AND ${YES('open')}) > 0 AS popen,
        countIf(event = 'partner_teaser_viewed' AND ${YES('locked')}) > 0 AS tvl,
        countIf(event = 'partner_teaser_viewed' AND NOT ${YES('locked')}) > 0 AS tvo,
        countIf(event = 'partner_offer_seen') > 0 AS seen,
        countIf(event = 'partner_offer_opened') > 0 AS oo,
        countIf(event = 'partner_selfcheck') > 0 AS sc,
        countIf(event = 'partner_selfcheck' AND ${P('answer')} = 'yes') > 0 AS scy,
        countIf(event = 'partner_link_clicked') > 0 AS lk
      FROM events WHERE ${V74} AND timestamp >= toDateTime('2026-12-25 00:00:00') AND ${T} GROUP BY person_id
    ) e JOIN (${PP}) p ON e.person_id = p.person_id
    WHERE p.c = 'IL' GROUP BY plat ORDER BY plat`);

  await section('1b. חלונות ההטבות (vip): מה הוצג ועל מה לחצו, לפי סוג (ישראל)', ['event', 'kind', 'action', 'points to go', 'events', 'people'], `
    SELECT event, ${P('kind')}, ${P('action')}, ${P('to_go_band')}, count(), uniq(person_id) FROM events
    WHERE event IN ('vip_popup_shown', 'vip_popup_tapped', 'vip_unlocked') AND ${CTRY} = 'IL' AND ${T}
    GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 5 DESC`);

  await section('1c. חלון ההטבות: ימי אדם שבהם הוצג חלון, והאם באותו יום גם סיימו שיעור אחריו (ישראל)',
    ['kind', 'person-days with the popup', 'finished a lesson later that day', '%'], `
    SELECT k, count(), countIf(tl > tp), ${R.pct('countIf(tl > tp)', 'count()')} FROM (
      SELECT person_id, toDate(${IL}) AS d, argMinIf(${P('kind')}, timestamp, event = 'vip_popup_shown') AS k,
        minIf(timestamp, event = 'vip_popup_shown') AS tp, maxIf(timestamp, event = 'lesson_completed') AS tl
      FROM events WHERE event IN ('vip_popup_shown', 'lesson_completed') AND ${V74} AND ${CTRY} = 'IL' AND ${T}
      GROUP BY person_id, d HAVING countIf(event = 'vip_popup_shown') > 0
    ) GROUP BY k ORDER BY k`);

  // 2. the deposit question before the link ("do you have X that you will not need in the coming years?")
  await section('2. שאלת הסכום לפני הקישור: תשובות לפי חברה ומקום (כל הזמן, בלי הצוות)', ['partner', 'place', 'answer', 'answers', 'people'], `
    SELECT ${P('partner_id')}, ${P('place')}, ${P('answer')}, count(), uniq(person_id) FROM events
    WHERE event = 'partner_selfcheck' AND ${SINCE} AND ${T} GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`);
  await section('2b. שאלת הסכום: אנשים (כל הזמן, בלי הצוות)',
    ['opened an offer', 'answered the question', 'answered yes at least once', 'only no', 'tapped a link', 'yes and tapped'], `
    SELECT countIf(oo), countIf(sc), countIf(scy), countIf(sc AND NOT scy), countIf(lk), countIf(scy AND lk) FROM (
      SELECT person_id, countIf(event IN ('partner_offer_opened', 'partner_more_opened')) > 0 AS oo, countIf(event = 'partner_selfcheck') > 0 AS sc,
        countIf(event = 'partner_selfcheck' AND ${P('answer')} = 'yes') > 0 AS scy, countIf(event = 'partner_link_clicked') > 0 AS lk
      FROM events WHERE event IN ('partner_offer_opened', 'partner_more_opened', 'partner_selfcheck', 'partner_link_clicked') AND ${SINCE} AND ${T}
      GROUP BY person_id)`);

  // 3. how many new people ever reach the points that open the offers (500), by the period of their first open
  const REACH = `
    SELECT p.d0 AS d0, p.ia AS ia, coalesce(x.ls, 0) AS ls, coalesce(x.xp, 0) AS xp, coalesce(x.l51, 0) AS l51, x.t500 AS t500, p.t0 AS t0, coalesce(x.days, 0) AS days, x.last AS last
    FROM (${PP}) p LEFT JOIN (
      SELECT person_id, uniqIf(${P('lesson_id')}, event = 'lesson_completed') AS ls, max(${N('xp_total')}) AS xp,
        countIf(event = 'lesson_completed' AND ${P('lesson_id')} = '5.1') > 0 AS l51,
        minIf(timestamp, ${N('xp_total')} >= 500) AS t500, uniq(toDate(${IL})) AS days, max(timestamp) AS last
      FROM events WHERE ${SINCE} AND ${T} GROUP BY person_id
    ) x ON p.person_id = x.person_id WHERE p.c = 'IL'`;
  await section('3. כמה חדשים מישראל מגיעים ל-500 נקודות (הנעילה), לפי תקופת הפתיחה הראשונה',
    ['first open', 'people', 'iPhone app', 'finished 1+ lesson', '2+', '3+', '4+', '5+', '6+', '10+', 'points 100+', '250+', '400+', '500+ (unlock)', 'or lesson 5.1 done', 'median days to 500'], `
    SELECT g, count(), countIf(ia), countIf(ls >= 1), countIf(ls >= 2), countIf(ls >= 3), countIf(ls >= 4), countIf(ls >= 5), countIf(ls >= 6), countIf(ls >= 10),
      countIf(xp >= 100), countIf(xp >= 250), countIf(xp >= 400), countIf(xp >= 500), countIf(xp >= 500 OR l51),
      round(quantileIf(0.5)(dateDiff('hour', t0, t500) / 24, xp >= 500), 1)
    FROM (${REACH}) ARRAY JOIN arrayFilter(y -> y != '', ['0 all since 1.10', if(d0 >= toDate('2026-11-19'), '1 all since 19.11', ''),
      if(d0 >= toDate('2026-11-19') AND d0 < toDate('2026-12-03'), '2 19.11-2.12', ''), if(d0 >= toDate('2026-12-03') AND d0 < toDate('2026-12-25'), '3 3.12-24.12', ''),
      if(d0 >= toDate('2026-12-25'), '4 25.12+', ''), if(d0 >= toDate('2026-11-19') AND ia, '5 iPhone app since 19.11', ''),
      if(d0 >= toDate('2026-11-19') AND d0 <= addDays(toDate(toTimeZone(now(), 'Asia/Jerusalem')), -14), '6 since 19.11, at least 14 days old', '')]) AS g
    GROUP BY g ORDER BY g`);
  await section('3b. מי פעיל עכשיו (ישראל): לפי כמה נקודות יש לו היום', ['window', 'people', 'points under 100', '100-249', '250-499', '500+ or lesson 5.1 (offers open)'], `
    SELECT g, count(), countIf(xp < 100 AND NOT l51), countIf(xp >= 100 AND xp < 250 AND NOT l51), countIf(xp >= 250 AND xp < 500 AND NOT l51), countIf(xp >= 500 OR l51)
    FROM (${REACH}) ARRAY JOIN arrayFilter(y -> y != '', [if(last >= now() - INTERVAL 7 DAY, '1 active in the last 7 days', ''),
      if(last >= now() - INTERVAL 14 DAY, '2 active in the last 14 days', ''), if(last >= now() - INTERVAL 30 DAY, '3 active in the last 30 days', ''), '4 everyone since 1.10']) AS g
    GROUP BY g ORDER BY g`);

  // 4. who the people that had an offer on the screen are (since 0.53): lessons done at that moment, status, platform, day
  const SEEN = `
    SELECT s.person_id AS person_id, s.ld AS ld, s.st AS st, s.dn AS dn, s.ios AS ios, coalesce(a.oo, 0) AS oo, coalesce(a.sc, 0) AS sc, coalesce(a.scy, 0) AS scy, coalesce(a.lk, 0) AS lk
    FROM (
      SELECT person_id, argMin(${N('lessons_done')}, timestamp) AS ld, argMin(${P('status')}, timestamp) AS st, argMin(${N('day_n')}, timestamp) AS dn, max(${IOS_APP}) AS ios
      FROM events WHERE event = 'partner_offer_seen' AND ${CTRY} = 'IL' AND ${T} GROUP BY person_id
    ) s LEFT JOIN (
      SELECT person_id, countIf(event IN ('partner_offer_opened', 'partner_more_opened')) > 0 AS oo, countIf(event = 'partner_selfcheck') > 0 AS sc,
        countIf(event = 'partner_selfcheck' AND ${P('answer')} = 'yes') > 0 AS scy, countIf(event = 'partner_link_clicked') > 0 AS lk
      FROM events WHERE event IN ('partner_offer_opened', 'partner_more_opened', 'partner_selfcheck', 'partner_link_clicked') AND ${V53} AND ${T} GROUP BY person_id
    ) a ON s.person_id = a.person_id`;
  const seenBy = (title, expr) => section(title, ['group', 'had an offer on screen', 'opened an offer', 'answered the question', 'answered yes', 'tapped a link'], `
    SELECT ${expr} AS g, count(), countIf(oo), countIf(sc), countIf(scy), countIf(lk) FROM (${SEEN}) GROUP BY g ORDER BY g`);
  await seenBy('4a. מי ראה הצעה על המסך (מגרסה 0.53, ישראל): לפי כמה שיעורים סיים עד אז',
    "multiIf(ld < 1, '0 lessons', ld < 3, '1-2 lessons', ld < 6, '3-5 lessons', ld < 10, '6-9 lessons', '10+ lessons')");
  await seenBy('4b. מי ראה הצעה על המסך: לפי סטטוס', "if(st = '' OR st = 'null', '(no status)', st)");
  await seenBy('4c. מי ראה הצעה על המסך: לפי פלטפורמה', "if(ios, 'iPhone app', 'web/other')");
  await seenBy('4d. מי ראה הצעה על המסך: ביום כמה מאז הפתיחה הראשונה',
    "multiIf(dn < 1, 'day 0', dn < 2, 'day 1', dn < 7, 'days 2-6', dn < 30, 'days 7-29', 'day 30+')");

  // 5. the taps on a partner link, in groups. Never a row per tap or per person: a date, a status and a number of points
  // side by side can point at one person, and this log is public.
  await section('5. לחיצות על קישור (בלי הצוות), לפי שבוע (מיום ראשון) וחברה', ['week from', 'partner', 'taps', 'people'], `
    SELECT toString(toStartOfWeek(toDate(${IL}), 0)), ${P('partner_id')}, count(), uniq(person_id)
    FROM events WHERE event = 'partner_link_clicked' AND ${SINCE} AND ${T} GROUP BY 1, 2 ORDER BY 1, 2`);
  await section('5b. האנשים שלחצו על קישור: מה קרה איתם אחר כך, יחד',
    ['people who tapped', 'tapped on their first day', 'finished 1+ lesson', 'finished 3+ lessons', 'active on a later day after the tap'], `
    SELECT count(), countIf(td = d0), countIf(ls >= 1), countIf(ls >= 3), countIf(aft > 0) FROM (
      SELECT k.person_id AS pid, toDate(toTimeZone(any(k.tk), 'Asia/Jerusalem')) AS td,
        toDate(toTimeZone(minIf(e.timestamp, e.event IN ('app_opened', 'day_started')), 'Asia/Jerusalem')) AS d0,
        uniqIf(toString(e.properties.lesson_id), e.event = 'lesson_completed') AS ls,
        countIf(e.event IN ('app_opened', 'day_started') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) > toDate(toTimeZone(k.tk, 'Asia/Jerusalem'))) AS aft
      FROM events e JOIN (
        SELECT person_id, min(timestamp) AS tk FROM events WHERE event = 'partner_link_clicked' AND ${SINCE} AND ${T} GROUP BY person_id
      ) k ON e.person_id = k.person_id
      WHERE e.timestamp >= toDateTime('2026-10-01 00:00:00') GROUP BY k.person_id)`);

  // 6. the weekly trend (Sunday to Saturday, Israel)
  await section('6. לפי שבוע (ראשון עד שבת, ישראל): פעילים, ראו הצעה על המסך, פתחו, ענו, לחצו',
    ['week from', 'active people', 'profile card drawn open', 'profile card drawn locked', 'an offer on screen (0.53+)', 'opened an offer', 'answered the question', 'answered yes', 'tapped a link'], `
    SELECT toString(toStartOfWeek(toDate(${IL}), 0)) AS w, uniqIf(person_id, ${OPEN}), uniqIf(person_id, event = 'partner_profile_viewed' AND ${YES('open')}),
      uniqIf(person_id, event = 'partner_profile_viewed' AND NOT ${YES('open')}), uniqIf(person_id, event = 'partner_offer_seen'),
      uniqIf(person_id, event IN ('partner_offer_opened', 'partner_more_opened')), uniqIf(person_id, event = 'partner_selfcheck'),
      uniqIf(person_id, event = 'partner_selfcheck' AND ${P('answer')} = 'yes'), uniqIf(person_id, event = 'partner_link_clicked')
    FROM events WHERE (${OPEN} OR event LIKE 'partner_%') AND timestamp >= toDateTime('2026-11-15 00:00:00') AND ${CTRY} = 'IL' AND ${T}
    GROUP BY w ORDER BY w`);

  // 7. the card at the end of lesson 0.5 (the first place the offers show): seen and tapped, before and since the lock
  await section('7. הכרטיס בסוף שיעור (0.5 ואחרים): ראו ולחצו, לפני הנעילה ומאז', ['version', 'lesson', 'card seen (people)', 'of them locked', 'tapped (people)'], `
    SELECT if(${V74}, '0.74+', 'before 0.74'), ${P('lesson_id')}, uniqIf(person_id, event = 'partner_teaser_viewed'),
      uniqIf(person_id, event = 'partner_teaser_viewed' AND ${YES('locked')}), uniqIf(person_id, event = 'partner_teaser_tapped')
    FROM events WHERE event IN ('partner_teaser_viewed', 'partner_teaser_tapped') AND ${CTRY} = 'IL' AND ${T} GROUP BY 1, 2 ORDER BY 1, 3 DESC`);

  // 8. status of everyone from Israel since 19.11 (last status sent), and how far each group got
  await section('8. לפי סטטוס (ישראל, חדשים מאז 19.11): כמה, כמה סיימו שיעור, כמה הגיעו ל-500 נקודות, כמה ראו הצעה ופתחו',
    ['status', 'people', 'finished 1+ lesson', '3+ lessons', '500+ points', 'had an offer on screen', 'opened an offer', 'tapped a link'], `
    SELECT if(x.st = '' OR x.st = 'null', '(no status)', x.st) AS g, count(), countIf(x.ls >= 1), countIf(x.ls >= 3), countIf(x.xp >= 500), countIf(x.seen), countIf(x.oo), countIf(x.lk)
    FROM (${PP}) p JOIN (
      SELECT person_id, argMax(${P('status')}, timestamp) AS st, uniqIf(${P('lesson_id')}, event = 'lesson_completed') AS ls, max(${N('xp_total')}) AS xp,
        countIf(event = 'partner_offer_seen') > 0 AS seen, countIf(event IN ('partner_offer_opened', 'partner_more_opened')) > 0 AS oo, countIf(event = 'partner_link_clicked') > 0 AS lk
      FROM events WHERE ${SINCE} AND ${T} GROUP BY person_id
    ) x ON p.person_id = x.person_id
    WHERE p.c = 'IL' AND p.d0 >= toDate('2026-11-19') GROUP BY g ORDER BY 2 DESC`);

  // 9. trust: who opened "who we are", and how it overlaps with opening an offer
  await section('9. "מי אנחנו" (about_opened) מול פתיחת הצעה (ישראל, כל הזמן)', ['opened "who we are"', 'opened an offer', 'both', 'tapped a link and opened "who we are"'], `
    SELECT countIf(ab), countIf(oo), countIf(ab AND oo), countIf(ab AND lk) FROM (
      SELECT person_id, countIf(event = 'about_opened') > 0 AS ab, countIf(event IN ('partner_offer_opened', 'partner_more_opened')) > 0 AS oo, countIf(event = 'partner_link_clicked') > 0 AS lk
      FROM events WHERE event IN ('about_opened', 'partner_offer_opened', 'partner_more_opened', 'partner_link_clicked') AND ${SINCE} AND ${CTRY} = 'IL' AND ${T} GROUP BY person_id)`);

  // 10. new people from Israel per week of first open (for the forecast): how far each week's people got
  await section('10. חדשים מישראל לפי שבוע הפתיחה הראשונה (ראשון עד שבת): כמה, אייפון, שיעורים, 500 נקודות, ראו הצעה',
    ['week from', 'new people', 'iPhone app', 'finished 1+ lesson', '3+ lessons', '6+ lessons', '500+ points or 5.1'], `
    SELECT toString(toStartOfWeek(d0, 0)) AS w, count(), countIf(ia), countIf(ls >= 1), countIf(ls >= 3), countIf(ls >= 6), countIf(xp >= 500 OR l51)
    FROM (${REACH}) WHERE d0 >= toDate('2026-11-15') GROUP BY w ORDER BY w`);

  // 11. how long an opened offer stays in front of the person: seconds from opening an offer to their next event
  await section('11. כמה זמן נשארים על הצעה פתוחה: שניות מפתיחת הצעה עד האירוע הבא של אותו אדם (מגרסה 0.53)',
    ['partner', 'opens with a later event', 'median sec', 'under 5 sec', '5-20 sec', '20-60 sec', '60+ sec'], `
    SELECT pid, count(), round(quantile(0.5)(gap)), countIf(gap < 5), countIf(gap >= 5 AND gap < 20), countIf(gap >= 20 AND gap < 60), countIf(gap >= 60) FROM (
      SELECT o.pid AS pid, o.t AS t, min(dateDiff('second', o.t, n.timestamp)) AS gap
      FROM (SELECT person_id, timestamp AS t, ${P('partner_id')} AS pid FROM events WHERE event = 'partner_offer_opened' AND ${V53} AND ${CTRY} = 'IL' AND ${T}) o
      JOIN (SELECT person_id, timestamp FROM events WHERE ${SINCE} AND event NOT IN ('partner_offer_opened', 'partner_offer_seen') AND ${T}) n
        ON o.person_id = n.person_id
      WHERE n.timestamp > o.t
      GROUP BY o.person_id, o.pid, o.t
    ) GROUP BY pid ORDER BY 2 DESC`);

  // 12. 0.78: the question above the offers, the link-first layout and "how did it go?" (empty until 0.78 is live)
  await section('12. מגרסה 0.78: השאלה "איפה אתם עומדים היום?" לפי מקום (בלי הצוות)', ['place', 'saw the question (people)', 'answered (people)', 'want', 'afraid', 'later', 'compare'], `
    SELECT ${P('place')}, uniqIf(person_id, event = 'partner_stand_seen'), uniqIf(person_id, event = 'partner_stand_answered'),
      uniqIf(person_id, event = 'partner_stand_answered' AND ${P('answer')} = 'want'), uniqIf(person_id, event = 'partner_stand_answered' AND ${P('answer')} = 'afraid'),
      uniqIf(person_id, event = 'partner_stand_answered' AND ${P('answer')} = 'later'), uniqIf(person_id, event = 'partner_stand_answered' AND ${P('answer')} = 'compare')
    FROM events WHERE event IN ('partner_stand_seen', 'partner_stand_answered') AND ${SINCE} AND ${T} GROUP BY 1 ORDER BY 2 DESC`);
  await section('12b. מגרסה 0.78: מה מפחיד, מתי יהיה כסף, ובקשות עזרה (בלי הצוות)', ['event', 'answer or from', 'events', 'people'], `
    SELECT event, if(event = 'partner_help_tapped', ${P('from')}, if(event = 'partner_followup_stuck', ${P('where')}, ${P('answer')})), count(), uniq(person_id) FROM events
    WHERE event IN ('partner_fear_answered', 'partner_when_answered', 'partner_help_tapped', 'partner_followup_shown', 'partner_followup_answered', 'partner_followup_stuck')
      AND ${SINCE} AND ${T} GROUP BY 1, 2 ORDER BY 1, 3 DESC`);
  await section('12c. מגרסה 0.78: לחיצות על קישור לפי התשובה לשאלה ולפי המבנה (בלי הצוות)', ['link first', 'answer at the tap', 'partner', 'taps', 'people'], `
    SELECT ${P('link_first')}, ${P('stand')}, ${P('partner_id')}, count(), uniq(person_id) FROM events
    WHERE event = 'partner_link_clicked' AND ${SINCE} AND ${T} GROUP BY 1, 2, 3 ORDER BY 4 DESC`);
})().catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
