/* Change check (28.12.2026, Jonathan: "תוסיף נתונים בפוסטהוג כדי לבדוק אם זה קשור לשינויים החדשים").
   Are the numbers of new people (and the returns of older ones) different since the versions of 25.12 and 27.12?
   Nothing here is an A/B test: those versions went to everyone, so this compares people who joined before them with
   people who joined after them. Every rate is printed with its counts and its 95% range (Wilson), and every pair with
   the chance of a gap at least this big by luck alone (Fisher's exact test, two sided). A small group stays "too early".
   Counts only, no ids (the Actions log of this repository is public). Definitions: tools/retention-def.js. */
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
async function section(name, fn) {
  try { await fn(); } catch (e) { console.log(`\n=== ${name} === FAILED: ${String(e.message || e).slice(0, 400)}`); process.exitCode = 1; }
}

// ---- statistics ----
function wilson(k, n) {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + z * z / n, m = p + z * z / (2 * n), s = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.max(0, (m - s) / d), Math.min(1, (m + s) / d)];
}
const LF = [0];
const lf = (n) => { for (let i = LF.length; i <= n; i++) LF[i] = LF[i - 1] + Math.log(i); return LF[n]; };
function fisher(a, n1, b, n2) { // a of n1 against b of n2
  if (!n1 || !n2) return null;
  const k = a + b, N = n1 + n2, lo = Math.max(0, k - n2), hi = Math.min(k, n1);
  const pr = (x) => Math.exp(lf(n1) - lf(x) - lf(n1 - x) + lf(n2) - lf(k - x) - lf(n2 - k + x) - lf(N) + lf(k) + lf(N - k));
  const p0 = pr(a);
  let p = 0;
  for (let x = lo; x <= hi; x++) { const q = pr(x); if (q <= p0 * (1 + 1e-9)) p += q; }
  return Math.min(1, p);
}
const pc = (x) => Math.round(100 * x);
const rate = (k, n) => { const w = wilson(k, n); return w ? `${k}/${n} = ${pc(k / n)}% (${pc(w[0])}-${pc(w[1])})` : '-'; };
const luck = (p) => (p === null ? '-' : p < 0.01 ? '<1%' : pc(p) + '%');
const MIN_N = 20; // under this many people a gap is not read at all
const read = (p, n) => (p === null ? '-' : n < MIN_N ? 'too early' : p < 0.05 ? 'a real gap' : 'could be luck');

