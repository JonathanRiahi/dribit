/* One-off (25.12.2026): why did fewer new iPhone people come back the next day after 10.12?
   Counts only (the Actions log is public). Lives on its branch, not for main. */
'use strict';
const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');
const R = require('./retention-def');
async function api(pathname, body) {
  const r = await fetch(PH_API + pathname, { method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`PostHog ${pathname} answered ${r.status}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 300)}`);
  return r.json();
}
const hogql = async (query) => (await api(`/api/projects/${PROJECT}/query/`, { query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' })).results || [];
const P = (k) => `toString(properties.${k})`;
const IOS_APP = `(${P('source')} = 'ios' OR ${P('surface')} = 'ios_app')`;
const DAY = "toDate(toTimeZone(timestamp, 'Asia/Jerusalem'))";
const SINCE = "timestamp >= toDateTime('2026-11-15 00:00:00')";

(async () => {
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const team = await loadTeam(hogql);
  const T = team.not(), TE = team.not('e.');
  console.log(team.line());
  const PB = `SELECT person_id, min(timestamp) AS t0, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0, argMin(${P('$geoip_country_code')}, timestamp) AS c,
      groupUniqArray(${DAY}) AS ds, max(${IOS_APP}) AS ia, argMin(${P('app_version')}, timestamp) AS v0
    FROM events WHERE ${R.OPEN} AND ${SINCE} AND ${T} GROUP BY person_id`;
  const E = (k) => `toString(e.properties.${k})`;
  const ED = "toDate(toTimeZone(e.timestamp, 'Asia/Jerusalem'))";
  const D0 = `${ED} = p.d0`, D1 = `${ED} = addDays(p.d0, 1)`;
  const last = (k) => `argMaxIf(${E(k)}, e.timestamp, ${E(k)} NOT IN ('', 'null'))`;
  const first = (k) => `argMinIf(${E(k)}, e.timestamp, ${E(k)} NOT IN ('', 'null'))`;
  const F = {
    d0: 'toString(p.d0)', hour: "toHour(toTimeZone(p.t0, 'Asia/Jerusalem'))", dow: 'toDayOfWeek(p.d0)', v0: 'p.v0',
    elig: `p.d0 <= addDays(${R.TODAY}, -2)`, back1: 'has(p.ds, addDays(p.d0, 1))', back2: 'has(p.ds, addDays(p.d0, 2))',
    back27: 'arrayExists(x -> x >= addDays(p.d0, 2) AND x <= addDays(p.d0, 7), p.ds)', elig7: `p.d0 <= addDays(${R.TODAY}, -8)`,
    src: first('acquisition_source'), ads: `argMaxIf(${E('apple_ads')}, e.timestamp, e.event = 'install_attribution')`,
    st: last('status'), nv: first('native_version'), osv: first('$os_version'),
    ls0: `countIf(e.event = 'lesson_started' AND ${D0})`, lc0: `countIf(e.event = 'lesson_completed' AND ${D0})`,
    ls1: `countIf(e.event = 'lesson_started' AND ${D1})`, lc1: `countIf(e.event = 'lesson_completed' AND ${D1})`,
    any1: `countIf(${D1} AND e.event NOT IN ('reminder_sent'))`,
    clock: "countIf(e.event IN ('app_opened', 'day_started') AND e.timestamp >= addHours(p.t0, 12) AND e.timestamp < addHours(p.t0, 48))",
    opens0: `countIf(e.event = 'app_opened' AND ${D0})`,
    ask0: `countIf(e.event IN ('push_popup_shown', 'reminder_ask_result') AND ${D0})`,
    on0: `countIf((e.event IN ('native_reminder_on', 'push_subscribed') OR (e.event = 'reminder_ask_result' AND ${E('result')} = 'on')) AND ${D0})`,
    off: `countIf(e.event IN ('native_reminder_off', 'push_unsubscribed') AND ${D0})`,
    pc1: `countIf(e.event = 'push_clicked' AND ${D1})`,
    goal0: `countIf(e.event = 'practical_goal_shown' AND ${D0})`,
    val: `argMaxIf(${E('val')}, e.timestamp, ${E('val')} IN ('value', 'base'))`, vf: "countIf(e.event = 'value_first_shown')",
    vt: `countIf(e.event = 'tool_completed' AND ${D0})`,
    remask: `argMaxIf(${E('rem_ask')}, e.timestamp, ${E('rem_ask')} IN ('preview', 'base'))`,
    ret: `argMaxIf(${E('ret')}, e.timestamp, ${E('ret')} IN ('focus', 'base'))`,
    copy: `argMaxIf(${E('copy')}, e.timestamp, ${E('copy')} IN ('new', 'base'))`,
    sec0: `dateDiff('second', minIf(e.timestamp, ${D0}), maxIf(e.timestamp, ${D0}))`,
    act0: `uniqIf(toStartOfMinute(e.timestamp), ${D0})`,
    tour: `countIf(e.event = 'tour_started' AND ${D0})`, tourEnd: `countIf(e.event = 'tour_finished' AND ${D0})`,
    ans0: `countIf(e.event = 'question_answered' AND ${D0})`, wr0: `countIf(e.event = 'question_answered' AND ${D0} AND ${E('correct')} = 'false')`,
    nextTap: `countIf(e.event = 'done_next_tapped' AND ${D0})`,
    l1sec: `maxIf(toFloatOrNull(${E('lesson_sec')}), e.event = 'lesson_completed' AND ${D0})`,
    load: `minIf(toFloatOrNull(${E('load_ms')}), e.event = 'app_opened' AND ${D0})`,
    err: `countIf((e.event = '$exception' OR e.event LIKE '%error%') AND ${D0})`,
    nver: `uniqIf(${E('app_version')}, ${D0})`,
    friend: `countIf(e.event = 'app_opened' AND (${E('friend_link')} = 'true' OR ${E('group_link')} = 'true'))`,
    rated: "countIf(e.event = 'review_asked')"
  };
  const keys = Object.keys(F);
  const rows = (await hogql(`SELECT ${keys.map((k) => `${F[k]} AS x_${k}`).join(',\n ')}
    FROM events e INNER JOIN (${PB}) p ON e.person_id = p.person_id
    WHERE e.${SINCE} AND ${TE} AND p.c = 'IL' AND p.ia AND p.d0 >= toDate('2026-11-19')
    GROUP BY p.person_id, p.t0, p.d0, p.ds, p.v0 LIMIT 2000`)).map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i]])));
  const yes = (x) => x === true || x === 1 || x === '1' || x === 'true';
  const el = rows.filter((r) => yes(r.elig));
  const fin = (r) => +r.lc0 > 0, B = (xs) => `${xs.filter((r) => yes(r.back1)).length}/${xs.length}`;
  const sub = (r) => (r.d0 <= '2026-12-02' ? 'A 19.11-2.12' : r.d0 === '2026-12-05' ? 'B2 5.12 only' : r.d0 <= '2026-12-09' ? 'B1 3-9.12 without 5.12' : r.d0 <= '2026-12-13' ? 'C1 10-13.12' : r.d0 <= '2026-12-19' ? 'C2 14-19.12' : 'C3 20-23.12');
  console.log('\n=== sub-periods === all | ads | not ads | not ads, calculator first | not ads, no calculator | finishers | finishers, reminder on');
  for (const k of [...new Set(el.map(sub))].sort()) { const xs = el.filter((r) => sub(r) === k), na = xs.filter((r) => !yes(r.ads));
    console.log(`  ${k} | ${B(xs)} | ${B(xs.filter((r) => yes(r.ads)))} | ${B(na)} | ${B(na.filter((r) => +r.vf > 0))} | ${B(na.filter((r) => !(+r.vf > 0)))} | ${B(xs.filter(fin))} | ${B(xs.filter((r) => fin(r) && +r.on0 > 0))}`); }
  const vs = rows.filter((r) => r.d0 >= '2026-12-14' && r.d0 <= '2026-12-24');
  console.log('\n=== calculator before lesson 1, 14-24.12 === people | ads | calculator result | started | finished | median active minutes | D1 | days 1-7 any (open windows too)');
  for (const v of ['value', 'base']) { const xs = vs.filter((r) => r.val === v), m = xs.map((r) => +r.act0).sort((x, y) => x - y);
    console.log(`  ${v} | ${xs.length} | ${xs.filter((r) => yes(r.ads)).length} | ${xs.filter((r) => +r.vt > 0).length} | ${xs.filter((r) => +r.ls0 > 0).length} | ${xs.filter(fin).length} | ${m[Math.floor(m.length / 2)]} | ${B(xs.filter((r) => yes(r.elig)))} | ${xs.filter((r) => yes(r.elig) && (yes(r.back1) || yes(r.back27))).length}`); }
  const print = (t, h, rs) => { console.log(`\n=== ${t} ===\n  ${h}`); rs.forEach((r) => console.log('  ' + r.join(' | '))); };
  const sec = async (t, h, q) => { try { print(t, h, await hogql(q)); } catch (e) { console.log(`\n=== ${t} === FAILED ${e.message}`); } };
  const NEW = `SELECT person_id, d0 FROM (${PB}) WHERE c = 'IL' AND ia AND d0 >= toDate('2026-11-19')`;
  const WK = `multiIf(d <= toDate('2026-12-02'), 'A to 2.12', d <= toDate('2026-12-09'), 'B 3-9.12', d <= toDate('2026-12-13'), 'C1 10-13.12', d <= toDate('2026-12-19'), 'C2 14-19.12', 'C3 20.12+')`;
  const jobs = [
    ['reminders: people with one on, and taps, everyone on iPhone in Israel', 'dates | turned on (people) | turned off | tapped a reminder (people) | taps | kinds', `
      SELECT ${WK} AS w, uniqIf(person_id, event = 'native_reminder_on'), uniqIf(person_id, event = 'native_reminder_off'), uniqIf(person_id, event = 'push_clicked'), countIf(event = 'push_clicked'),
        arrayStringConcat(arraySort(groupUniqArrayIf(${P('kind')}, event = 'push_clicked')), ',')
      FROM (SELECT *, ${DAY} AS d FROM events WHERE event IN ('native_reminder_on', 'native_reminder_off', 'push_clicked') AND ${SINCE} AND ${T} AND ${P('native')} = 'ios' AND ${P('$geoip_country_code')} = 'IL') GROUP BY w ORDER BY w`],
    ['reminders planned (0.68.1+)', 'day | people | median planned | next hour min | next hour max | kinds of the next one', `
      SELECT ${DAY} AS d, uniq(person_id), quantile(0.5)(toFloatOrNull(${P('n')})), min(toFloatOrNull(${P('next_hour')})), max(toFloatOrNull(${P('next_hour')})), arrayStringConcat(groupUniqArray(${P('next_kind')}), ',')
      FROM events WHERE event = 'reminders_planned' AND ${P('native')} = 'ios' AND ${SINCE} AND ${T} GROUP BY d ORDER BY d`],
    ['iPhone notification permission (0.69.1+)', 'event / permission | people', `
      SELECT concat(event, ' ', ${P('permission')}, ' ', ${P('state')}), uniq(person_id) FROM events WHERE event = 'notif_permission' AND ${SINCE} AND ${T} GROUP BY 1 ORDER BY 2 DESC`],
    ['lesson 1 (0.2), first try per question, new iPhone people, first time', 'question | A people | A right % | B people | B right % | C people | C right %', `
      SELECT q, countIf(w = 'A'), round(100 * avgIf(ok, w = 'A')), countIf(w = 'B'), round(100 * avgIf(ok, w = 'B')), countIf(w = 'C'), round(100 * avgIf(ok, w = 'C')) FROM (
        SELECT e.person_id, ${E('question_id')} AS q, argMin(if(${E('correct')} = 'true', 1, 0), e.timestamp) AS ok, any(multiIf(p.d0 <= toDate('2026-12-02'), 'A', p.d0 <= toDate('2026-12-09'), 'B', 'C')) AS w
        FROM events e INNER JOIN (${NEW}) p ON e.person_id = p.person_id WHERE e.event = 'question_answered' AND ${E('lesson_id')} = '0.2' AND ${E('mode')} = 'lesson' AND e.${SINCE} AND ${ED} = p.d0
        GROUP BY e.person_id, q) GROUP BY q ORDER BY count() DESC LIMIT 12`],
    ['people who had already come back once: iPhone opens on later days', 'dates | people-days | people | finished a lesson (people-days) | days in the window', `
      SELECT w, count(), uniq(pid), countIf(f), uniq(d) FROM (SELECT e.person_id AS pid, ${ED} AS d, ${WK} AS w, countIf(e.event = 'lesson_completed') > 0 AS f, countIf(e.event IN ('app_opened', 'day_started')) AS o
        FROM events e INNER JOIN (${NEW}) p ON e.person_id = p.person_id WHERE e.${SINCE} AND ${ED} > p.d0 GROUP BY pid, d HAVING o > 0) GROUP BY w ORDER BY w`],
    ['last thing on day 0 of finishers, by period (not back next day)', 'event | A | B | C', `
      SELECT le, countIf(w = 'A'), countIf(w = 'B'), countIf(w = 'C') FROM (SELECT e.person_id, argMax(e.event, e.timestamp) AS le, any(multiIf(p.d0 <= toDate('2026-12-02'), 'A', p.d0 <= toDate('2026-12-09'), 'B', 'C')) AS w, countIf(e.event = 'lesson_completed') AS f
        FROM events e INNER JOIN (${NEW}) p ON e.person_id = p.person_id WHERE e.${SINCE} AND ${ED} = p.d0 AND e.event NOT LIKE '$%' AND e.event NOT IN ('sheet_closed', 'app_hidden', 'session_ended') GROUP BY e.person_id HAVING f > 0) GROUP BY le ORDER BY count() DESC LIMIT 14`],
    ['personal step answers of finishers', 'answer | A | B | C', `
      SELECT concat(e.event, ' ', ${E('result')}), uniqIf(e.person_id, p.d0 <= toDate('2026-12-02')), uniqIf(e.person_id, p.d0 > toDate('2026-12-02') AND p.d0 <= toDate('2026-12-09')), uniqIf(e.person_id, p.d0 > toDate('2026-12-09'))
      FROM events e INNER JOIN (${NEW}) p ON e.person_id = p.person_id WHERE e.${SINCE} AND ${ED} = p.d0 AND e.event IN ('practical_action_shown', 'practical_action_answered', 'practical_action_completed', 'practical_action_skipped', 'reminder_ask_result', 'push_popup_shown', 'review_asked', 'done_next_shown', 'done_next_tapped') GROUP BY 1 ORDER BY 1`]
  ];
  await Promise.all(jobs.map((j) => sec(...j)));
})().catch((e) => { console.error(e.message); process.exit(1); });
