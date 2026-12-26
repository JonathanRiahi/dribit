/* One-off read for the weekly meeting: the weeks 13-19.12 and 20-26.12.2026 by platform. Counts only (public log),
   Israel, team out, definitions from tools/retention-def.js. Lives on its branch only, not for main. */
'use strict';
const KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');
const R = require('./retention-def');
async function hogql(query) {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://eu.posthog.com/api/projects/${PROJECT}/query/`, {
      method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' })
    });
    if (r.ok) return (await r.json()).results || [];
    if (r.status < 500 || i >= 2) throw new Error(`${r.status}: ${(await r.text()).slice(0, 300)}`);
    await new Promise((ok) => setTimeout(ok, 5000));
  }
}
const P = (k) => `toString(properties.${k})`;
const DAY = R.DAY();
const IOS = `(${P('source')} = 'ios' OR ${P('surface')} = 'ios_app')`;
const AND = `(${P('source')} = 'android' OR ${P('surface')} = 'android_app')`;
const WEEK = (d) => `if(${d} >= toDate('2026-12-20'), '20-26.12', '13-19.12')`;
(async () => {
  const T = (await loadTeam(hogql)).not();
  console.log('Now (IL):', (await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`))[0][0]);
  const PPL = `
    SELECT person_id, min(timestamp) AS t0, ${R.DAY('min(timestamp)')} AS d0, argMin(${P('$geoip_country_code')}, timestamp) AS c,
      groupUniqArray(${DAY}) AS ds, argMin(${P('$os')}, timestamp) AS os,
      multiIf(max(${IOS}), '1 iPhone app', max(${AND}), '2 Android Play app', os = 'Android', '3 Android browser', os = 'iOS', '4 iPhone browser', '5 other browser') AS pf
    FROM events WHERE ${R.OPEN} AND timestamp >= toDateTime('2026-10-01 00:00:00') AND ${T} GROUP BY person_id`;
  const LES = `
    SELECT person_id, countIf(event = 'lesson_started') > 0 AS st, countIf(event = 'lesson_completed') > 0 AS fin,
      minIf(${DAY}, event = 'lesson_completed') AS fl
    FROM events WHERE event IN ('lesson_started', 'lesson_completed') AND timestamp >= toDateTime('2026-10-01 00:00:00') AND ${T} GROUP BY person_id`;
  const SRC = `
    SELECT person_id, argMin(${P('acquisition_source')}, timestamp) AS src FROM events
    WHERE timestamp >= toDateTime('2026-12-13 00:00:00', 'Asia/Jerusalem') AND ${P('acquisition_source')} NOT IN ('', 'null') AND ${T} GROUP BY person_id`;
  const NEW = `SELECT p.*, coalesce(l.st, 0) AS st, coalesce(l.fin, 0) AS fin, (coalesce(l.fin, 0) AND l.fl = p.d0) AS fin0, coalesce(s.src, '') AS src, ${R.TODAY} AS td, ${WEEK('p.d0')} AS w
    FROM (${PPL}) p LEFT JOIN (${LES}) l ON p.person_id = l.person_id LEFT JOIN (${SRC}) s ON p.person_id = s.person_id
    WHERE p.c = 'IL' AND p.d0 >= toDate('2026-12-13') AND p.d0 <= toDate('2026-12-26')`;
  const E1 = R.can1('d0', 'td'), B1 = R.d1('d0', 'ds', 'td'), E7 = R.can7('d0', 'td'), W1 = R.w1('d0', 'ds', 'td');
  const secs = [
    ['NEW by week and platform', ['week', 'platform', 'new', 'started', 'finished 1+', 'finished on day 0', 'D1 eligible', 'D1 back', 'eligible & fin0', 'back & fin0', 'week1 eligible', 'week1 back'],
      `SELECT w, pf, count(), countIf(st), countIf(fin), countIf(fin0), countIf(${E1}), countIf(${B1}), countIf(${E1} AND fin0), countIf(${B1} AND fin0), countIf(${E7}), countIf(${W1})
       FROM (${NEW}) GROUP BY w, pf ORDER BY w, pf`],
    ['NEW 20-26.12 by day and platform', ['day', 'platform', 'new', 'started', 'finished 1+', 'D1 back'],
      `SELECT d0, pf, count(), countIf(st), countIf(fin), countIf(${B1}) FROM (${NEW}) WHERE w = '20-26.12' GROUP BY d0, pf ORDER BY d0, pf`],
    ['NEW by platform and source', ['week', 'platform', 'source', 'new'],
      `SELECT w, pf, src, count() FROM (${NEW}) GROUP BY w, pf, src ORDER BY w, pf, src`],
    ['ACTIVE in the week (IL at first open)', ['week', 'platform', 'opened', 'new', 'returning', 'returning who finished a lesson that week'],
      `SELECT a.w, p.pf, count(), countIf(${WEEK('p.d0')} = a.w AND p.d0 >= toDate('2026-12-13')), countIf(NOT (${WEEK('p.d0')} = a.w AND p.d0 >= toDate('2026-12-13'))),
         countIf(NOT (${WEEK('p.d0')} = a.w AND p.d0 >= toDate('2026-12-13')) AND a.f)
       FROM (SELECT person_id, ${WEEK(DAY)} AS w, countIf(event = 'lesson_completed') > 0 AS f, countIf(${R.OPEN}) AS o FROM events
         WHERE (${R.OPEN} OR event = 'lesson_completed') AND timestamp >= toDateTime('2026-12-13 00:00:00', 'Asia/Jerusalem') AND ${DAY} <= toDate('2026-12-26') AND ${T}
         GROUP BY person_id, w HAVING o > 0) a JOIN (${PPL}) p ON a.person_id = p.person_id WHERE p.c = 'IL' GROUP BY a.w, p.pf ORDER BY a.w, p.pf`]
  ];
  const out = await Promise.all(secs.map(([, , q]) => hogql(q).catch((e) => [[`FAILED ${e.message}`]])));
  secs.forEach(([t, h], i) => { console.log(`\n=== ${t} ===\n  ${h.join(' | ')}`); for (const r of out[i]) console.log('  ' + r.map((x) => (x === '' || x === null ? '-' : String(x))).join(' | ')); });
})().catch((e) => { console.error(e.message); process.exit(1); });