const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const P = (k) => `toString(properties.${k})`;
const CTRY = P('$geoip_country_code');
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const SINCE = "timestamp >= toDateTime('2026-11-15 00:00:00')";
// the version of the first open decides the wave, not the date, so a late cached copy cannot put someone in the wrong one
const WAVES = {
  a: 'before (19.11 to 0.73)',
  b: '0.74-0.75 (from 25.12: locked benefits, return card)',
  c: '0.76+ (from 27.12: "turn for tomorrow")'
};

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Change check. Now: ${now[0] && now[0][0]} (Israel). New people from Israel since 19.11, team out.`);
  const team = await loadTeam(hogql);
  console.log(team.line());
  const T = team.not();

  const on0 = (cond) => `has(groupArrayIf(toDate(${IL}), ${cond}), d0)`;
  const PEOPLE = `
    SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${R.OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${R.OPEN}) AS c,
      argMinIf(${IOS_APP}, timestamp, ${R.OPEN}) AS ios, argMinIf(${P('app_version')}, timestamp, ${R.OPEN}) AS v0,
      groupUniqArrayIf(toDate(${IL}), ${R.OPEN}) AS ds,
      argMinIf(${P('acquisition_source')}, timestamp, ${P('acquisition_source')} NOT IN ('', 'null')) AS src,
      ${on0("event = 'lesson_started'")} AS st0, ${on0("event = 'lesson_completed'")} AS fin0,
      ${on0("event = 'practical_action_completed'")} AS goal0,
      ${on0("event IN ('native_reminder_on', 'push_subscribed')")} AS rem0,
      ${on0("event IN ('see_you_shown', 'time_pick_shown')")} AS sawTom0, ${on0("event = 'vip_popup_shown'")} AS sawVip0,
      has(groupArrayIf(toDate(${IL}), event = 'lesson_completed'), addDays(d0, 1)) AS fin1
    FROM events WHERE ${SINCE} AND ${T} AND (${R.OPEN} OR event IN ('lesson_started', 'lesson_completed', 'practical_action_completed', 'native_reminder_on',
      'push_subscribed', 'see_you_shown', 'time_pick_shown', 'vip_popup_shown'))
    GROUP BY person_id HAVING countIf(${R.OPEN}) > 0`;
  const WAVE = `multiIf(match(v0, '^(0\\\\.(7[6-9]|[89][0-9])|[1-9])'), 'c', match(v0, '^0\\\\.7[45]'), 'b', 'a')`;
  const TD = R.TODAY;

  for (const [plat, cond] of [['iPhone app', 'ios'], ['web', 'NOT ios']]) {
    await section(`waves, ${plat}`, async () => {
      const rows = await hogql(`SELECT ${WAVE} AS w, count(), countIf(st0), countIf(fin0), countIf(goal0), countIf(rem0), countIf(${R.can1('d0', TD)}), countIf(${R.d1('d0', 'ds', TD)}),
          countIf(${R.can1('d0', TD)} AND fin1), countIf(${R.can1('d0', TD)} AND fin0), countIf(${R.d1('d0', 'ds', TD)} AND fin0), toString(min(d0)), toString(max(d0))
        FROM (${PEOPLE}) WHERE c = 'IL' AND d0 >= toDate('2026-11-19') AND ${cond} GROUP BY w ORDER BY w`);
      const by = Object.fromEntries(rows.map((r) => [r[0], r.slice(1).map((x, i) => (i < 10 ? Number(x) : x))]));
      // [label, index of the count, index of the base]
      const M = [['started a lesson on day 0', 1, 0], ['finished a lesson on day 0', 2, 0], ['finished, of those who started', 2, 1], ['set a goal for tomorrow on day 0', 3, 0],
        ['reminder on on day 0', 4, 0], ['came back the next day (D1)', 6, 5], ['D1 of those who finished on day 0', 9, 8], ['finished a lesson on day 1', 7, 5]];
      console.log(`\n=== ${plat}: people by the version they joined on ===`);
      for (const w of 'abc') if (by[w]) console.log(`  ${w}. ${WAVES[w]}: ${by[w][0]} people, first days ${by[w][10]} to ${by[w][11]}`);
      const Z = Array(10).fill(0), a = by.a || Z, b = by.b || Z, c = by.c || Z, bc = b.map((x, i) => (i < 10 ? x + c[i] : 0));
      print(`${plat}: before against after. "by luck" = how often chance alone gives a gap this big`,
        ['what', 'a before', 'b 0.74-0.75', 'c 0.76+', 'a vs c by luck', 'read', 'a vs b+c by luck', 'read'],
        M.map(([l, k, n]) => {
          const p1 = fisher(c[k], c[n], a[k], a[n]), p2 = fisher(bc[k], bc[n], a[k], a[n]);
          return [l, rate(a[k], a[n]), rate(b[k], b[n]), rate(c[k], c[n]), luck(p1), read(p1, c[n]), luck(p2), read(p2, bc[n])];
        }));
    });
  }

  await section('sources', async () => print('Did other people arrive? Source of new iPhone people by wave (a different mix can move the numbers with no change in the app)', ['wave', 'source', 'people', 'finished day 0'],
    await hogql(`SELECT ${WAVE} AS w, if(src = '', '(none)', src) AS s, count(), countIf(fin0) FROM (${PEOPLE}) WHERE c = 'IL' AND ios AND d0 >= toDate('2026-12-03') GROUP BY w, s ORDER BY w, count() DESC`)));

  await section('two weeks', async () => print('iPhone, by days: the size of the usual swings (three-day blocks of first days, before any of the new versions and after)', ['block from', 'new', 'finished day 0', '%', 'D1 eligible', 'D1 back'],
    await hogql(`SELECT toString(addDays(toDate('2026-11-19'), 3 * intDiv(dateDiff('day', toDate('2026-11-19'), d0), 3))) AS blk, count(), countIf(fin0), round(100 * countIf(fin0) / count()), countIf(${R.can1('d0', TD)}), countIf(${R.d1('d0', 'ds', TD)})
      FROM (${PEOPLE}) WHERE c = 'IL' AND ios AND d0 >= toDate('2026-11-19') GROUP BY blk ORDER BY blk`)));

  // people who had joined 1 to 14 days before a day: the share of them that opened the app on it. This is where a change
  // for people who come back would show, and it does not depend on how many new people arrived.
  await section('older', async () => {
    const rows = await hogql(`SELECT toString(day) AS dd, count(), countIf(has(ds, day)) FROM (
        SELECT ds, d0, arrayJoin(arrayMap(i -> addDays(d0, i), range(1, 15))) AS day FROM (${PEOPLE}) WHERE c = 'IL' AND ios AND d0 >= toDate('2026-11-19')
      ) WHERE day >= toDate('2026-12-10') AND day < ${TD} GROUP BY dd ORDER BY dd`);
    print('iPhone: of the people who joined 1 to 14 days earlier, how many opened the app that day', ['day', 'joined 1-14 days earlier', 'opened', '%'], rows.map((r) => [r[0], r[1], r[2], (100 * r[2] / r[1]).toFixed(1)]));
    // the later days hold people of other ages (days since joining), so the expected number uses the rate of each age before 25.12.
    // Only people who joined from 10.12: everyone 1 to 14 days old after 25.12 did, and they returned less than earlier joiners long before 25.12
    const age = await hogql(`SELECT n, countIf(day < toDate('2026-12-25')), countIf(day < toDate('2026-12-25') AND has(ds, day)), countIf(day >= toDate('2026-12-25')), countIf(day >= toDate('2026-12-25') AND has(ds, day)) FROM (
        SELECT ds, n, addDays(d0, n) AS day FROM (SELECT ds, d0, arrayJoin(range(1, 15)) AS n FROM (${PEOPLE}) WHERE c = 'IL' AND ios AND d0 >= toDate('2026-12-10'))
      ) WHERE day < ${TD} GROUP BY n ORDER BY n`);
    let exp = 0, got = 0, base = 0;
    for (const r of age.map((x) => x.map(Number))) { if (r[1]) exp += r[3] * r[2] / r[1]; got += r[4]; base += r[3]; }
    let below = 0; for (let k = 0, q = Math.exp(-exp); k <= got; k++) { below += q; q *= exp / (k + 1); }
    console.log(`  from 25.12: ${got} openings in ${base} person-days; ${exp.toFixed(1)} expected from the same people's rates before 25.12 (joined from 10.12, by days since joining). Chance of ${got} or fewer with no change at all: ${luck(below)}`);
  });

  await section('saw it', async () => print('iPhone, joined on 0.74+: which new screens they met on day 0, and D1 (whoever got further saw more, so this is not proof)', ['met on day 0', 'people', 'finished day 0', 'D1 eligible', 'D1 back'],
    await hogql(`SELECT multiIf(sawTom0 AND sawVip0, 'tomorrow screens + locked benefits', sawTom0, 'tomorrow screens', sawVip0, 'locked benefits', 'neither') AS g, count(), countIf(fin0), countIf(${R.can1('d0', TD)}), countIf(${R.d1('d0', 'ds', TD)})
      FROM (${PEOPLE}) WHERE c = 'IL' AND ios AND ${WAVE} IN ('b', 'c') GROUP BY g ORDER BY g`)));

  await section('back', async () => print('What brought people back on their day 1 (iPhone, Israel): the first thing seen in that visit', ['joined on wave', 'came back', 'tapped a reminder that day', 'widget or icon menu that day'],
    await hogql(`SELECT p.w, uniq(p.person_id), uniqIf(p.person_id, e.event = 'push_clicked'), uniqIf(p.person_id, e.event IN ('widget_opened', 'shortcut_opened'))
      FROM events e INNER JOIN (SELECT person_id, d0, ${WAVE} AS w FROM (${PEOPLE}) WHERE c = 'IL' AND ios AND d0 >= toDate('2026-11-19') AND ${R.d1('d0', 'ds', TD)}) p ON e.person_id = p.person_id
      WHERE e.timestamp >= toDateTime('2026-11-15 00:00:00') AND toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem')) = addDays(p.d0, 1) GROUP BY p.w ORDER BY p.w`)));

  // The low stretch began before the new versions? The same people, split finer by the version of their first open.
  await section('when', async () => {
    const G = `multiIf(${WAVE} != 'a', '4 0.74+ (from 25.12)', match(v0, '^0\\\\.(6[2-9]|7[0-3])'), '3 0.62-0.73 (evening of 19.12 to 25.12)', match(v0, '^0\\\\.(5[89]|6[01])'), '2 0.58-0.61 (10.12 to 19.12)', '1 up to 0.57 (19.11 to 10.12)')`;
    const rows = await hogql(`SELECT ${G} AS g, count(), countIf(fin0), countIf(${R.can1('d0', TD)}), countIf(${R.d1('d0', 'ds', TD)}) FROM (${PEOPLE}) WHERE c = 'IL' AND ios AND d0 >= toDate('2026-11-19') GROUP BY g ORDER BY g`);
    print('iPhone: when did the next-day return go down? By the version of the first open', ['joined on', 'people', 'finished a lesson on day 0', 'D1'], rows.map((r) => [r[0], r[1], rate(Number(r[2]), Number(r[1])), rate(Number(r[4]), Number(r[3]))]));
    const x = rows.filter((r) => /^1/.test(r[0]))[0], y = rows.filter((r) => /^[23]/.test(r[0])).reduce((q, r) => [q[0] + Number(r[4]), q[1] + Number(r[3])], [0, 0]);
    if (x) console.log(`  up to 0.57 against 0.58-0.73, D1: ${rate(Number(x[4]), Number(x[3]))} against ${rate(y[0], y[1])}; a gap like this by luck: ${luck(fisher(y[0], y[1], Number(x[4]), Number(x[3])))}`);
  });

  // from 0.79.2: what the app itself says (join_wave, change_met, came_back; config.changes)
  await section('came back', async () => print('came_back (0.79.2+, Israel): what brought people on a later day, by the wave they joined on', ['joined on', 'brought by', 'on day', 'returns', 'people', 'then finished a lesson that day'],
    await hogql(`SELECT ${P('join_wave')} AS w, ${P('by')} AS b, multiIf(toFloat(${P('day_n')}) = 1, '1', toFloat(${P('day_n')}) <= 7, '2-7', '8+') AS n, count(), uniq(person_id),
        uniqIf(person_id, (person_id, toDate(${IL})) IN (SELECT person_id, toDate(${IL}) FROM events WHERE event = 'lesson_completed' AND timestamp >= toDateTime('2026-12-28 00:00:00')))
      FROM events WHERE event = 'came_back' AND timestamp >= toDateTime('2026-12-28 00:00:00') AND ${CTRY} = 'IL' AND ${T} GROUP BY w, b, n ORDER BY w, b, n`)));
  await section('met', async () => print('change_met (0.79.2+, Israel, people who joined on 0.79.2+): the change was in front of them on day 0, and D1', ['change', 'people', 'D1 eligible', 'D1 back'],
    await hogql(`SELECT m.ch, uniq(m.person_id), uniqIf(m.person_id, ${R.can1('p.d0', TD)}), uniqIf(m.person_id, ${R.d1('p.d0', 'p.ds', TD)})
      FROM (SELECT person_id, ${P('change')} AS ch FROM events WHERE event = 'change_met' AND timestamp >= toDateTime('2026-12-28 00:00:00') AND toFloat(${P('day_n')}) = 0 AND ${T}) m
      INNER JOIN (SELECT person_id, d0, ds FROM (${PEOPLE}) WHERE c = 'IL') p ON m.person_id = p.person_id GROUP BY m.ch ORDER BY m.ch`)));
})().catch((e) => { console.error(e.message); process.exit(1); });
