/* Lesson funnel (10.12.2026): of the new people from Israel since 21.11 (first open on or after 21.11, team left out),
   how many started and how many finished each lesson, in the order of the path (data/lessons.json of main, 10.12).
   Counts only (the Actions log of this repository is public). */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');

const PATH = [['0.2', 9], ['2.1', 9], ['0.5', 9], ['0.3', 9], ['0.1', 9], ['0.4', 9], ['2.2', 2], ['2.3', 2], ['3.1', 3], ['3.2', 3],
  ['6.4', 6], ['6.3', 6], ['6.2', 6], ['10.1', 10], ['7.4', 10], ['1.3', 4], ['4.1', 4], ['4.2', 4], ['1.4', 4], ['4.3', 4], ['4.4', 4],
  ['3.3', 4], ['4.5', 4], ['4.6', 4], ['1.2', 5], ['5.3', 5], ['5.1', 5], ['6.5', 5], ['5.2', 5], ['5.5', 5], ['1.1', 1], ['1.5', 1],
  ['6.1', 1], ['7.1', 7], ['7.2', 7], ['7.3', 7], ['5.4', 7], ['7.5', 7], ['10.2', 8], ['8.1', 8], ['8.2', 8]];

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
const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '-');

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const team = await loadTeam(hogql);
  const T = team.not();
  const OPEN = "event IN ('app_opened', 'day_started')";
  const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
  const COH = `
    SELECT person_id, max(ios) AS ia FROM (
      SELECT person_id, (toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app') AS ios, timestamp,
        toString(properties.$geoip_country_code) AS c
      FROM events WHERE ${OPEN} AND ${SINCE} AND ${T}
    ) GROUP BY person_id
    HAVING toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) >= toDate('2026-11-21') AND argMin(c, timestamp) = 'IL'`;
  for (const [label, filt] of [['all new IL', '1'], ['iPhone app only', 'ia']]) {
    const base = await hogql(`SELECT count() FROM (${COH}) WHERE ${filt}`);
    const n = Number(base[0][0]);
    const rows = await hogql(`
      SELECT toString(e.properties.lesson_id) AS lid, uniqIf(e.person_id, e.event = 'lesson_started'), uniqIf(e.person_id, e.event = 'lesson_completed')
      FROM events e INNER JOIN (SELECT person_id FROM (${COH}) WHERE ${filt}) c ON e.person_id = c.person_id
      WHERE e.event IN ('lesson_started', 'lesson_completed') AND e.timestamp >= toDateTime('2026-11-20 00:00:00') AND ${team.not('e.')}
      GROUP BY lid`);
    const m = new Map(rows.map((r) => [String(r[0]), [Number(r[1]), Number(r[2])]]));
    console.log(`\n=== Lesson funnel, ${label}: new people from Israel since 21.11 = ${n} ===`);
    console.log('  # | lesson | unit | started | % started | finished | % finished | finished of started');
    PATH.forEach(([id, u], i) => {
      const [s, f] = m.get(id) || [0, 0];
      console.log(`  ${i + 1} | ${id} | ${u} | ${s} | ${pct(s, n)} | ${f} | ${pct(f, n)} | ${pct(f, s)}`);
    });
    const other = [...m.keys()].filter((k) => !PATH.some(([id]) => id === k));
    if (other.length) console.log('  not on the path: ' + other.map((k) => `${k} ${m.get(k).join('/')}`).join(', '));
    const sk = await hogql(`
      SELECT toString(e.properties.unit_id), uniq(e.person_id) FROM events e INNER JOIN (SELECT person_id FROM (${COH}) WHERE ${filt}) c ON e.person_id = c.person_id
      WHERE e.event = 'skip_test_passed' AND e.timestamp >= toDateTime('2026-11-20 00:00:00') AND ${team.not('e.')} GROUP BY 1 ORDER BY 1`);
    console.log('  passed a unit skip test (unit: people): ' + (sk.length ? sk.map((r) => `${r[0]}: ${r[1]}`).join(', ') : 'none'));
  }
})().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
