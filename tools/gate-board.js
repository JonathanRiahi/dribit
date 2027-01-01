/* Gate board (1.1.2027, Jonathan: "את שני הדברים ותבנה עכשיו"): the weekly table of the experiments sheet, and a check
   that every running test really splits its people the way it should. Until now the weekly rows were worked out by hand.

   1. New people from Israel by the week they joined: came back the next day (D1), came back the next day AND finished a
      lesson that day, came back at all in the first week, came back on 2+ days of it. The weeks are the rows of the
      sheet's gate board: Thursday to Wednesday since 19.11, and Sunday to Saturday from 20.12 (the two overlap: never add
      them). The definitions are the one set in tools/retention-def.js, and a person is counted only once their day is over.
   2. Every test in tools/experiments.js: how many people are in each group, against the share it should have. A split
      that chance alone would give less than once in 1,000 tries is marked SUSPECT (the usual rule for this check), less
      than once in 20 is marked "look again". Also: people whose events carry both groups.
   3. The two events of app 0.90 (exp_assigned, exp_exposed), by test and group.
   4. Pairs of tests: do the same people fall on the same side more than half the time.

   Counts only (the Actions log of this repository is public). Team devices are left out (tools/team.js). */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');
const R = require('./retention-def');
const TESTS = require('./experiments');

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
let failed = 0;
const show = (title, head, rows, notes) => {
  console.log(`\n=== ${title} ===`);
  for (const n of notes || []) console.log('  ' + n);
  console.log('  ' + head.join(' | '));
  for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === undefined || x === '' ? '-' : String(x))).join(' | '));
  if (!rows.length) console.log('  (עוד אין נתונים)');
};
async function section(title, head, make, notes) {
  try { show(title, head, await make(), notes); } catch (e) { failed++; console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 400)}`); }
}

const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const P = (k) => `toString(properties.${k})`;
const CTRY = P('$geoip_country_code');
const IOS_APP = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const at = (t) => `toDateTime('${t}:00', 'Asia/Jerusalem')`;
const pc = (a, n) => (n ? Math.round((1000 * a) / n) / 10 + '%' : '-');

// the split check: chi-square with one degree of freedom against the share the test should have
function split(nb, nbase, share) {
  const n = nb + nbase;
  if (!n) return { chi: 0, word: 'עוד אין אנשים' };
  const eb = n * share, ebase = n * (1 - share);
  const chi = ((nb - eb) * (nb - eb)) / eb + ((nbase - ebase) * (nbase - ebase)) / ebase;
  return { chi, word: chi > 10.83 ? 'SUSPECT: חלוקה חשודה (פחות מ-1 ל-1,000 במקרה)' : chi > 3.84 ? 'לבדוק שוב (פחות מ-1 ל-20 במקרה)' : 'תקין' };
}

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql("SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))");
  console.log(`Gate board. Now: ${now[0] && now[0][0]} (Israel time).`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());

  // ---------- 1. the weekly rows ----------
  const PEOPLE = `
    SELECT co.d0 AS d0, co.ia AS ia, co.ds AS ds, co.td AS td, le.lds AS lds FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${CTRY}, timestamp) AS c, max(${IOS_APP}) AS ia,
        groupUniqArray(toDate(${IL})) AS ds, ${R.TODAY} AS td FROM events WHERE ${R.OPEN} AND ${SINCE} AND ${T} GROUP BY person_id
    ) co LEFT JOIN (
      SELECT person_id, groupUniqArray(toDate(${IL})) AS lds FROM events WHERE event = 'lesson_completed' AND ${SINCE} AND ${T} GROUP BY person_id
    ) le ON co.person_id = le.person_id WHERE co.c = 'IL' AND co.d0 >= toDate('2026-11-19')`;
  const C1 = R.can1('d0', 'td'), C7 = R.can7('d0', 'td'), D1 = R.d1('d0', 'ds', 'td'), W1 = R.w1('d0', 'ds', 'td'), RD = R.returnDays('d0', 'ds');
  const D1L = `(${D1} AND has(lds, addDays(d0, 1)))`;
  const weekRows = (by, where) => hogql(`
    SELECT b, g, count(), countIf(${C1}), countIf(${D1}), ${R.pct(`countIf(${D1})`, `countIf(${C1})`)},
      countIf(${D1L}), ${R.pct(`countIf(${D1L})`, `countIf(${C1})`)},
      countIf(${C7}), countIf(${W1}), ${R.pct(`countIf(${W1})`, `countIf(${C7})`)}, countIf(${C7} AND ${RD} >= 2)
    FROM (
      SELECT d0, ds, td, lds, ia, b FROM (SELECT d0, ds, td, lds, ia FROM (${PEOPLE}) WHERE ${where}) ARRAY JOIN ${by} AS b
    ) ARRAY JOIN arrayFilter(x -> x != '', ['1 IL all', if(ia, '2 iPhone app', '')]) AS g GROUP BY b, g ORDER BY g, b`);
  await section('1. לוח השערים: חדשים מישראל לפי שבוע הצטרפות',
    ['joined', 'segment', 'new', 'D1 eligible (their next day is over)', 'back the next day', 'D1 %', 'back the next day AND finished a lesson that day', '%',
      'first week over', 'back at all in week 1', '%', 'back on 2+ days of the week'],
    async () => [].concat(
      await weekRows("['0 all since 19.11', concat('1 Thu-Wed ', toString(addDays(toDate('2026-11-19'), 7 * intDiv(dateDiff('day', toDate('2026-11-19'), d0), 7))))]", '1 = 1'),
      await weekRows("[concat('2 Sun-Sat ', toString(addDays(toDate('2026-12-20'), 7 * intDiv(dateDiff('day', toDate('2026-12-20'), d0), 7))))]", "d0 >= toDate('2026-12-20')")),
    ['השער של 31.1: חזרה למחרת באייפון 25% ומעלה. המדד השני: חזרו למחרת וגם סיימו שיעור, יעד 10%.',
      'שורות Thu-Wed ושורות Sun-Sat חופפות בתאריכים 20-23.12: אף פעם לא מחברים אותן.']);

  // ---------- 2. does every test split its people the way it should ----------
  const perPerson = (t) => `
    SELECT person_id, argMin(${P(t.prop)}, timestamp) AS arm, uniq(${P(t.prop)}) AS n FROM events
    WHERE ${P(t.prop)} IN ('${t.b}', 'base') AND timestamp >= ${at(t.since)} AND ${T} GROUP BY person_id`;
  await section('2. בדיקת חלוקה: כמה אנשים בכל קבוצה בכל ניסוי רץ',
    ['test', 'since', 'new group', 'people', 'base', 'people', 'share of the new group', 'should be', 'verdict', 'people with both groups on their events'],
    async () => {
      const out = [];
      for (const t of TESTS) {
        const rows = await hogql(`SELECT arm, count(), countIf(n > 1) FROM (${perPerson(t)}) GROUP BY arm`);
        const get = (a) => rows.find((r) => r[0] === a) || [a, 0, 0];
        const nb = Number(get(t.b)[1]), nbase = Number(get('base')[1]), both = Number(get(t.b)[2]) + Number(get('base')[2]);
        out.push([t.title, t.since, t.b, nb, 'base', nbase, pc(nb, nb + nbase), Math.round(100 * t.share) + '%', split(nb, nbase, t.share).word, both]);
      }
      return out;
    },
    ['כל מי ששלח אירוע עם הקבוצה שלו מאז שהניסוי נדלק (לא רק חדשים, ולא רק מי שהגיע למסך שהניסוי משנה).']);

  // ---------- 3. the two events of app 0.90 ----------
  await section('3. אירועי הניסויים האחידים (מגרסה 0.90): הוגרלו, וראו את המסך',
    ['test', 'draw key', 'group', 'people drawn (exp_assigned)', 'people who reached the screen (exp_exposed)'],
    () => hogql(`
      SELECT ${P('exp')}, ${P('exp_key')}, ${P('arm')}, uniqIf(person_id, event = 'exp_assigned'), uniqIf(person_id, event = 'exp_exposed')
      FROM events WHERE event IN ('exp_assigned', 'exp_exposed') AND timestamp >= toDateTime('2027-01-01 00:00:00') AND ${T}
      GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`),
    ['ריק עד שגרסה 0.90 עולה. "הוגרלו" נשלח בפתיחה הראשונה אחרי ההגרלה, "ראו את המסך" רק במסלול המחשבון ובהצעת התזכורת.']);

  // ---------- 4. pairs of tests ----------
  const pairs = [];
  for (let i = 0; i < TESTS.length; i++) for (let j = i + 1; j < TESTS.length; j++) pairs.push([TESTS[i], TESTS[j]]);
  await section('4. חפיפה בין ניסויים: האם אותם אנשים נופלים לאותו צד',
    ['test A', 'test B', 'people in both tests', 'new + new', 'new + base', 'base + new', 'base + base', 'same side', 'verdict'],
    async () => {
      const out = [];
      for (const [a, b] of pairs) {
        const rows = await hogql(`
          SELECT x.arm, y.arm, count() FROM (${perPerson(a)}) x INNER JOIN (${perPerson(b)}) y ON x.person_id = y.person_id GROUP BY 1, 2`);
        const n = (p, q) => Number((rows.find((r) => r[0] === p && r[1] === q) || [0, 0, 0])[2]);
        const nn = n(a.b, b.b), nb = n(a.b, 'base'), bn = n('base', b.b), bb = n('base', 'base'), all = nn + nb + bn + bb;
        out.push([a.title, b.title, all, nn, nb, bn, bb, pc(nn + bb, all), all < 40 ? 'מעט מדי אנשים' : split(nn + bb, nb + bn, 0.5).word]);
      }
      return out;
    },
    ['אמור לצאת קרוב ל-50%. שני הניסויים הישנים (מסך "עוד שיעור" ונוסח ההתראות) ידועים כתלויים: הקוד שלהם נשאר כמו שהוא עד שהם נסגרים.']);

  if (failed) { console.log(`\n${failed} section(s) failed.`); process.exitCode = 1; }
})().catch((e) => { console.error(String(e && e.message ? e.message : e)); process.exit(1); });
