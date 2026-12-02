/* Apple Ads check (2.12.2026, Jonathan: "איך אפשר לדעת אם האנשים האלה איכותיים... ספציפית מהאפל אדס").
   Do the people who came to the iPhone app while the Apple Ads test ran (from 30.11) finish lesson 1 and come back?
   Two ways, both printed:
     1. by time: every new person from Israel in the iPhone app since 22.11, one row each (no ids), next to the days and
        hours Apple Ads recorded installs. A guess, because ads, videos and friends land on the same days.
     2. exact, from iPhone app 1.0.1: the app asks Apple (AdServices) once whether the install came from an ad, and sends
        install_attribution with apple_ads true/false (person property apple_ads). Empty until 1.0.1 is in the store.
   Counts and times only, never an id (the Actions log of this repository is public). Team devices are left out. */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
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
  if (!rows.length) console.log('  (none)');
};
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const CTRY = "toString(properties.$geoip_country_code)";
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const OPEN = "event IN ('app_opened', 'day_started')";
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const FROM = process.env.FROM_DAY && /^\d{4}-\d\d-\d\d$/.test(process.env.FROM_DAY) ? process.env.FROM_DAY : '2026-11-22';
const ADS_START = "toDateTime('2026-11-30 14:00:00', 'Asia/Jerusalem')"; // first spend on 30.11 (none at 14:15)

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Apple Ads check. Now (Israel): ${now[0] && now[0][0]}. New iPhone-app people from Israel since ${FROM}.`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());

  // one row per person whose first open ever was in the iPhone app, in Israel, since FROM
  const P = `
    SELECT p.person_id AS pid, p.t0 AS t0, p.d0 AS d0, p.ds AS ds,
      coalesce(l.st, 0) AS st, coalesce(l.nfin, 0) AS nfin, coalesce(l.l1, 0) AS l1, coalesce(r.rem, 0) AS rem,
      coalesce(a.has, 0) AS has_a, a.aa AS aa, a.kw AS kw, toDate(toTimeZone(now(), 'Asia/Jerusalem')) AS td
    FROM (
      SELECT person_id, min(timestamp) AS t0, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0,
        argMin(${CTRY}, timestamp) AS c, argMin(${IOS_APP}, timestamp) AS ia, groupUniqArray(toDate(${IL})) AS ds
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) p
    LEFT JOIN (
      SELECT person_id, countIf(event = 'lesson_started') > 0 AS st, countIf(event = 'lesson_completed') AS nfin,
        countIf(event = 'lesson_completed') > 0 AS l1
      FROM events WHERE event IN ('lesson_started', 'lesson_completed') AND ${SINCE} AND ${T} GROUP BY person_id
    ) l ON p.person_id = l.person_id
    LEFT JOIN (
      SELECT person_id, countIf(event IN ('native_reminder_on', 'push_subscribed')) > 0 AS rem
      FROM events WHERE event IN ('native_reminder_on', 'push_subscribed') AND ${SINCE} AND ${T} GROUP BY person_id
    ) r ON p.person_id = r.person_id
    LEFT JOIN (
      SELECT person_id, 1 AS has, argMax(toString(properties.apple_ads), timestamp) AS aa, argMax(toString(properties.keyword_id), timestamp) AS kw
      FROM events WHERE event = 'install_attribution' AND ${SINCE} AND ${T} GROUP BY person_id
    ) a ON p.person_id = a.person_id
    WHERE p.c = 'IL' AND p.ia AND p.d0 >= toDate('${FROM}')`;

  print('כל אדם חדש מישראל באפליקציה באייפון (שורה לאדם, בלי מזהה)',
    ['first open (Israel)', 'while ads ran', 'started a lesson', 'lessons finished', 'came back next day', 'days active', 'last day seen', 'reminder on', 'apple_ads (1.0.1+)'], await hogql(`
    SELECT formatDateTime(toTimeZone(t0, 'Asia/Jerusalem'), '%d.%m %H:%i'), if(t0 >= ${ADS_START}, 'yes', 'no'),
      if(st, 'yes', 'no'), nfin,
      if(d0 > addDays(td, -2), 'not yet', if(has(ds, addDays(d0, 1)), 'YES', 'no')), length(ds),
      formatDateTime(arrayMax(ds), '%d.%m'), if(rem, 'yes', 'no'), if(has_a = 0, '-', if(kw != '' AND kw != 'null', concat(aa, ' kw ', kw), aa))
    FROM (${P}) ORDER BY t0`));

  print('לפי יום ראשון: חדשים מישראל באייפון', ['first day', 'new', 'started', 'finished 1+', 'finished 3+', 'reminder on', 'came back next day (full day passed)', 'active 2+ days'], await hogql(`
    SELECT formatDateTime(d0, '%d.%m'), count(), countIf(st), countIf(l1), countIf(nfin >= 3), countIf(rem),
      if(d0 > addDays(any(td), -2), 'not yet', toString(countIf(has(ds, addDays(d0, 1))))), countIf(length(ds) >= 2)
    FROM (${P}) GROUP BY d0 ORDER BY d0`));

  print('לפני המודעות מול בזמן המודעות (חדשים מישראל באייפון)', ['period', 'days', 'new', 'new per day', 'started', 'finished 1+', '% finished', 'D1 eligible', 'came back next day', '% D1'], await hogql(`
    SELECT g, uniq(d0), count(), round(count() / greatest(uniq(d0), 1), 1), countIf(st), countIf(l1), round(100 * countIf(l1) / count()),
      countIf(d0 <= addDays(td, -2)), countIf(d0 <= addDays(td, -2) AND has(ds, addDays(d0, 1))),
      if(countIf(d0 <= addDays(td, -2)) = 0, null, round(100 * countIf(d0 <= addDays(td, -2) AND has(ds, addDays(d0, 1))) / countIf(d0 <= addDays(td, -2))))
    FROM (SELECT *, if(t0 >= ${ADS_START}, '2 while ads ran (30.11 14:00+)', '1 before ads') AS g FROM (${P})) GROUP BY g ORDER BY g`));

  print('מדויק (מגרסה 1.0.1 של האפליקציה): מה אפל ענתה', ['apple_ads', 'people', 'started', 'finished 1+', 'came back next day (full day passed)', 'active 2+ days'], await hogql(`
    SELECT aa, count(), countIf(st), countIf(l1), countIf(d0 <= addDays(td, -2) AND has(ds, addDays(d0, 1))), countIf(length(ds) >= 2)
    FROM (${P}) WHERE has_a = 1 GROUP BY aa ORDER BY aa`));

  print('כל אירועי install_attribution (כולל מי שהתקין לפני 1.0.1 ועדכן)', ['apple_ads', 'conversion', 'events', 'people', 'first', 'last'], await hogql(`
    SELECT toString(properties.apple_ads), toString(properties.conversion_type), count(), uniq(person_id),
      formatDateTime(min(${IL}), '%d.%m %H:%i'), formatDateTime(max(${IL}), '%d.%m %H:%i')
    FROM events WHERE event = 'install_attribution' AND ${SINCE} AND ${T} GROUP BY 1, 2 ORDER BY 3 DESC`));
})().catch((e) => { console.error(e.message); process.exit(1); });
