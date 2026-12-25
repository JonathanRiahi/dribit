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
  const per = (r) => (r.d0 <= '2026-12-02' ? 'A 19.11-2.12' : r.d0 <= '2026-12-09' ? 'B 3-9.12' : 'C 10-23.12');
  const el = rows.filter((r) => yes(r.elig));
  console.log(`iPhone app, Israel, first open 19.11+: ${rows.length} people, ${el.length} with a finished day 1`);
  const PER = ['A 19.11-2.12', 'B 3-9.12', 'C 10-23.12'];
  const cell = (xs) => `${xs.filter((r) => yes(r.back1)).length}/${xs.length}`;
  const tab = (title, f, base) => {
    const xs = (base ? el.filter(base) : el), g = {};
    for (const r of xs) { const k = String(f(r)); (g[k] = g[k] || []).push(r); }
    console.log(`\n=== ${title} === (back next day / people)`);
    console.log('  group | ' + PER.join(' | ') + ' | all');
    for (const k of Object.keys(g).sort()) console.log(`  ${k} | ` + PER.map((p) => cell(g[k].filter((r) => per(r) === p))).join(' | ') + ` | ${cell(g[k])}`);
    console.log(`  TOTAL | ` + PER.map((p) => cell(xs.filter((r) => per(r) === p))).join(' | ') + ` | ${cell(xs)}`);
  };
  const fin = (r) => +r.lc0 > 0, med = (a) => { a = a.filter((x) => x !== null && !isNaN(x)).map(Number).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : '-'; };
  const rem = (r) => (+r.on0 > 0 ? '1 reminder on' : +r.ask0 > 0 ? '2 asked, not on' : '3 never asked');
  tab('all', () => 'all');
  tab('day 0 lessons', (r) => (+r.ls0 === 0 ? '0 never started' : +r.lc0 === 0 ? '1 started only' : +r.lc0 === 1 ? '2 one' : +r.lc0 === 2 ? '3 two' : '4 three+'));
  tab('source', (r) => (yes(r.ads) ? 'apple_ads' : r.src || '(before 0.50)'));
  tab('source, finishers', (r) => (yes(r.ads) ? 'apple_ads' : r.src || '(before 0.50)'), fin);
  tab('reminder, finishers of day 0', rem, fin);
  tab('reminder, everyone', rem);
  tab('status', (r) => r.st || '(not set)');
  tab('status, finishers', (r) => r.st || '(not set)', fin);
  tab('hour of first open', (r) => (r.hour < 6 ? '1 00-06' : r.hour < 12 ? '2 06-12' : r.hour < 18 ? '3 12-18' : r.hour < 21 ? '4 18-21' : '5 21-24'));
  tab('weekday (1 Mon .. 7 Sun)', (r) => r.dow);
  tab('minutes with activity on day 0', (r) => (r.act0 < 3 ? '1 1-2' : r.act0 < 6 ? '2 3-5' : r.act0 < 11 ? '3 6-10' : r.act0 < 21 ? '4 11-20' : '5 21+'));
  tab('first version', (r) => r.v0);
  tab('native app version', (r) => r.nv || '-');
  tab('iOS major', (r) => String(r.osv || '-').split('.')[0]);
  tab('ret arm (first seen from 0.60)', (r) => r.ret || '-');
  tab('rem_ask arm', (r) => r.remask || '-', fin);
  tab('val arm, from 14.12', (r) => `${r.val || '-'} / saw calculator ${+r.vf > 0}`, (r) => r.d0 >= '2026-12-14');
  tab('copy arm, from 20.12', (r) => r.copy || '-', (r) => r.d0 >= '2026-12-20');
  tab('came by a friend or group link', (r) => +r.friend > 0);
  tab('asked to rate', (r) => +r.rated > 0);
  tab('opened a second time on day 0', (r) => (+r.opens0 > 1 ? '2+ opens' : '1 open'));
  tab('version changed on day 0', (r) => (+r.nver > 1 ? 'yes' : 'no'));
  const line = (name, f) => console.log(`  ${name} | ` + PER.map((p) => f(el.filter((r) => per(r) === p))).join(' | '));
  console.log('\n=== per period ===\n  measure | ' + PER.join(' | '));
  const n = (f) => (xs) => `${xs.filter(f).length}/${xs.length}`;
  line('started a lesson day 0', n((r) => +r.ls0 > 0));
  line('finished a lesson day 0', n(fin));
  line('finished 2+ day 0', n((r) => +r.lc0 > 1));
  line('of finishers: 2+ lessons', (xs) => n((r) => +r.lc0 > 1)(xs.filter(fin)));
  line('of finishers: asked for a reminder', (xs) => n((r) => +r.ask0 > 0)(xs.filter(fin)));
  line('of finishers: reminder on', (xs) => n((r) => +r.on0 > 0)(xs.filter(fin)));
  line('of finishers: saw the goal', (xs) => n((r) => +r.goal0 > 0)(xs.filter(fin)));
  line('of finishers: tapped next lesson', (xs) => n((r) => +r.nextTap > 0)(xs.filter(fin)));
  line('opened 12-48 h after the first open (by the clock)', n((r) => +r.clock > 0));
  line('any event on day 1', n((r) => +r.any1 > 0));
  line('any event on day 1 but no open counted (measurement gap)', n((r) => +r.any1 > 0 && !yes(r.back1)));
  line('back on day 2', n((r) => yes(r.back2)));
  line('back on days 2-7 (elig 8 days)', (xs) => n((r) => yes(r.back27))(xs.filter((r) => yes(r.elig7))));
  line('not back on day 1, back on days 2-7', (xs) => n((r) => yes(r.back27) && !yes(r.back1))(xs.filter((r) => yes(r.elig7))));
  line('came back day 1: by a reminder tap', (xs) => n((r) => +r.pc1 > 0)(xs.filter((r) => yes(r.back1))));
  line('came back day 1: finished a lesson', (xs) => n((r) => +r.lc1 > 0)(xs.filter((r) => yes(r.back1))));
  line('median minutes with activity day 0', (xs) => med(xs.map((r) => r.act0)));
  line('median load ms', (xs) => med(xs.map((r) => r.load)));
  line('people with an error event day 0', n((r) => +r.err > 0));
  line('finished the tour', n((r) => +r.tourEnd > 0));
  line('median % wrong day 0, of those who answered', (xs) => med(xs.filter((r) => +r.ans0 > 0).map((r) => Math.round(100 * r.wr0 / r.ans0))));
  console.log('\n=== by day: people, finished day 0, reminder on, back, finishers back, 21-24h first opens, sources ===');
  const days = [...new Set(el.map((r) => r.d0))].sort();
  for (const d of days) { const xs = el.filter((r) => r.d0 === d); const s = {}; xs.forEach((r) => { const k = yes(r.ads) ? 'ads' : r.src || 'old'; s[k] = (s[k] || 0) + 1; });
    console.log(`  ${d} | ${xs.length} | ${xs.filter(fin).length} | ${xs.filter((r) => +r.on0 > 0).length} | ${xs.filter((r) => yes(r.back1)).length} | ${xs.filter((r) => fin(r) && yes(r.back1)).length} | ${xs.filter((r) => r.hour >= 21).length} | ${JSON.stringify(s)}`); }

  // is it chance? the best and the worst stretch if every person had the same chance to come back (labels shuffled)
  const back = el.map((r) => (yes(r.back1) ? 1 : 0)), idx = (p) => el.map((r, i) => (per(r) === p ? i : -1)).filter((i) => i >= 0);
  const iB = idx(PER[1]), iC = idx(PER[2]), rate = (b, ix) => ix.reduce((s, i) => s + b[i], 0) / ix.length;
  const obs = rate(back, iB) - rate(back, iC); let hit = 0, any = 0; const N = 20000, b = back.slice();
  const byDay = el.map((r, i) => [r.d0, i]).sort((x, y) => (x[0] < y[0] ? -1 : 1)).map((x) => x[1]);
  for (let k = 0; k < N; k++) {
    for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = b[i]; b[i] = b[j]; b[j] = t; }
    if (rate(b, iB) - rate(b, iC) >= obs - 1e-9) hit++;
    // any 72 in a row followed by the next 52 people, anywhere in the period
    const seq = byDay.map((i) => b[i]); let ok = false;
    const pre = [0]; for (const x of seq) pre.push(pre[pre.length - 1] + x);
    for (let s = 0; s + 124 <= seq.length && !ok; s++) ok = (pre[s + 72] - pre[s]) / 72 - (pre[s + 124] - pre[s + 72]) / 52 >= obs - 1e-9;
    if (ok) any++;
  }
  console.log(`\nchance: B-C difference ${(100 * obs).toFixed(1)} points. Shuffled labels reach it in ${(100 * hit / N).toFixed(1)}% (this exact split), ${(100 * any / N).toFixed(1)}% (any such split in the period).`);
})().catch((e) => { console.error(e.message); process.exit(1); });
