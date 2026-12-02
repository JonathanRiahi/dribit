/* Battery check (2.12.2026): does the lesson battery (config.energy: 5 bars, one back every 2 hours, free on the first
   day and for the first 3 lessons) stop the people who learn the most? Measures only, changes nothing.
   Israel only (country of the first open), team devices left out (tools/team.js). Prints counts and anonymous rows
   ("person 1", "person 2"), never an id (the Actions log of this repository is public). Same secrets as the other reports.

   What the app already sends:
     lesson_completed.energy_free / energy_left   the battery after each finished lesson (energy_left 0 = it ran out)
     energy_empty                                 the "הסוללה ריקה" sheet opened = a lesson was tapped while empty (blocked)
     energy_refill {source: share | practice}     a way out was used
     practice_started.bar_ready, practice_completed.energy_gain, share_clicked.from = energy_* */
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
};
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const CTRY = "toString(properties.$geoip_country_code)";
const OPEN = "event IN ('app_opened', 'day_started')";
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const COUNTED = "(event = 'lesson_completed' AND toString(properties.energy_free) = 'false')";
const HIT0 = `(${COUNTED} AND toString(properties.energy_left) = '0')`;
const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '-');

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const nowRow = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem')), toString(toDate(toTimeZone(now(), 'Asia/Jerusalem'))), toUnixTimestamp(now())`);
  const TODAY = nowRow[0][1], NOW = Number(nowRow[0][2]);
  console.log(`Battery check (Israel only, team left out). Now: ${nowRow[0][0]}`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());
  const ILP = `(SELECT person_id FROM (SELECT person_id, argMin(${CTRY}, timestamp) AS c FROM events WHERE ${OPEN} AND ${SINCE} AND ${T} GROUP BY person_id) WHERE c = 'IL')`;

  // 1. how far people get: who ever reaches the point where the battery counts at all
  const PP = `
    SELECT person_id, countIf(event = 'lesson_completed') AS n, countIf(${COUNTED}) AS cn, countIf(${HIT0}) AS z,
      countIf(event = 'energy_empty') AS blk, uniqIf(toDate(${IL}), event = 'lesson_completed') AS ldays,
      min(toDate(${IL})) AS d0
    FROM events WHERE event IN ('lesson_completed', 'energy_empty') AND ${SINCE} AND ${T} AND person_id IN ${ILP} GROUP BY person_id`;
  print('1. מי בכלל מגיע לסוללה (אנשים מישראל שסיימו שיעור אחד לפחות, לפי כמות שיעורים)',
    ['lessons finished', 'people', 'battery counted at least once', 'battery ran out (0 bars)', 'tapped a lesson while empty (sheet)', 'learned on 2+ days'],
    await hogql(`
      SELECT b, count(), countIf(cn > 0), countIf(z > 0), countIf(blk > 0), countIf(ldays >= 2) FROM (
        SELECT *, multiIf(n >= 10, '4: 10+', n >= 6, '3: 6-9', n >= 3, '2: 3-5', n >= 1, '1: 1-2', '0: none') AS b FROM (${PP})
      ) GROUP BY b ORDER BY b
      UNION ALL
      SELECT '9: all', count(), countIf(cn > 0), countIf(z > 0), countIf(blk > 0), countIf(ldays >= 2) FROM (${PP})`));

  print('2. הסוללה אחרי כל שיעור שנספר (אירועים)', ['bars left after the lesson', 'lessons', 'people'], await hogql(`
    SELECT toString(properties.energy_left), count(), uniq(person_id) FROM events
    WHERE ${COUNTED} AND ${SINCE} AND ${T} AND person_id IN ${ILP} GROUP BY 1 ORDER BY 1`));

  print('3. אירועי סוללה לפי שבוע', ['week from', 'lessons finished', 'of them counted', 'ended at 0', 'people at 0', 'empty sheet opened', 'people', 'refill by share', 'refill by practice', 'people who refilled'], await hogql(`
    SELECT toString(toStartOfWeek(${IL}, 1)) AS w, countIf(event = 'lesson_completed'), countIf(${COUNTED}), countIf(${HIT0}), uniqIf(person_id, ${HIT0}),
      countIf(event = 'energy_empty'), uniqIf(person_id, event = 'energy_empty'),
      countIf(event = 'energy_refill' AND toString(properties.source) = 'share'), countIf(event = 'energy_refill' AND toString(properties.source) = 'practice'),
      uniqIf(person_id, event = 'energy_refill')
    FROM events WHERE event IN ('lesson_completed', 'energy_empty', 'energy_refill') AND ${SINCE} AND ${T} AND person_id IN ${ILP} GROUP BY w ORDER BY w`));

  print('4. מסך "הסוללה ריקה": מאיפה נפתח', ['from', 'events', 'people', 'share was available'], await hogql(`
    SELECT toString(properties.from), count(), uniq(person_id), countIf(toString(properties.share_ready) = 'true') FROM events
    WHERE event = 'energy_empty' AND ${SINCE} AND ${T} AND person_id IN ${ILP} GROUP BY 1 ORDER BY 2 DESC`));

  print('5. הדרכים החוצה: לחיצות', ['what', 'events', 'people'], await hogql(`
    SELECT multiIf(event = 'share_clicked', concat('share button: ', toString(properties.from)),
        event = 'practice_started', concat('practice started from ', toString(properties.from), if(toString(properties.bar_ready) = 'true', ' (bar ready)', '')),
        event = 'practice_completed', 'practice finished and gave a bar', concat('refill: ', toString(properties.source))) AS what, count(), uniq(person_id)
    FROM events WHERE ${SINCE} AND ${T} AND person_id IN ${ILP} AND (
      (event = 'share_clicked' AND toString(properties.from) LIKE 'energy%') OR
      (event = 'practice_started' AND (toString(properties.from) LIKE 'energy%' OR toString(properties.bar_ready) = 'true')) OR
      (event = 'practice_completed' AND toFloatOrZero(toString(properties.energy_gain)) > 0) OR event = 'energy_refill')
    GROUP BY what ORDER BY what`));

  // 6. the people the battery ever counted for: read their days one by one (small group, so in code)
  const EV = "('app_opened', 'day_started', 'lesson_started', 'lesson_completed', 'practice_started', 'practice_completed', 'energy_empty', 'energy_refill', 'share_clicked')";
  // keyset paging on the timestamp (OFFSET is refused for a personal API key); the uuid drops the overlap of equal seconds
  const rows = [], seen = new Set();
  for (let from = 0, guard = 0; guard < 40; guard++) {
    const part = await hogql(`
      SELECT toString(person_id), event, toUnixTimestamp(timestamp), toString(toDate(${IL})), toString(properties.energy_free), toString(properties.energy_left),
        toString(properties.source), toString(properties.from), toString(uuid)
      FROM events WHERE event IN ${EV} AND ${SINCE} AND ${T} AND person_id IN ${ILP} AND toUnixTimestamp(timestamp) >= ${from}
        AND person_id IN (SELECT person_id FROM events WHERE (${COUNTED} OR event = 'energy_empty') AND ${SINCE} GROUP BY person_id)
      ORDER BY timestamp LIMIT 10000`);
    let added = 0;
    for (const r of part) if (!seen.has(r[8])) { seen.add(r[8]); rows.push(r); added++; }
    if (part.length < 10000 || !added) break;
    from = Number(part[part.length - 1][2]);
  }
  const people = new Map();
  for (const [p, event, ts, day, free, left, source, from] of rows) {
    if (!people.has(p)) people.set(p, []);
    people.get(p).push({ event, ts: Number(ts), day, free, left, source, from });
  }
  const dayNum = (d) => Math.round(Date.parse(d + 'T00:00:00Z') / 86400000);
  const today = dayNum(TODAY);
  const WINDOW = 2 * 3600; // one bar comes back after two hours
  const outs = []; // one row per time a battery ran out
  const dayRows = []; // one row per person per day with a counted lesson
  let label = 0;
  for (const evs of people.values()) {
    const days = [...new Set(evs.map((e) => e.day))].sort();
    const firstDay = days[0];
    const lessonsBefore = (ts) => evs.filter((e) => e.event === 'lesson_completed' && e.ts <= ts).length;
    const me = ++label;
    for (const d of days) {
      const de = evs.filter((e) => e.day === d);
      const counted = de.filter((e) => e.event === 'lesson_completed' && e.free === 'false');
      if (!counted.length) continue;
      const minLeft = Math.min(...counted.map((e) => Number(e.left)));
      const nextDay = days.some((x) => dayNum(x) === dayNum(d) + 1);
      const week = days.some((x) => dayNum(x) > dayNum(d) && dayNum(x) <= dayNum(d) + 7);
      dayRows.push({ me, d, lessons: de.filter((e) => e.event === 'lesson_completed').length, minLeft, nextDay, week,
        d1Known: dayNum(d) + 1 < today, weekKnown: dayNum(d) + 7 < today });
    }
    evs.forEach((e, i) => {
      if (!(e.event === 'lesson_completed' && e.free === 'false' && e.left === '0')) return;
      const after = evs.slice(i + 1), soon = after.filter((x) => x.ts - e.ts <= WINDOW), sameDay = after.filter((x) => x.day === e.day);
      const has = (list, f) => list.some(f);
      outs.push({
        me, day: e.day, dayN: dayNum(e.day) - dayNum(firstDay), lessonsDone: lessonsBefore(e.ts),
        lessonsThatDay: evs.filter((x) => x.day === e.day && x.event === 'lesson_completed' && x.ts <= e.ts).length,
        blocked: has(soon, (x) => x.event === 'energy_empty'),
        share: has(soon, (x) => x.event === 'share_clicked' && /^energy|^preview/.test(x.from)),
        shareRefill: has(soon, (x) => x.event === 'energy_refill' && x.source === 'share'),
        practice: has(soon, (x) => x.event === 'practice_started'),
        practiceRefill: has(soon, (x) => x.event === 'energy_refill' && x.source === 'practice'),
        lessonSoon: has(soon, (x) => x.event === 'lesson_completed'),
        lessonLater: has(sameDay, (x) => x.event === 'lesson_completed' && x.ts - e.ts > WINDOW),
        minutesOn: soon.length ? Math.round((soon[soon.length - 1].ts - e.ts) / 60) : 0,
        // came back to the app while the battery was still empty: a new open 5-120 minutes later, no refill in between
        openedEmpty: has(soon, (x) => (x.event === 'app_opened' || x.event === 'day_started') && x.ts - e.ts > 300 &&
          !soon.some((y) => y.event === 'energy_refill' && y.ts <= x.ts)),
        nextLessonMin: (() => { const n = after.find((x) => x.event === 'lesson_completed'); return n ? Math.round((n.ts - e.ts) / 60) : null; })(),
        nextDay: days.some((x) => dayNum(x) === dayNum(e.day) + 1), d1Known: dayNum(e.day) + 1 < today,
        week: days.some((x) => dayNum(x) > dayNum(e.day) && dayNum(x) <= dayNum(e.day) + 7), weekKnown: dayNum(e.day) + 7 < today,
        everAgain: days.some((x) => x > e.day), hoursAgo: Math.round((NOW - e.ts) / 3600)
      });
    });
  }
  const yn = (b) => (b ? 'yes' : 'no');
  let pl = 0;
  print('5b. האנשים שהסוללה נספרה להם אי פעם (שורה לאדם, בלי מזהים)',
    ['person', 'first open', 'last seen', 'days in the app', 'lessons finished', 'of them counted', 'times at 0 bars', 'most lessons in one day', 'practices finished', 'days since last seen'],
    [...people.values()].map((evs) => {
      const days = [...new Set(evs.map((e) => e.day))].sort(), les = evs.filter((e) => e.event === 'lesson_completed');
      const perDay = {}; for (const e of les) perDay[e.day] = (perDay[e.day] || 0) + 1;
      return ['person ' + (++pl), days[0], days[days.length - 1], days.length, les.length, les.filter((e) => e.free === 'false').length,
        les.filter((e) => e.free === 'false' && e.left === '0').length, Math.max(0, ...Object.values(perDay)),
        evs.filter((e) => e.event === 'practice_completed').length, today - dayNum(days[days.length - 1])];
    }));
  print('6. כל פעם שסוללה התרוקנה (שיעור שנגמר עם 0 פסים), ומה קרה בשעתיים שאחרי',
    ['person', 'day', 'days since first open', 'lessons done by then', 'lessons that day', 'tapped a lesson while empty', 'tapped share', 'share refilled',
      'started practice', 'practice gave a bar', 'another lesson within 2h', 'another lesson later that day', 'minutes active after', 'opened the app again while empty', 'minutes to the next finished lesson', 'opened next day', 'opened within 7 days', 'ever opened again'],
    outs.map((o) => ['person ' + o.me, o.day, o.dayN, o.lessonsDone, o.lessonsThatDay, yn(o.blocked), yn(o.share), yn(o.shareRefill), yn(o.practice), yn(o.practiceRefill),
      yn(o.lessonSoon), yn(o.lessonLater), o.minutesOn, yn(o.openedEmpty), o.nextLessonMin === null ? 'never' : o.nextLessonMin, o.d1Known ? yn(o.nextDay) : 'too early', o.weekKnown ? yn(o.week) : (o.week ? 'yes' : 'too early'), yn(o.everAgain)]));

  const outPeople = new Set(outs.map((o) => o.me));
  const sum = (list, f) => list.filter(f).length;
  print('7. סיכום הפעמים שהסוללה התרוקנה', ['what', 'times', 'people'], [
    ['battery ran out', outs.length, outPeople.size],
    ['tapped a lesson while empty (blocked sheet)', sum(outs, (o) => o.blocked), new Set(outs.filter((o) => o.blocked).map((o) => o.me)).size],
    ['used share and got a full battery', sum(outs, (o) => o.shareRefill), new Set(outs.filter((o) => o.shareRefill).map((o) => o.me)).size],
    ['started a practice', sum(outs, (o) => o.practice), new Set(outs.filter((o) => o.practice).map((o) => o.me)).size],
    ['practice gave a bar back', sum(outs, (o) => o.practiceRefill), new Set(outs.filter((o) => o.practiceRefill).map((o) => o.me)).size],
    ['finished another lesson within 2h', sum(outs, (o) => o.lessonSoon), new Set(outs.filter((o) => o.lessonSoon).map((o) => o.me)).size],
    ['opened the app again while still empty', sum(outs, (o) => o.openedEmpty), new Set(outs.filter((o) => o.openedEmpty).map((o) => o.me)).size],
    ['did nothing more within 2h (left)', sum(outs, (o) => !o.blocked && !o.share && !o.practice && !o.lessonSoon), new Set(outs.filter((o) => !o.blocked && !o.share && !o.practice && !o.lessonSoon).map((o) => o.me)).size],
    ['opened the next day (of those a day old)', `${sum(outs, (o) => o.d1Known && o.nextDay)} of ${sum(outs, (o) => o.d1Known)}`, '-'],
    ['opened within 7 days (of those 7 days old)', `${sum(outs, (o) => o.weekKnown && o.week)} of ${sum(outs, (o) => o.weekKnown)}`, '-']
  ]);

  // 8. the comparison: days on which the battery counted, by the lowest point it reached that day
  const groups = [['ran out (0 bars)', (r) => r.minLeft === 0], ['lowest 1 bar', (r) => r.minLeft === 1], ['lowest 2 bars', (r) => r.minLeft === 2], ['lowest 3-4 bars', (r) => r.minLeft >= 3]];
  print('8. השוואה: ימים שבהם הסוללה נספרה, לפי הנקודה הנמוכה ביותר באותו יום', ['lowest point that day', 'person-days', 'people', 'avg lessons that day', 'opened next day', 'opened within 7 days'],
    groups.map(([name, f]) => {
      const g = dayRows.filter(f), d1 = g.filter((r) => r.d1Known), wk = g.filter((r) => r.weekKnown);
      return [name, g.length, new Set(g.map((r) => r.me)).size, g.length ? (g.reduce((a, r) => a + r.lessons, 0) / g.length).toFixed(1) : '-',
        `${sum(d1, (r) => r.nextDay)} of ${d1.length} (${pct(sum(d1, (r) => r.nextDay), d1.length)})`, `${sum(wk, (r) => r.week)} of ${wk.length} (${pct(sum(wk, (r) => r.week), wk.length)})`];
    }));

  print('9. כמה שיעורים ביום עושים האנשים שהסוללה נספרת להם (ימים)', ['lessons that day', 'person-days', 'people'],
    [1, 2, 3, 4, 5, 6].map((n) => {
      const g = dayRows.filter((r) => (n === 6 ? r.lessons >= 6 : r.lessons === n));
      return [n === 6 ? '6+' : n, g.length, new Set(g.map((r) => r.me)).size];
    }));
  console.log(`\nPeople the battery ever counted for or who saw the empty sheet: ${people.size}. Rows read: ${rows.length}.`);
})().catch((e) => { console.error(e.message); process.exit(1); });
