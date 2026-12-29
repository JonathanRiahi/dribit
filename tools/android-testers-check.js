/* Android testers check (29.12.2026): who opens the Google Play (TWA) app, without names.
   The TWA opens https://jonathanriahi.github.io/dribit/?source=android, so a person counts as an Android-app person
   if any event carries source=android / acquisition_source=android or a current_url with source=android.
   Prints per anonymous person (short id only): first seen, last seen, active days since 19.12, lessons completed since 19.12,
   country, team device. No endpoints, keys or free text (the Actions log is public). */
'use strict';
const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
async function api(p, body) {
  const r = await fetch(PH_API + p, { method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`PostHog ${p} answered ${r.status}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 200)}`);
  return r.json();
}
const hogql = async (q) => ((await api(`/api/projects/${PROJECT}/query/`, { query: { kind: 'HogQLQuery', query: q }, refresh: 'force_blocking' })).results || []);
const IL = (x) => `toTimeZone(${x}, 'Asia/Jerusalem')`;
const ANDROID = `(toString(properties.source) = 'android' OR toString(properties.acquisition_source) = 'android' OR toString(properties.$current_url) LIKE '%source=android%')`;
(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const rows = await hogql(`
    WITH a AS (SELECT DISTINCT person_id FROM events WHERE timestamp >= toDateTime('2026-11-01 00:00:00') AND ${ANDROID})
    SELECT substring(toString(e.person_id), 1, 8),
      toString(toDate(min(${IL('e.timestamp')}))),
      toString(max(${IL('e.timestamp')})),
      uniqIf(toDate(${IL('e.timestamp')}), e.timestamp >= toDateTime('2026-12-19 00:00:00')),
      countIf(e.event = 'lesson_completed' AND e.timestamp >= toDateTime('2026-12-19 00:00:00')),
      argMin(toString(e.properties.$geoip_country_code), e.timestamp),
      maxIf(1, e.event = 'team_device' AND toString(e.properties.on) = 'true'),
      countIf(e.timestamp >= toDateTime('2026-12-19 00:00:00') AND ${ANDROID.replace(/properties/g, 'e.properties')})
    FROM events e WHERE e.person_id IN (SELECT person_id FROM a) AND e.timestamp >= toDateTime('2026-11-01 00:00:00')
    GROUP BY e.person_id ORDER BY 3 DESC LIMIT 200`);
  console.log('=== Android-app people (since 1.11) ===');
  console.log('  id | first day IL | last event IL | active days since 19.12 | lessons done since 19.12 | country | team | android events since 19.12');
  for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === '' ? '-' : String(x))).join(' | '));
  const il = rows.filter((r) => r[5] === 'IL');
  const since = il.filter((r) => Number(r[3]) > 0);
  console.log(`\nIL Android people: ${il.length}; active on any day since 19.12: ${since.length}; 2+ days: ${since.filter((r) => Number(r[3]) >= 2).length}; 3+ days: ${since.filter((r) => Number(r[3]) >= 3).length}; team devices among IL: ${il.filter((r) => Number(r[6]) === 1).length}`);
  const ev = await hogql(`
    WITH a AS (SELECT DISTINCT person_id FROM events WHERE timestamp >= toDateTime('2026-11-01 00:00:00') AND ${ANDROID})
    SELECT substring(toString(person_id), 1, 8), event, count(), uniq(toDate(${IL('timestamp')})), toString(max(${IL('timestamp')})),
      argMax(toString(properties.$os), timestamp), argMax(toString(properties.standalone), timestamp)
    FROM events WHERE person_id IN (SELECT person_id FROM a) AND timestamp >= toDateTime('2026-12-19 00:00:00')
      AND toString(properties.$geoip_country_code) IN ('IL', '')
    GROUP BY 1, 2 ORDER BY 1, 3 DESC LIMIT 300`);
  console.log('\n=== Events since 19.12 of those people (id | event | count | days | last IL | os | standalone) ===');
  for (const r of ev) console.log('  ' + r.map((x) => (x === null || x === '' ? '-' : String(x))).join(' | '));
})().catch((e) => { console.error(e.message); process.exit(1); });
