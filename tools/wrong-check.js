/* Wrong check (31.12.2026, Jonathan: a video on "the questions people get wrong most").
   Per question, in its current wording only (tools/wrong-check-since.json: when that wording went live): how many people
   from Israel answered it, and how many got it wrong on their very first answer. Team excluded. Counts only, no ids. */
'use strict';
const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
const PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');
const SINCE = require('./wrong-check-since.json');

async function hogql(query) {
  const r = await fetch(`${PH_API}/api/projects/${PROJECT}/query/`, {
    method: 'POST', headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' })
  });
  if (!r.ok) throw new Error(`PostHog answered ${r.status}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 400)}`);
  return (await r.json()).results || [];
}
const P = (k) => `toString(properties.${k})`;

(async () => {
  const team = await loadTeam(hogql);
  console.log(team.line());
  const T = team.not();
  const IL = `person_id IN (SELECT person_id FROM events WHERE event IN ('app_opened', 'day_started') AND timestamp >= toDateTime('2026-10-01 00:00:00') GROUP BY person_id HAVING argMin(toString(properties.$geoip_country_code), timestamp) = 'IL')`;
  // one group per go-live time, so an answer given to an older wording is never counted
  const byT = {};
  for (const [q, [t, , type]] of Object.entries(SINCE)) (byT[t] = byT[t] || []).push([q, type]);
  const cond = Object.entries(byT).map(([t, qs]) => `(timestamp >= toDateTime(${t}) AND ${P('question_id')} IN (${qs.map((x) => `'${x[0]}'`).join(',')}))`).join(' OR ');
  // the first answer ever to that question id decides; a person whose first answer was to an older wording is left out
  const FIRST = `SELECT person_id, ${P('question_id')} AS q, min(timestamp) AS t0,
      argMin(${P('correct')}, timestamp) AS ok, argMin(${P('option_index')}, timestamp) AS o,
      argMin(${P('pre')}, timestamp) AS pre, argMin(${P('guess')}, timestamp) AS g, argMin(${P('mode')}, timestamp) AS m, argMin(${P('status')}, timestamp) AS st,
      argMin(toFloatOrNull(${P('time_sec')}), timestamp) AS sec
    FROM events WHERE event = 'question_answered' AND timestamp >= toDateTime('2026-10-01 00:00:00') AND ${T} AND ${IL} GROUP BY person_id, q`;
  const cond2 = cond.replace(/timestamp >=/g, 't0 >=').split(P('question_id')).join('q');
  const all = await hogql(`SELECT uniq(person_id), count(), uniqIf(person_id, st NOT IN ('', 'null')) FROM (${FIRST}) WHERE ${cond2}`);
  console.log('people | first answers | people with a status:', all[0].join(' | '));
  const st = await hogql(`SELECT st, uniq(person_id), count(), round(100 * countIf(ok != 'true') / count()) FROM (${FIRST}) WHERE ${cond2} GROUP BY st ORDER BY 2 DESC LIMIT 20`);
  console.log('=== status | people | first answers | % wrong ==='); st.forEach((r) => console.log('  ' + r.join(' | ')));
  const PICK = "q IN ('2.1-n1','0.2-n1','Q09','0.2-v3-q1','2.1-q5','0.2-v3-q4','2.1-q6','0.2-v3-m2','0.2-v3-m1','0.2-v3-q2','Q10','2.1-q4','2.1-v2-q2','2.1-v2-q1')";
  // the status people chose at any time (it is asked after lesson 1), not only the one on the answer itself
  const ST = `SELECT person_id AS pid, argMax(${P('status')}, timestamp) AS s FROM events WHERE event = 'status_set' AND timestamp >= toDateTime('2026-10-01 00:00:00') GROUP BY person_id`;
  const by = await hogql(`SELECT q, if(s IN ('sadir', 'pre'), 'soldier', if(s = '' OR s IS NULL, 'unknown', s)) AS g, count(), countIf(ok != 'true'), min(toDate(t0)), countIf(toDate(t0) >= toDate('2026-12-28'))
    FROM (${FIRST}) f LEFT JOIN (${ST}) z ON f.person_id = z.pid WHERE (${cond2}) AND ${PICK} GROUP BY q, g ORDER BY q, 3 DESC`);
  console.log('=== q | who | n | wrong | from | since 28.12 ==='); by.forEach((r) => console.log('S ' + r.join(' | ')));
  const ord = await hogql(`SELECT q, pk, count() FROM (SELECT person_id, ${P('question_id')} AS q, min(timestamp) AS t0, argMin(${P('picked')}, timestamp) AS pk
    FROM events WHERE event = 'question_answered' AND ${P('question_id')} IN ('2.1-n1', '0.2-n1') AND timestamp >= toDateTime('2026-10-01 00:00:00') AND ${T} AND ${IL} GROUP BY person_id, q)
    WHERE ${cond2} GROUP BY q, pk ORDER BY q, 3 DESC LIMIT 60`);
  console.log('=== order questions: what people built ==='); ord.forEach((r) => console.log('O ' + r.join(' | ')));
})().catch((e) => { console.error(e); process.exit(1); });
