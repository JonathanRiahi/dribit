/* Offer read (30.12.2026, research "how do more people tap the offer link and open an account"):
   the road from the locked benefits card to a link tap, cut by lock state, by the answer to "where do you stand today",
   by the grant question's "invest" path, and what people do right after an offer is in front of them.
   People, not events. Counts only, never an id (the Actions log of this repository is public). Team devices left out.
   Section 9 (0.86.2) is the watch after the benefits card opened to everyone on 30.12: by join day, how many saw an
   offer and how many came back the next day (the definition of tools/retention-def.js).
   Runs by hand (Actions > Offer read) or on a push to its branch. Changes nothing in the app. */
'use strict';
const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');
async function api(pathname, body) {
  const r = await fetch(PH_API + pathname, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`PostHog ${pathname} answered ${r.status}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 300)}`);
  return r.json();
}
async function hogql(query) { return (await api(`/api/projects/${PROJECT}/query/`, { query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' })).results || []; }
async function section(title, head, query) {
  try { const rows = await hogql(query); console.log(`\n=== ${title} ===\n  ${head.join(' | ')}`); for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === '' ? '-' : String(x))).join(' | ')); }
  catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 500)}`); }
}
const P = (k) => `toString(properties.${k})`;
const YES = (k) => `${P(k)} IN ('true', '1')`;
// windows in UTC. G: 28.12 19:22 IL (0.81: the question above the offers, link first, the grant question). L: 29.12 02:18 IL (lock at 250 points).
const G = "timestamp >= toDateTime('2026-12-28 17:22:00')";
const L = "timestamp >= toDateTime('2026-12-29 00:18:00')";
const ALL = "timestamp >= toDateTime('2026-10-01 00:00:00')";
(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  console.log('Offer read. Now (IL): ' + (await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`))[0][0]);
  const team = await loadTeam(hogql); const T = team.not(); console.log(team.line());

  await section('1. card at the end of a lesson since 28.12 19:22 IL: by lesson and lock state (people)', ['lesson', 'locked', 'saw the card', 'tapped it'], `
    SELECT ${P('lesson_id')}, ${P('locked')}, uniqIf(person_id, event = 'partner_teaser_viewed'), uniqIf(person_id, event = 'partner_teaser_tapped')
    FROM events WHERE event IN ('partner_teaser_viewed', 'partner_teaser_tapped') AND ${G} AND ${T} GROUP BY 1, 2 ORDER BY 1, 2`);
  await section('1b. same card, all time before 25.12 (no lock): by lesson (people)', ['lesson', 'saw the card', 'tapped it'], `
    SELECT ${P('lesson_id')}, uniqIf(person_id, event = 'partner_teaser_viewed'), uniqIf(person_id, event = 'partner_teaser_tapped')
    FROM events WHERE event IN ('partner_teaser_viewed', 'partner_teaser_tapped') AND ${ALL} AND timestamp < toDateTime('2026-12-25 11:30:00') AND ${T} GROUP BY 1 ORDER BY 2 DESC`);
  await section('1c. taps that open the offers sheet since 28.12 19:22 IL: by lesson and where from (people)', ['lesson', 'from', 'taps', 'people'], `
    SELECT ${P('lesson_id')}, ${P('from')}, count(), uniq(person_id) FROM events WHERE event = 'partner_teaser_tapped' AND ${G} AND ${T} GROUP BY 1, 2 ORDER BY 4 DESC`);

  await section('2. "where do you stand today" since 28.12 19:22 IL: answers by place', ['place', 'answer', 'answers', 'people'], `
    SELECT ${P('place')}, ${P('answer')}, count(), uniq(person_id) FROM events WHERE event = 'partner_stand_answered' AND ${G} AND ${T} GROUP BY 1, 2 ORDER BY 1, 4 DESC`);
  await section('2b. people who saw the question, by their LAST answer, and what else they did (since 28.12 19:22 IL)', ['last answer (- = none)', 'people', 'offer on screen', 'opened an offer', 'tapped a link', 'tapped help'], `
    SELECT a, count(), countIf(seen), countIf(op), countIf(lk), countIf(help) FROM (
      SELECT person_id, argMaxIf(${P('answer')}, timestamp, event = 'partner_stand_answered') AS a, countIf(event = 'partner_stand_seen') > 0 AS ss,
        countIf(event = 'partner_offer_seen') > 0 AS seen, countIf(event = 'partner_offer_opened') > 0 AS op, countIf(event = 'partner_link_clicked') > 0 AS lk, countIf(event = 'partner_help_tapped') > 0 AS help
      FROM events WHERE event IN ('partner_stand_seen', 'partner_stand_answered', 'partner_offer_seen', 'partner_offer_opened', 'partner_link_clicked', 'partner_help_tapped') AND ${G} AND ${T}
      GROUP BY person_id HAVING ss) GROUP BY a ORDER BY 2 DESC`);
  await section('2c. follow-up answers: what is scary / when will there be money (since 28.12 19:22 IL)', ['event', 'answer', 'answers', 'people'], `
    SELECT event, ${P('answer')}, count(), uniq(person_id) FROM events WHERE event IN ('partner_fear_answered', 'partner_when_answered') AND ${G} AND ${T} GROUP BY 1, 2 ORDER BY 1, 4 DESC`);
  await section('2d. people who saw the question: by lessons done at that moment (since 28.12 19:22 IL)', ['lessons done', 'saw (people)', 'answered (people)'], `
    SELECT multiIf(toFloat(properties.lessons_done) < 1, '0', toFloat(properties.lessons_done) < 3, '1-2', toFloat(properties.lessons_done) < 6, '3-5', '6+'),
      uniqIf(person_id, event = 'partner_stand_seen'), uniqIf(person_id, event = 'partner_stand_answered')
    FROM events WHERE event IN ('partner_stand_seen', 'partner_stand_answered') AND ${G} AND ${T} GROUP BY 1 ORDER BY 1`);

  await section('3. grant question, the "invest" road since 28.12 19:22 IL (people, each step among those who answered invest)',
    ['answered invest', 'tapped the lesson button', 'started lesson 2.4', 'finished lesson 2.4', 'saw the end card of 2.4', 'opened the offers sheet', 'offer on screen', 'opened an offer', 'tapped a link'], `
    SELECT countIf(inv), countIf(inv AND tp), countIf(inv AND st), countIf(inv AND fin), countIf(inv AND tv), countIf(inv AND tt), countIf(inv AND seen), countIf(inv AND op), countIf(inv AND lk) FROM (
      SELECT person_id, countIf(event = 'grant_answered' AND ${P('answer')} = 'invest') > 0 AS inv, countIf(event = 'grant_lesson_tapped' AND ${P('answer')} = 'invest') > 0 AS tp,
        countIf(event = 'lesson_started' AND ${P('lesson_id')} = '2.4') > 0 AS st, countIf(event = 'lesson_completed' AND ${P('lesson_id')} = '2.4') > 0 AS fin,
        countIf(event = 'partner_teaser_viewed' AND ${P('lesson_id')} = '2.4') > 0 AS tv, countIf(event = 'partner_teaser_tapped') > 0 AS tt,
        countIf(event = 'partner_offer_seen') > 0 AS seen, countIf(event = 'partner_offer_opened') > 0 AS op, countIf(event = 'partner_link_clicked') > 0 AS lk
      FROM events WHERE ${G} AND ${T} AND event IN ('grant_answered', 'grant_lesson_tapped', 'lesson_started', 'lesson_completed', 'partner_teaser_viewed', 'partner_teaser_tapped', 'partner_offer_seen', 'partner_offer_opened', 'partner_link_clicked')
      GROUP BY person_id)`);
  await section('3b. lesson 2.4 since 28.12 19:22 IL, everyone (people)', ['started', 'finished', 'median minutes of finishers'], `
    SELECT uniqIf(person_id, event = 'lesson_started'), uniqIf(person_id, event = 'lesson_completed'), round(quantileIf(0.5)(toFloat(properties.duration_sec), event = 'lesson_completed') / 60, 1)
    FROM events WHERE event IN ('lesson_started', 'lesson_completed') AND ${P('lesson_id')} = '2.4' AND ${G} AND ${T}`);
  await section('3c. grant question: answers by the size of the grant on screen and by army status (people, since 28.12 19:22 IL)', ['answer', 'grant band', 'status', 'people'], `
    SELECT ${P('answer')}, ${P('grant_band')}, ${P('status')}, uniq(person_id) FROM events WHERE event = 'grant_answered' AND ${G} AND ${T} GROUP BY 1, 2, 3 ORDER BY 1, 4 DESC`);
  await section('3d. the slider "how much of the grant to invest": where people left it (events / people, since 28.12 19:22 IL)', ['share of the grant', 'events', 'people'], `
    SELECT ${P('share')}, count(), uniq(person_id) FROM events WHERE event = 'grant_example_moved' AND ${G} AND ${T} GROUP BY 1 ORDER BY 3 DESC`);

  await section('4. benefits card drawn LOCKED since 29.12 02:18 IL (250 points): by points still missing (people)', ['points to go', 'people'], `
    SELECT ${P('to_go_band')}, uniq(person_id) FROM events WHERE event = 'partner_profile_viewed' AND NOT (${YES('open')}) AND ${L} AND ${T} GROUP BY 1 ORDER BY 2 DESC`);
  await section('4b. people who saw the card locked since 29.12 02:18 IL, and what happened later (people)', ['saw it locked', 'finished a lesson after', 'unlocked later', 'offer on screen', 'opened an offer', 'tapped a link'], `
    SELECT count(), countIf(fin), countIf(unl), countIf(seen), countIf(op), countIf(lk) FROM (
      SELECT e.person_id AS pid, countIf(e.event = 'lesson_completed' AND e.timestamp > k.t) > 0 AS fin, countIf(e.event = 'vip_unlocked' AND e.timestamp > k.t) > 0 AS unl,
        countIf(e.event = 'partner_offer_seen' AND e.timestamp > k.t) > 0 AS seen, countIf(e.event = 'partner_offer_opened' AND e.timestamp > k.t) > 0 AS op, countIf(e.event = 'partner_link_clicked' AND e.timestamp > k.t) > 0 AS lk
      FROM events e JOIN (SELECT person_id, min(timestamp) AS t FROM events WHERE event = 'partner_profile_viewed' AND NOT (${YES('open')}) AND ${L} AND ${T} GROUP BY person_id) k ON e.person_id = k.person_id
      WHERE e.${L} GROUP BY pid)`);
  await section('4c. the unlock since 28.12 19:22 IL: how it opened, and what the people did after it (people)', ['opened by', 'people', 'saw the "opened" window', 'tapped "see the benefits"', 'offer on screen after', 'opened an offer', 'tapped a link'], `
    SELECT u.b, count(), countIf(pw), countIf(see), countIf(seen), countIf(op), countIf(lk) FROM (
      SELECT e.person_id AS pid, countIf(e.event = 'vip_popup_shown' AND toString(e.properties.kind) = 'open') > 0 AS pw, countIf(e.event = 'vip_popup_tapped' AND toString(e.properties.kind) = 'open' AND toString(e.properties.action) = 'see') > 0 AS see,
        countIf(e.event = 'partner_offer_seen' AND e.timestamp >= k.t) > 0 AS seen, countIf(e.event = 'partner_offer_opened' AND e.timestamp >= k.t) > 0 AS op, countIf(e.event = 'partner_link_clicked' AND e.timestamp >= k.t) > 0 AS lk
      FROM events e JOIN (SELECT person_id, min(timestamp) AS t FROM events WHERE event = 'vip_unlocked' AND ${G} AND ${T} GROUP BY person_id) k ON e.person_id = k.person_id
      WHERE e.${G} GROUP BY pid) x
    JOIN (SELECT person_id, argMin(${P('by')}, timestamp) AS b FROM events WHERE event = 'vip_unlocked' AND ${G} AND ${T} GROUP BY person_id) u ON x.pid = u.person_id GROUP BY u.b ORDER BY 2 DESC`);
  await section('4d. benefit windows since 28.12 19:22 IL: shown and tapped, by kind and button', ['event', 'kind', 'button', 'events', 'people'], `
    SELECT event, ${P('kind')}, ${P('action')}, count(), uniq(person_id) FROM events WHERE event IN ('vip_popup_shown', 'vip_popup_tapped') AND ${G} AND ${T} GROUP BY 1, 2, 3 ORDER BY 2, 1, 5 DESC`);

  const who = (title, expr) => section(title, ['group', 'offer on screen', 'opened an offer', 'tapped a link'], `
    SELECT g, count(), countIf(op), countIf(lk) FROM (
      SELECT person_id, argMinIf(${expr}, timestamp, event = 'partner_offer_seen') AS g, countIf(event = 'partner_offer_seen') > 0 AS seen, countIf(event = 'partner_offer_opened') > 0 AS op, countIf(event = 'partner_link_clicked') > 0 AS lk
      FROM events WHERE event IN ('partner_offer_seen', 'partner_offer_opened', 'partner_link_clicked') AND ${G} AND ${T} GROUP BY person_id HAVING seen) GROUP BY g ORDER BY 2 DESC`);
  await who('5. who had an offer on screen since 28.12 19:22 IL: by where the app runs', P('surface'));
  await who('5b. by army status', P('status'));
  await who('5c. by lessons done when first seen', "multiIf(toFloat(properties.lessons_done) < 1, '0', toFloat(properties.lessons_done) < 3, '1-2', toFloat(properties.lessons_done) < 6, '3-5', '6+')");
  await who('5d. by day in the app when first seen (0 = first day)', "multiIf(toFloat(properties.day_n) < 1, 'day 0', toFloat(properties.day_n) < 2, 'day 1', toFloat(properties.day_n) < 7, 'days 2-6', 'day 7+')");
  await section('5e. how many different companies each person opened (since 28.12 19:22 IL)', ['companies opened', 'people'], `
    SELECT n, count() FROM (SELECT person_id, uniq(${P('partner_id')}) AS n FROM events WHERE event = 'partner_offer_opened' AND ${G} AND ${T} GROUP BY person_id) GROUP BY n ORDER BY n`);
  await section('5f. first company opened (since 28.12 19:22 IL)', ['company', 'people'], `
    SELECT f, count() FROM (SELECT person_id, argMin(${P('partner_id')}, timestamp) AS f FROM events WHERE event = 'partner_offer_opened' AND ${G} AND ${T} GROUP BY person_id) GROUP BY f ORDER BY 2 DESC`);

  const NEXT = (ev, extra) => `
    SELECT o.person_id AS person, o.t AS t, o.pid AS pid, min(dateDiff('second', o.t, n.timestamp)) AS gap, argMin(n.event, n.timestamp) AS nx
    FROM (SELECT person_id, timestamp AS t, ${P('partner_id')} AS pid FROM events WHERE event = '${ev}' AND ${G} AND ${T} ${extra || ''}) o
    JOIN (SELECT person_id, timestamp, event FROM events WHERE ${G} AND event NOT IN ('partner_offer_opened', 'partner_offer_seen', 'partner_stand_seen') AND ${T}) n ON o.person_id = n.person_id
    WHERE n.timestamp > o.t GROUP BY o.person_id, o.t, o.pid`;
  await section('6. an OPENED offer since 28.12 19:22 IL: seconds until the person\'s next event', ['company', 'opens', 'median sec', 'under 5', '5-20', '20-60', '60+'], `
    SELECT pid, count(), round(quantile(0.5)(gap)), countIf(gap < 5), countIf(gap >= 5 AND gap < 20), countIf(gap >= 20 AND gap < 60), countIf(gap >= 60) FROM (${NEXT('partner_offer_opened')}) GROUP BY pid ORDER BY 2 DESC`);
  await section('6b. what comes right after an opened offer (events)', ['next event', 'times', 'people'], `
    SELECT nx, count(), uniq(person) FROM (${NEXT('partner_offer_opened')}) GROUP BY nx ORDER BY 2 DESC LIMIT 15`);
  await section('6c. people who had offers on screen and opened none: what came right after the offers showed (their first time)', ['next event', 'people', 'median sec'], `
    SELECT nx, count(), round(quantile(0.5)(gap)) FROM (
      SELECT o.person_id AS person, min(dateDiff('second', o.t, n.timestamp)) AS gap, argMin(n.event, n.timestamp) AS nx
      FROM (SELECT person_id, min(timestamp) AS t FROM events WHERE event = 'partner_offer_seen' AND ${G} AND ${T} GROUP BY person_id
            HAVING person_id NOT IN (SELECT person_id FROM events WHERE event = 'partner_offer_opened' AND ${G})) o
      JOIN (SELECT person_id, timestamp, event FROM events WHERE ${G} AND event NOT IN ('partner_offer_opened', 'partner_offer_seen', 'partner_stand_seen') AND ${T}) n ON o.person_id = n.person_id
      WHERE n.timestamp > o.t GROUP BY o.person_id) GROUP BY nx ORDER BY 2 DESC LIMIT 15`);
  await section('6d. "who we are" and the offers since 28.12 19:22 IL (people)', ['offer on screen', 'of them opened "who we are"', 'opened an offer', 'of them opened "who we are"'], `
    SELECT countIf(seen), countIf(seen AND ab), countIf(op), countIf(op AND ab) FROM (
      SELECT person_id, countIf(event = 'partner_offer_seen') > 0 AS seen, countIf(event = 'partner_offer_opened') > 0 AS op, countIf(event = 'about_opened') > 0 AS ab
      FROM events WHERE event IN ('partner_offer_seen', 'partner_offer_opened', 'about_opened') AND ${ALL} AND ${T} GROUP BY person_id HAVING seen)`);
  await section('7. everything after a link tap, all time: came back to the app, and the "how did it go" window', ['event', 'detail', 'events', 'people'], `
    SELECT event, if(event = 'partner_link_returned', ${P('away_band')}, if(event = 'partner_followup_stuck', ${P('where')}, ${P('answer')})), count(), uniq(person_id) FROM events
    WHERE event IN ('partner_link_returned', 'partner_followup_shown', 'partner_followup_answered', 'partner_followup_stuck') AND ${ALL} AND ${T} GROUP BY 1, 2 ORDER BY 1, 4 DESC`);
  await section('8. new people per day since 26.12 (IL day of first open) and how far they got', ['day', 'new people', 'finished a lesson', 'saw the card locked', 'unlocked', 'offer on screen', 'opened an offer', 'tapped a link'], `
    SELECT d, count(), countIf(fin), countIf(lockedSeen), countIf(unl), countIf(seen), countIf(op), countIf(lk) FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d, countIf(event = 'lesson_completed') > 0 AS fin,
        countIf(event = 'partner_profile_viewed' AND NOT (${YES('open')})) > 0 AS lockedSeen, countIf(event = 'vip_unlocked') > 0 AS unl,
        countIf(event = 'partner_offer_seen') > 0 AS seen, countIf(event = 'partner_offer_opened') > 0 AS op, countIf(event = 'partner_link_clicked') > 0 AS lk
      FROM events WHERE ${ALL} AND ${T} GROUP BY person_id) WHERE d >= toDate('2026-12-26') GROUP BY d ORDER BY d`);

  // 9. the watch (0.86.2, Jonathan's card of 30.12 "לפתוח לכולם"): the benefits card is open to everyone, without the 250
  // points and without the points windows. Two things are read for 14 days: do more new people get an offer on screen,
  // and does the next-day return hold. By join day (Israel time, first open), people from Israel, team out.
  // Lock history: 25.12 13:30 IL locked at 500 points, 29.12 02:18 IL 250 points, 0.86.2 open to all.
  const R = require('./retention-def');
  const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
  const PEOPLE = `
    SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${R.OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${P('$geoip_country_code')}, timestamp, ${R.OPEN}) AS c,
      argMinIf(${IOS_APP}, timestamp, ${R.OPEN}) AS ios, groupUniqArrayIf(toDate(toTimeZone(timestamp, 'Asia/Jerusalem')), ${R.OPEN}) AS ds,
      countIf(event = 'lesson_completed') > 0 AS fin,
      countIf(event = 'partner_profile_viewed' AND NOT (${YES('open')})) > 0 AS cardLocked, countIf(event = 'partner_profile_viewed' AND ${YES('open')}) > 0 AS cardOpen,
      countIf(event = 'partner_teaser_viewed' AND NOT (${YES('locked')})) > 0 AS endCard,
      countIf(event = 'partner_offer_seen') > 0 AS seen, countIf(event = 'partner_offer_opened') > 0 AS op, countIf(event = 'partner_link_clicked') > 0 AS lk
    FROM events WHERE ${ALL} AND ${T} AND (${R.OPEN} OR event IN ('lesson_completed', 'partner_profile_viewed', 'partner_teaser_viewed', 'partner_offer_seen', 'partner_offer_opened', 'partner_link_clicked'))
    GROUP BY person_id HAVING countIf(${R.OPEN}) > 0`;
  const TD = R.TODAY;
  const WATCH_HEAD = ['join day', 'new people', 'finished a lesson', 'saw the profile card locked', 'saw it open', 'saw the open card at a lesson end', 'offer on screen', 'opened an offer', 'tapped a link', 'D1 eligible', 'D1 back', 'D1 %'];
  const watch = (cond) => `
    SELECT toString(d0), count(), countIf(fin), countIf(cardLocked), countIf(cardOpen), countIf(endCard), countIf(seen), countIf(op), countIf(lk),
      countIf(${R.can1('d0', TD)}), countIf(${R.d1('d0', 'ds', TD)}), ${R.pct(`countIf(${R.d1('d0', 'ds', TD)})`, `countIf(${R.can1('d0', TD)})`)}
    FROM (${PEOPLE}) WHERE c = 'IL' AND d0 >= toDate('2026-12-20') ${cond} GROUP BY d0 ORDER BY d0`;
  await section('9. the watch, by join day since 20.12: everyone from Israel (people)', WATCH_HEAD, watch(''));
  await section('9b. the same, iPhone app only', WATCH_HEAD, watch('AND ios'));
  await section('9c. the same in three blocks: 25-27.12 (500 points), 28-30.12 (250 points from 29.12), from 31.12 (open to all); Israel, everyone and iPhone app',
    ['block', 'surface', 'new people', 'finished a lesson', 'offer on screen', 'opened an offer', 'tapped a link', 'D1 eligible', 'D1 back', 'D1 %'], `
    SELECT multiIf(d0 <= toDate('2026-12-27'), '1. 25-27.12', d0 <= toDate('2026-12-30'), '2. 28-30.12', '3. from 31.12') AS blk, if(ios, 'iPhone app', 'web / Android') AS sf,
      count(), countIf(fin), countIf(seen), countIf(op), countIf(lk),
      countIf(${R.can1('d0', TD)}), countIf(${R.d1('d0', 'ds', TD)}), ${R.pct(`countIf(${R.d1('d0', 'ds', TD)})`, `countIf(${R.can1('d0', TD)})`)}
    FROM (${PEOPLE}) WHERE c = 'IL' AND d0 >= toDate('2026-12-25') GROUP BY blk, sf ORDER BY blk, sf`);
})().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
