/* One-off read for the experiments sheet: the share card of the discharge calculator "כמה יישאר לך בשחרור?" (0.58.0,
   10.12) from its merge until 31.12. Measurement only. Israel, team out. Counts only, never an id (public log). */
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
const P = (k) => `toString(properties.${k})`;
const RANGE = "timestamp >= toDateTime('2026-12-10 15:40:00', 'Asia/Jerusalem') AND timestamp < toDateTime('2027-01-01 00:00:00', 'Asia/Jerusalem')";
const OPEN = "event IN ('app_opened', 'day_started')";
(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());
  const IL = `person_id IN (SELECT person_id FROM events WHERE ${OPEN} AND timestamp >= toDateTime('2026-10-01 00:00:00') AND ${T} GROUP BY person_id HAVING argMin(toString(properties.$geoip_country_code), timestamp) = 'IL')`;
  const r = await hogql(`
    SELECT countIf(got), countIf(cl), countIf(done), countIf(cancel), countIf(fail) FROM (
      SELECT person_id,
        countIf(event IN ('tool_used', 'tool_completed') AND ${P('tool_id')} = 'left_at_discharge') > 0 AS got,
        countIf(event = 'share_clicked' AND ${P('from')} = 'left_tool') > 0 AS cl,
        countIf((event = 'share_completed' AND ${P('from')} = 'left_tool') OR (event = 'share_clicked' AND ${P('from')} = 'left_tool' AND ${P('method')} = 'wa_link')) > 0 AS done,
        countIf(event = 'share_cancelled' AND ${P('from')} = 'left_tool') > 0 AS cancel,
        countIf(event = 'share_failed' AND ${P('from')} = 'left_tool') > 0 AS fail
      FROM events WHERE ${RANGE} AND ${T} AND ${IL} GROUP BY person_id)`);
  console.log('\n=== share card, 10.12 15:40 to 31.12 (Israel, team out) ===');
  console.log('  got a result | tapped share | shared | cancelled | failed');
  console.log('  ' + r[0].join(' | '));
  const n = await hogql(`
    SELECT
      uniqIf(person_id, event = 'first_open' AND ${P('ref')} IN ('share_left', 'lp_share_left')),
      uniqIf(distinct_id, event = 'landing_view' AND (${P('source')} = 'share_left' OR ${P('utm_source')} = 'share_left'))
    FROM events WHERE ${RANGE} AND ${T}`);
  console.log('\n=== arrivals from a friend\'s share card (all countries, team out) ===');
  console.log('  new people with ref share_left | landing visits with source share_left');
  console.log('  ' + n[0].join(' | '));
  const d = await hogql(`
    SELECT toString(toDate(toTimeZone(timestamp, 'Asia/Jerusalem'))) AS day, toString(properties.$geoip_country_code) AS c, ${P('ref')} AS ref,
      toString(properties.$browser) AS br, toString(properties.$os) AS os, uniq(person_id)
    FROM events WHERE ${RANGE} AND ${T} AND event = 'first_open' AND ${P('ref')} IN ('share_left', 'lp_share_left') GROUP BY day, c, ref, br, os ORDER BY day`);
  console.log('\n=== those new people, by day ===');
  console.log('  day | country | ref | browser | os | people');
  for (const x of d) console.log('  ' + x.map((v) => v || '-').join(' | '));
})().catch((e) => { console.error(e.message || e); process.exit(1); });
