/* Speed check (27.12.2026): how long real people wait from opening the app until its first screen (load_ms on app_opened:
   from the start of the page's load to the first render, without the phone's own start of the app before it).
   By place (iPhone app, browser...), first open or a return, app version, network.
   Prints counts and times only, never an id (the Actions log is public). Team devices are left out (tools/team.js).
   Run: node tools/speed-check.js (Actions > Speed check). Env DAYS (default 14). */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const DAYS = Math.min(90, Math.max(1, parseInt(process.env.DAYS, 10) || 14));
const { loadTeam } = require('./team');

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

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const team = await loadTeam(hogql);
  console.log(`Speed check, app_opened in Israel, last ${DAYS} days. ${team.line()}`);
  const MS = 'toFloat(properties.load_ms)';
  const FIRST = `if(toString(properties.fresh_device) = 'true', 'first open', 'return')`;
  const SURF = 'toString(properties.surface)';
  const BASE = `event = 'app_opened' AND timestamp >= now() - INTERVAL ${DAYS} DAY AND toString(properties.$geoip_country_code) = 'IL'
    AND ${MS} > 0 AND ${MS} < 120000`;
  const COLS = `count(), count(DISTINCT person_id), round(quantile(0.5)(${MS})), round(quantile(0.75)(${MS})), round(quantile(0.9)(${MS})),
    round(100 * countIf(${MS} > 1000) / count()), round(100 * countIf(${MS} > 2000) / count()), round(100 * countIf(${MS} > 3000) / count())`;
  const HEAD = ['opens', 'people', 'half within ms', '75% within', '90% within', '% over 1 s', '% over 2 s', '% over 3 s'];
  const section = async (title, dims, order, where) => {
    try {
      const names = dims.map((_, i) => `d${i}`);
      const rows = await hogql(`SELECT ${dims.map((d, i) => `${d[1]} AS d${i}`).join(', ')}, ${COLS} FROM events
        WHERE ${BASE} AND ${where} GROUP BY ${names.join(', ')} ORDER BY ${order} LIMIT 60`);
      console.log(`\n=== ${title} ===\n  ${dims.map((d) => d[0]).concat(HEAD).join(' | ')}`);
      for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === undefined ? '-' : String(x))).join(' | '));
    } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 300)}`); }
  };
  const users = team.not();
  const place = ['place', SURF], first = ['open', FIRST];
  await section('By place', [place, first], 'd0, d1', users);
  await section('By version, iPhone app', [['version', 'toString(properties.app_version)'], first], 'd0 DESC, d1', `${users} AND ${SURF} = 'ios_app'`);
  await section('By version, browser', [['version', 'toString(properties.app_version)'], first], 'd0 DESC, d1', `${users} AND ${SURF} != 'ios_app'`);
  await section('Before and since the review bank (0.64)', [place, ['bank', `if(toInt(splitByChar('.', toString(properties.app_version))[2]) >= 64, 'since 0.64', 'before')`], first], 'd0, d2, d1', users);
  await section('Source of the open', [place, ['source', 'toString(properties.source)']], 'd0, count() DESC', users);
  // where the waits pile up: a pile right after 1000 ms is the service worker's one-second wait for the network (sw.js)
  const step = ['ms from', `toInt(floor(least(${MS}, 4000) / 100) * 100)`];
  await section('Spread, iPhone app, returns', [step], 'd0', `${users} AND ${SURF} = 'ios_app' AND ${FIRST} = 'return'`);
  await section('Spread, iPhone app, first opens', [step], 'd0', `${users} AND ${SURF} = 'ios_app' AND ${FIRST} = 'first open'`);
  const fine = ['ms from', `toInt(floor(least(greatest(${MS}, 500), 2000) / 50) * 50)`];
  await section('Fine spread (50 ms), iPhone app, returns', [fine], 'd0', `${users} AND ${SURF} = 'ios_app' AND ${FIRST} = 'return'`);
  await section('Fine spread (50 ms), iPhone app, first opens', [fine], 'd0', `${users} AND ${SURF} = 'ios_app' AND ${FIRST} = 'first open'`);
  await section('By week (Sunday), iPhone app', [['week', `toString(toStartOfWeek(toTimeZone(timestamp, 'Asia/Jerusalem'), 0))`], first], 'd0, d1', `${users} AND ${SURF} = 'ios_app'`);
  const raw = async (title, head, query) => {
    try {
      const rows = await hogql(query);
      console.log(`\n=== ${title} ===\n  ${head.join(' | ')}`);
      for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === undefined ? '-' : String(x))).join(' | '));
    } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 300)}`); }
  };
  const Q = (x) => `round(quantile(0.5)(${x})), round(quantile(0.75)(${x})), round(quantile(0.9)(${x}))`;
  // a return on a newer version than the person's last open had to download the changed files before its first screen
  await raw('Returns in the iPhone app: the same version as last time, or a new one', ['version', 'opens', 'people', 'half within ms', '75% within', '90% within', '% over 2 s'], `
    SELECT if(prev = '', 'no earlier open in the window', if(prev = v, 'same version as last time', 'a new version since last time')) AS d0,
      count(), count(DISTINCT pid), ${Q('ms')}, round(100 * countIf(ms > 2000) / count())
    FROM (SELECT person_id AS pid, timestamp AS t, toFloat(properties.load_ms) AS ms, toString(properties.app_version) AS v, toString(properties.source) AS src,
        ${SURF} AS surf, toString(properties.fresh_device) AS fresh, toString(properties.$geoip_country_code) AS c,
        lagInFrame(toString(properties.app_version)) OVER (PARTITION BY person_id ORDER BY timestamp ASC ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS prev
      FROM events WHERE event = 'app_opened' AND timestamp >= now() - INTERVAL ${DAYS + 30} DAY AND ${users})
    WHERE t >= now() - INTERVAL ${DAYS} DAY AND surf = 'ios_app' AND fresh != 'true' AND src NOT IN ('update', 'reload') AND c = 'IL' AND ms > 0 AND ms < 120000
    GROUP BY d0 ORDER BY d0`);
  // one line per person: their usual wait on a return (the median of their own opens)
  await raw('People by their own usual wait on a return, iPhone app', ['usual wait', 'people', 'their opens'], `
    SELECT multiIf(m < 1000, '1. under 1 s', m < 1500, '2. 1 to 1.5 s', m < 2000, '3. 1.5 to 2 s', m < 3000, '4. 2 to 3 s', '5. 3 s or more') AS d0, count(), sum(n)
    FROM (SELECT person_id, quantile(0.5)(${MS}) AS m, count() AS n FROM events WHERE ${BASE} AND ${users} AND ${SURF} = 'ios_app' AND ${FIRST} = 'return' GROUP BY person_id)
    GROUP BY d0 ORDER BY d0`);
  // does a slow first open lose people? New iPhone app people since the App Store launch, by the wait of their first open.
  // Read with care: a slow line is often a bad place to learn in (a base, a bus), so the wait is not the only difference.
  const IL = (x) => `toTimeZone(${x}, 'Asia/Jerusalem')`, DAY = (x) => `toDate(${IL(x)})`;
  const NEWP = `SELECT person_id AS pid, min(timestamp) AS t0, argMin(${MS}, timestamp) AS ms, argMin(${SURF}, timestamp) AS surf,
      argMin(toString(properties.$geoip_country_code), timestamp) AS c
    FROM events WHERE event = 'app_opened' AND timestamp >= toDateTime('2026-09-01 00:00:00') AND ${users} GROUP BY person_id`;
  await raw('New iPhone app people since 19.11 by the wait of their first open: what happened next', ['first wait', 'people', 'started a lesson that day', '%', 'finished a lesson that day', '%', 'D1 eligible', 'D1 back', 'D1 %'], `
    SELECT multiIf(ms < 1000, '1. under 1 s', ms < 1500, '2. 1 to 1.5 s', ms < 2500, '3. 1.5 to 2.5 s', '4. 2.5 s or more') AS d0, count(),
      countIf(st), round(100 * countIf(st) / count()), countIf(fin), round(100 * countIf(fin) / count()),
      countIf(d0day <= addDays(td, -2)), countIf(d0day <= addDays(td, -2) AND has(ds, addDays(d0day, 1))),
      if(countIf(d0day <= addDays(td, -2)) = 0, NULL, round(100 * countIf(d0day <= addDays(td, -2) AND has(ds, addDays(d0day, 1))) / countIf(d0day <= addDays(td, -2))))
    FROM (SELECT n.pid AS pid, any(n.ms) AS ms, ${DAY('any(n.t0)')} AS d0day, toDate(${IL('now()')}) AS td,
        countIf(e.event = 'lesson_started' AND ${DAY('e.timestamp')} = ${DAY('n.t0')}) > 0 AS st,
        countIf(e.event = 'lesson_completed' AND ${DAY('e.timestamp')} = ${DAY('n.t0')}) > 0 AS fin,
        groupUniqArrayIf(${DAY('e.timestamp')}, e.event IN ('app_opened', 'day_started')) AS ds
      FROM events e INNER JOIN (${NEWP}) n ON e.person_id = n.pid
      WHERE e.timestamp >= toDateTime('2026-11-19 00:00:00') AND n.t0 >= toDateTime('2026-11-19 00:00:00', 'Asia/Jerusalem') AND n.c = 'IL' AND n.surf = 'ios_app' AND n.ms > 0 AND n.ms < 120000
      GROUP BY n.pid)
    GROUP BY d0 ORDER BY d0`);
  // the trip a new browser makes from dribit.app to the old address and back, to bring progress along (0.32, 17.11)
  await raw('The trip to the old address: progress brought to dribit.app, by week', ['week', 'trips that brought progress'], `
    SELECT toString(toStartOfWeek(toTimeZone(timestamp, 'Asia/Jerusalem'), 0)) AS d0, count() FROM events
    WHERE event = 'progress_moved' AND timestamp >= toDateTime('2026-11-15 00:00:00') GROUP BY d0 ORDER BY d0`);
  await raw('First opens in a browser at dribit.app, by week (each made the trip)', ['week', 'first opens'], `
    SELECT toString(toStartOfWeek(toTimeZone(timestamp, 'Asia/Jerusalem'), 0)) AS d0, count() FROM events
    WHERE event = 'app_opened' AND timestamp >= toDateTime('2026-11-15 00:00:00') AND ${users} AND toString(properties.fresh_device) = 'true'
      AND toString(properties.$host) = 'dribit.app' AND ${SURF} IN ('browser', 'in_app_browser') GROUP BY d0 ORDER BY d0`);
  if (team.people) await section('Spread, iPhone app, team', [step], 'd0', `NOT (${users}) AND ${SURF} = 'ios_app'`);
  if (team.people) await section('Team devices', [place, first], 'd0, d1', `NOT (${users})`);
})().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
