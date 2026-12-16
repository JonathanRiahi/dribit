/* Recurring Users Report (3.12.2026, experiment "Finding 20 Genuine Recurring Users").

   Jonathan, 3.12: the goal of stage A is to find 20 real people who choose to use the app regularly without being asked,
   and not to confuse friends who do us a favour with people who get value. This report:
     1. looks closely at the people who already came back (where they came from, first version, status, lessons, tools,
        days, reminders, the order of their actions) and compares them with people who did not come back;
     2. counts the new "recurring user" definition, with its denominator, period and sample size on every line;
     3. splits everything by origin: identifiable organic / friends and testers / ads / unknown. An unknown origin is
        never counted as organic.

   The recurring definition (also in tools/retention-def.js):
     a meaningful action on 3 different days within the first 14 days (day 0 to day 13, Israel time), and at least one of
     those days in week 2 (day 7 to day 13). Meaningful = retention-def MEANINGFUL (a finished lesson, practice, simulation,
     a tool or calculator that gave a result, the personal step or its goal check, a daily check, a mission...). Opening
     the app, looking at screens or collecting points alone are not.
     Somebody whose day 13 is not over yet is "still open", never "did not make it", unless they already made it.
     Week 3 / week 4 = a meaningful action on days 14-20 / 21-27, counted once those days are over.

   The Actions log of this repository is public: no person id, no exact time, no country other than IL / abroad.
   People are numbered 1, 2, 3 in this run only. Team devices are left out (tools/team.js). Correlation is not cause:
   the comparison tables say who the returners are, not why they returned. */
'use strict';

const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const FROM = /^\d{4}-\d{2}-\d{2}$/.test(process.env.FROM || '') ? process.env.FROM : '2026-11-19'; // App Store launch
const { loadTeam } = require('./team');
const R = require('./retention-def');

async function api(pathname, body) {
  for (let i = 0; ; i++) {
    const r = await fetch(PH_API + pathname, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    if (r.ok) return r.json();
    const t = (await r.text()).replace(/\s+/g, ' ').slice(0, 200);
    if ((r.status === 503 || r.status === 429) && i < 3) { await new Promise((ok) => setTimeout(ok, 20000)); continue; }
    throw new Error(`PostHog ${pathname} answered ${r.status}: ${t}`);
  }
}
async function hogql(query) {
  const j = await api(`/api/projects/${PROJECT}/query/`, { query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' });
  return j.results || [];
}
const show = (x) => (x === null || x === undefined || x === '' ? '-' : String(x));
function print(title, head, rows, note) {
  console.log(`\n=== ${title} ===`);
  if (note) console.log('  ' + note);
  console.log('  ' + head.join(' | '));
  for (const r of rows) console.log('  ' + r.map(show).join(' | '));
}
const pc = (n, d) => (d ? `${n}/${d} (${Math.round((100 * n) / d)}%)` : `${n}/0`);
// 3.12 (his ask: always the uncertainty next to a percent): Wilson 95% range, e.g. 2/142 -> 0.4%-5.0%
const wil = (n, d) => {
  if (!d) return '-';
  const z = 1.96, p = n / d, den = 1 + (z * z) / d, c = (p + (z * z) / (2 * d)) / den;
  const h = (z * Math.sqrt((p * (1 - p)) / d + (z * z) / (4 * d * d))) / den;
  const f = (x) => (x < 0.1 ? (100 * x).toFixed(1) : Math.round(100 * x)) + '%';
  return `${f(Math.max(0, c - h))}-${f(Math.min(1, c + h))}`;
};
const pcr = (n, d) => (d ? `${pc(n, d)}, range ${wil(n, d)}` : `${n}/0`);
const s = (x) => (x === null || x === undefined || x === 'null' ? '' : String(x));

const IL = (x) => `toTimeZone(${x || 'timestamp'}, 'Asia/Jerusalem')`;
const DAY = `toString(toDate(${IL()}))`;
const OPENC = R.OPEN;
const MEAN = `event IN ${R.MEANINGFUL}`;
const P = (k) => `toString(properties.${k})`;
const PP = (k) => `toString(person.properties.${k})`;
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";

// days between two 'YYYY-MM-DD'
const dd = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// where a person came from, in four classes. Unknown is never organic.
//   ads      Apple Ads (Apple's own answer), or a link marked paid (utm_medium cpc / paid / ads / promo)
//   friends  an invite link from a friend or a group, a group joined, the Android app (Play is a closed test of
//            people we asked), WhatsApp links (today they are sent by us personally)
//   organic  a TikTok / Instagram / Facebook / YouTube / Google / Snapchat / Telegram origin, a link marked with one of
//            them, or dribit.app reached from one of them
//   unknown  the iPhone App Store (video viewers, people who searched and friends who were asked all look the same
//            there), direct, another link, or nothing known
const SOCIAL = ['tiktok', 'instagram', 'facebook', 'youtube', 'google', 'snapchat', 'telegram'];
function channel(p) {
  const acq = s(p.acq), med = s(p.fmed).toLowerCase(), utm = s(p.futm).toLowerCase(), inapp = s(p.fin).toLowerCase();
  const ref = s(p.fref).toLowerCase(), dom = s(p.fdom).toLowerCase(), sf = s(p.sf0);
  let src = acq;
  if (!src) {
    if (/^(share|lp_friend)/.test(ref) || p.flink) src = 'friend_invite';
    else if (utm) src = SOCIAL.find((x) => utm.includes(x)) || (utm.includes('whatsapp') ? 'whatsapp' : 'campaign');
    else if (SOCIAL.includes(inapp)) src = inapp;
    else if (/^lp_/.test(ref)) src = SOCIAL.find((x) => ref.includes(x)) || 'landing';
    else if (sf === 'ios_app') src = 'app_store';
    else if (sf === 'android_app') src = 'play_store';
    else if (dom && dom !== '$direct' && !/dribit\.app|github\.io/.test(dom)) src = SOCIAL.find((x) => dom.includes(x)) || 'referral';
    else src = 'direct';
  }
  let cls;
  if (src === 'apple_ads' || /^(cpc|paid|ads?|promo|ppc)$/.test(med) || p.paidLp) cls = 'ads';
  else if (['friend_invite', 'group_invite', 'play_store', 'whatsapp'].includes(src) || p.grp) cls = 'friends';
  else if (SOCIAL.includes(src)) cls = 'organic';
  else cls = 'unknown';
  return { src, cls };
}
const CLASS_HE = { organic: 'אורגני מזוהה', friends: 'חברים ובודקים', ads: 'מודעות', unknown: 'לא ידוע' };
const verBucket = (v) => {
  const m = /^0\.(\d+)/.exec(s(v));
  if (!m) return s(v) ? s(v) : '?';
  const n = Number(m[1]);
  return n < 33 ? 'עד 0.32' : n < 41 ? '0.33-0.40' : n < 45 ? '0.41-0.44' : n < 50 ? '0.45-0.49' : '0.50+';
};

// the recurring definition on one person; td = today (Israel)
function judge(p, td) {
  const age = dd(p.d0, td); // 0 = first open today
  const md = p.ms.map((x) => dd(p.d0, x)).filter((x) => x >= 0);
  const in14 = md.filter((x) => x <= 13);
  const met = in14.length >= 3 && in14.some((x) => x >= 7);
  const closed = age >= 14; // day 13 is over
  return {
    age, md, met, closed,
    state: met ? 'met' : closed ? 'not met' : 'open',
    three: in14.length >= 3,
    // early sign (3.12): meaningful actions on 2 different days within days 0-6; known once day 6 is over
    early: age >= 7 ? md.filter((x) => x <= 6).length >= 2 : null,
    w2open: p.ds.some((x) => { const k = dd(p.d0, x); return k >= 7 && k <= 13; }),
    w3: age >= 21 ? md.some((x) => x >= 14 && x <= 20) : null,
    w4: age >= 28 ? md.some((x) => x >= 21 && x <= 27) : null
  };
}

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const td = String((await hogql(`SELECT toString(toDate(toTimeZone(now(), 'Asia/Jerusalem')))`))[0][0]);
  const now = (await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`))[0][0];
  console.log(`Recurring Users Report. Now (Israel): ${now}. Main period: first open from ${FROM} to today.`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());
  for (const l of R.LINES) console.log(l);
  console.log('משתמש קבוע = פעולה משמעותית ב-3 ימים שונים בתוך 14 הימים הראשונים (יום 0 עד 13), ולפחות אחד מהם בשבוע השני (ימים 7-13).');
  console.log('מי שיום 13 שלו עוד לא נגמר = "עוד פתוח", לא "נכשל" (אלא אם כבר עמד בהגדרה). מתאם אינו סיבה.');

  // ---------- one row per person (everything since 1.10, team out) ----------
  const rows = await hogql(`
    SELECT toString(person_id) AS pid,
      toString(toDate(${IL('minIf(timestamp, ' + OPENC + ')')})) AS d0,
      argMinIf(toString(properties.$geoip_country_code), timestamp, ${OPENC}) AS c,
      arraySort(groupUniqArrayIf(${DAY}, ${OPENC})) AS ds,
      arraySort(groupUniqArrayIf(${DAY}, ${MEAN})) AS ms,
      groupArrayIf(${DAY}, event = 'lesson_completed') AS ld,
      groupUniqArrayIf(${P('lesson_id')}, event = 'lesson_completed') AS lids,
      groupUniqArrayIf(${P('tool_id')}, event IN ('tool_used', 'tool_completed') AND ${P('tool_id')} != '') AS tools,
      countIf(event = 'calculator_used') AS calc,
      countIf(event = 'simulation_completed') AS sim,
      countIf(event = 'practice_completed') AS prac,
      argMinIf(${P('app_version')}, timestamp, ${OPENC}) AS v0,
      argMaxIf(${P('status')}, timestamp, ${P('status')} IN ('sadir', 'pre', 'post', 'civ')) AS st,
      argMaxIf(${P('status')}, timestamp, ${P('status')} != '' AND ${P('status')} != 'null') AS st_any,
      argMinIf(${P('acquisition_source')}, timestamp, ${P('acquisition_source')} != '' AND ${P('acquisition_source')} != 'null') AS acq,
      any(${PP('first_ref')}) AS fref, any(${PP('first_in_app')}) AS fin, any(${PP('first_utm_source')}) AS futm,
      any(${PP('first_utm_medium')}) AS fmed, any(${PP('first_referring_domain')}) AS fdom,
      argMinIf(${P('surface')}, timestamp, ${OPENC}) AS sf0,
      argMinIf(${P('standalone')}, timestamp, ${OPENC}) AS sa0,
      argMinIf(${P('native')}, timestamp, ${OPENC}) AS nt0,
      argMinIf(${P('platform')}, timestamp, ${OPENC}) AS pf0,
      argMinIf(${P('in_app')}, timestamp, ${OPENC}) AS ia0,
      max(${OPENC} AND (${P('friend_link')} = 'true' OR ${P('group_link')} = 'true')) AS flink,
      countIf(event IN ('group_joined', 'group_created')) > 0 AS grp,
      countIf(event IN ('push_subscribed', 'native_reminder_on')) AS remOn,
      minIf(${DAY}, event IN ('push_subscribed', 'native_reminder_on')) AS remDay,
      max(${P('reminders_on')} = 'true' OR ${P('reminders')} = 'true') AS remEver,
      countIf(event = 'day_started' AND ${P('source')} = 'push') AS pushDays,
      countIf(event = 'push_clicked') AS pushClicks,
      countIf(event = 'partner_link_clicked') AS partner,
      countIf(event = 'user_feedback_prompt_shown') AS fbShown,
      countIf(event = 'user_feedback_prompt_accepted') AS fbYes,
      countIf(event = 'user_feedback_prompt_dismissed') AS fbNo,
      countIf(event = 'user_feedback_whatsapp_clicked') AS fbWa,
      countIf(event = 'user_feedback_submitted') AS fbSent,
      countIf(event = 'recurring_user_qualified') AS rq,
      argMinIf(${P('landing_id')}, timestamp, ${P('landing_id')} != '' AND ${P('landing_id')} != 'null') AS lpid
    FROM events WHERE ${SINCE} AND ${T}
    GROUP BY person_id HAVING countIf(${OPENC}) > 0
    LIMIT 20000`);
  const K = ['pid', 'd0', 'c', 'ds', 'ms', 'ld', 'lids', 'tools', 'calc', 'sim', 'prac', 'v0', 'st', 'st_any', 'acq', 'fref', 'fin', 'futm', 'fmed', 'fdom',
    'sf0', 'sa0', 'nt0', 'pf0', 'ia0', 'flink', 'grp', 'remOn', 'remDay', 'remEver', 'pushDays', 'pushClicks', 'partner', 'fbShown', 'fbYes', 'fbNo', 'fbWa', 'fbSent', 'rq', 'lpid'];
  const people = rows.map((r) => { const o = {}; K.forEach((k, i) => { o[k] = r[i]; }); return o; });
  // 3.12 fix: a dribit.app visit from a paid TikTok promo (ttclid / utm_) marks landing_view paid=true; the app's first_open
  // carries that visit's id (landing_id), so such people are "ads", not organic TikTok (24-25.11 promo, 0.41 era)
  const paidLp = new Set((await hogql(`SELECT DISTINCT toString(distinct_id) FROM events WHERE ${SINCE} AND event = 'landing_view' AND ${P('paid')} = 'true' LIMIT 50000`)).map((r) => String(r[0])));
  for (const p of people) {
    p.il = p.c === 'IL';
    p.ds = (p.ds || []).map(String); p.ms = (p.ms || []).map(String); p.ld = (p.ld || []).map(String);
    p.lids = (p.lids || []).filter((x) => s(x)); p.tools = (p.tools || []).filter((x) => s(x));
    if (p.calc > 0) p.tools.push('calculator');
    p.flink = !!Number(p.flink); p.grp = !!Number(p.grp); p.remEver = !!Number(p.remEver);
    p.status = s(p.st) || s(p.st_any) || 'none';
    p.paidLp = !!(s(p.lpid) && paidLp.has(s(p.lpid)));
    const ch = channel(p); p.src = ch.src; p.cls = ch.cls;
    p.days = p.ds.length;
    p.lessons = p.ld.length;
    p.after0 = p.ld.filter((x) => x > p.d0).length;
    p.l0 = p.ld.filter((x) => x === p.d0).length;
    p.j = judge(p, td);
    // the surface of the very first open; before 0.41 there was no "surface", so it is worked out from what was there
    p.surf = s(p.sf0) || (s(p.nt0) === 'ios' ? 'ios_app' : s(p.ia0) && s(p.ia0) !== 'none' ? 'in_app_browser'
      : s(p.sa0) === 'true' ? 'home_screen' : 'browser');
    p.rem0 = s(p.remDay) && s(p.remDay) !== '1970-01-01' ? dd(p.d0, s(p.remDay)) : null;
  }
  console.log(`\nאנשים (בלי הצוות) שפתחו מאז 1.10: ${people.length}, מהם בישראל: ${people.filter((p) => p.il).length}.`);

  // ---------- 1. the headline the brief quotes (36 / 17 / 5 / 95), for several groups so it can be matched ----------
  const head = (xs) => {
    const back = xs.filter((p) => p.days >= 2);
    const afterL = back.filter((p) => p.after0 > 0);
    return [xs.length, back.length, afterL.length, xs.filter((p) => p.lessons >= 10).length, back.reduce((a, p) => a + p.after0, 0),
      xs.filter((p) => p.ms.length >= 2).length, xs.filter((p) => p.ms.length >= 3).length];
  };
  const inFrom = (p) => p.d0 >= FROM;
  print('1. מי חזר (שורת הכותרת, לכמה קבוצות)', ['group', 'people', 'opened on 2+ days', 'of them finished lessons after day 0', 'finished 10+ lessons',
    'lessons finished after day 0 (by returners)', 'meaningful action on 2+ days', 'meaningful action on 3+ days'], [
    ['all since 1.10', ...head(people)], ['IL since 1.10', ...head(people.filter((p) => p.il))],
    [`all since ${FROM}`, ...head(people.filter(inFrom))], [`IL since ${FROM}`, ...head(people.filter((p) => p.il && inFrom(p)))]
  ]);

  // ---------- 2. returners vs non-returners (only people who had 7+ days to come back) ----------
  const ripe = people.filter((p) => p.il && dd(p.d0, td) >= 7);
  const grp = {
    'חזרו ביום אחר': ripe.filter((p) => p.days >= 2),
    'לא חזרו': ripe.filter((p) => p.days < 2),
    'לא חזרו, אבל סיימו שיעור ביום 0': ripe.filter((p) => p.days < 2 && p.l0 > 0),
    'פעולה משמעותית ב-3+ ימים': ripe.filter((p) => p.ms.length >= 3)
  };
  const feat = [
    ['iPhone app first', (p) => p.surf === 'ios_app'], ['web browser / home screen first', (p) => /^(browser|home_screen)/.test(p.surf)],
    ['TikTok/Instagram built-in browser first', (p) => p.surf === 'in_app_browser'], ['Android app first', (p) => p.surf === 'android_app'],
    ['origin: identifiable organic', (p) => p.cls === 'organic'], ['origin: friends/testers', (p) => p.cls === 'friends'],
    ['origin: ads', (p) => p.cls === 'ads'], ['origin: unknown', (p) => p.cls === 'unknown'],
    ['status sadir (regular service)', (p) => p.status === 'sadir'], ['status pre (before discharge)', (p) => p.status === 'pre'],
    ['status post (discharged)', (p) => p.status === 'post'], ['status civ', (p) => p.status === 'civ'], ['no status chosen', (p) => p.status === 'none'],
    ['first version up to 0.32', (p) => verBucket(p.v0) === 'עד 0.32'], ['first version 0.33-0.44', (p) => ['0.33-0.40', '0.41-0.44'].includes(verBucket(p.v0))],
    ['first version 0.45+', (p) => ['0.45-0.49', '0.50+'].includes(verBucket(p.v0))],
    ['finished 1+ lesson on day 0', (p) => p.l0 >= 1], ['finished 3+ lessons on day 0', (p) => p.l0 >= 3],
    ['reminder turned on on day 0', (p) => p.rem0 === 0], ['reminder on at some point', (p) => p.remOn > 0 || p.remEver],
    ['used a tool or calculator (any day)', (p) => p.tools.length > 0], ['did practice (any day)', (p) => p.prac > 0],
    ['came back by tapping a reminder at least once', (p) => p.pushDays > 0 || p.pushClicks > 0], ['tapped a partner link', (p) => p.partner > 0]
  ];
  const gk = Object.keys(grp);
  print('2. מה מבדיל את מי שחזר (ישראל, רק מי שעברו 7+ ימים מהפתיחה הראשונה; מתאם, לא סיבה)', ['feature', ...gk.map((k) => `${k} (n=${grp[k].length})`)],
    feat.map(([name, f]) => [name, ...gk.map((k) => pc(grp[k].filter(f).length, grp[k].length))]),
    `מכנה: אנשים מישראל שהפתיחה הראשונה שלהם בין 1.10 ל-${td} פחות 7 ימים. "חזרו" = פתחו את האפליקציה ב-2 ימים שונים או יותר.`);

  // ---------- 3. one line per returner (numbered here only; no ids, no dates) ----------
  const ret = people.filter((p) => p.il && p.days >= 2).sort((a, b) => b.ms.length - a.ms.length || b.lessons - a.lessons);
  const seqPeople = ret.slice(0, 60);
  const pidQ = seqPeople.map((p) => `'${p.pid}'`).join(', ');
  const EV = ['first_open', 'status_set', 'lesson_completed', 'practice_completed', 'tool_used', 'tool_completed', 'calculator_used', 'simulation_completed',
    'practical_action_completed', 'practical_goal_checked', 'push_subscribed', 'native_reminder_on', 'day_started', 'group_joined', 'partner_link_clicked',
    'daily_check_done', 'mission_completed', 'skip_test_passed', 'repair_completed', 'app_installed'];
  const seq = {};
  if (seqPeople.length) {
    const ev = await hogql(`
      SELECT toString(person_id), ${DAY}, event, if(event = 'status_set', ${P('status')},
        coalesce(nullIf(${P('lesson_id')}, ''), nullIf(${P('tool_id')}, ''), nullIf(${P('source')}, ''), ''))
      FROM events WHERE ${SINCE} AND toString(person_id) IN (${pidQ}) AND event IN (${EV.map((x) => `'${x}'`).join(', ')})
      ORDER BY timestamp LIMIT 30000`);
    const code = (e, x) => ({
      first_open: 'פתיחה', status_set: `סטטוס:${x}`, lesson_completed: `שיעור ${x}`, practice_completed: 'תרגול', tool_used: `כלי:${x}`, tool_completed: `כלי:${x}`,
      calculator_used: 'מחשבון', simulation_completed: 'סימולציה', practical_action_completed: 'צעד אישי', practical_goal_checked: 'בדיקת יעד',
      push_subscribed: 'התראות ON', native_reminder_on: 'התראות ON', day_started: x === 'push' ? 'נכנס מהתראה' : 'יום חדש',
      group_joined: 'הצטרף לקבוצה', partner_link_clicked: 'קישור שותף', daily_check_done: 'בדיקה יומית', mission_completed: 'משימה',
      skip_test_passed: 'מבחן דילוג', repair_completed: 'הצלת רצף', app_installed: 'התקנה'
    }[e] || e);
    for (const [pid, d, e, x] of ev) {
      const p = seqPeople.find((q) => q.pid === pid); if (!p) continue;
      const k = dd(p.d0, String(d));
      (seq[pid] = seq[pid] || []).push([k, code(e, s(x))]);
    }
  }
  const seqText = (pid) => {
    const xs = seq[pid] || []; const out = []; let last = null, run = null, n = 0;
    for (const [k, c] of xs) {
      if (k !== last) { out.push(`| יום ${k}:`); last = k; run = null; }
      if (c === run) { n++; out[out.length - 1] = `${c} x${n}`; continue; }
      run = c; n = 1; out.push(c);
    }
    return out.join(' ').replace(/^\| /, '').slice(0, 420);
  };
  print('3. כל מי שחזר (ישראל), מסודר לפי מספר ימים עם פעולה משמעותית', ['#', 'origin', 'class', 'first surface', 'first version', 'status',
    'days opened', 'days w/ meaningful action', 'lessons', 'after day 0', 'tools', 'practice', 'sim', 'reminder on (day)', 'back via reminder', 'recurring def', 'order of actions (day offsets from first open)'],
    ret.map((p, i) => [i + 1, p.src, CLASS_HE[p.cls], p.surf, p.v0, p.status, p.days, p.ms.length, p.lessons, p.after0, p.tools.join('+'), p.prac, p.sim,
      p.rem0 === null ? (p.remEver ? 'yes' : 'no') : `day ${p.rem0}`, p.pushDays + p.pushClicks > 0 ? 'yes' : 'no', p.j.state, seqText(p.pid)]),
    'אין כאן מזהים ולא תאריכים: המספור תקף לריצה הזאת בלבד, הימים נספרים מהפתיחה הראשונה של אותו אדם.');

  // patterns among returners
  const lc = {}, tc = {};
  for (const p of ret) { for (const l of p.lids) lc[l] = (lc[l] || 0) + 1; for (const t of p.tools) tc[t] = (tc[t] || 0) + 1; }
  print('3א. שיעורים שהכי הרבה חוזרים סיימו (ישראל)', ['lesson', 'returners who finished it', `of ${ret.length}`],
    Object.entries(lc).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([l, n]) => [l, n, Math.round((100 * n) / ret.length) + '%']));
  print('3ב. כלים בקרב החוזרים (ישראל)', ['tool', 'returners who used it'], Object.entries(tc).sort((a, b) => b[1] - a[1]).map(([t, n]) => [t, n]));
  const gaps = {}; for (const p of ret) { const k = dd(p.d0, p.ds[1]); const b = k === 1 ? '1 (D1)' : k <= 3 ? '2-3' : k <= 7 ? '4-7' : k <= 14 ? '8-14' : '15+'; gaps[b] = (gaps[b] || 0) + 1; }
  print('3ג. מתי חזרו בפעם הראשונה (ימים אחרי הפתיחה הראשונה)', ['days after day 0', 'returners'], Object.entries(gaps));

  // ---------- 4. the Recurring Users Report (main period) ----------
  const base = people.filter((p) => p.il && inFrom(p));
  const cl = base.filter((p) => p.j.closed);
  const line = (name, num, den, period, note) => [name, num, den, den ? Math.round((100 * num) / den) + '%' : '-', period, note || ''];
  const w3e = base.filter((p) => p.j.w3 !== null), w4e = base.filter((p) => p.j.w4 !== null);
  const recAll = base.filter((p) => p.j.met);
  print(`4. Recurring Users Report: ישראל, פתיחה ראשונה ${FROM} עד ${td}`, ['metric', 'count', 'denominator', '%', 'period / who is counted', 'note'], [
    line('new users', base.length, base.length, `first open ${FROM}..${td}`),
    line('did a meaningful action (any day)', base.filter((p) => p.ms.length > 0).length, base.length, 'all new'),
    line('activation: finished a lesson on day 0', base.filter((p) => p.l0 > 0).length, base.length, 'all new'),
    line('came back on another day (opened)', base.filter((p) => p.days >= 2).length, base.filter((p) => dd(p.d0, td) >= 1).length, 'new whose day 0 is over'),
    line('meaningful action on 3 different days (days 0-13)', base.filter((p) => p.j.three).length, base.length, 'all new (still growing for the young)'),
    line('came back in week 2 (opened on day 7-13)', cl.filter((p) => p.j.w2open).length, cl.length, 'only people whose day 13 is over'),
    line('RECURRING (definition met)', recAll.length, base.length, 'all new; a "met" never changes', 'can be met from day 7'),
    line('  of whom the window is closed', cl.filter((p) => p.j.met).length, cl.length, 'only people whose day 13 is over', 'the fair rate'),
    line('  still open (window not over, not met yet)', base.filter((p) => p.j.state === 'open').length, base.length, 'not counted as failed'),
    line('recurring still active in week 3 (days 14-20)', recAll.filter((p) => p.j.w3).length, recAll.filter((p) => p.j.w3 !== null).length, 'recurring whose day 20 is over'),
    line('recurring still active in week 4 (days 21-27)', recAll.filter((p) => p.j.w4).length, recAll.filter((p) => p.j.w4 !== null).length, 'recurring whose day 27 is over'),
    line('anyone active in week 3', w3e.filter((p) => p.j.w3).length, w3e.length, 'new whose day 20 is over'),
    line('anyone active in week 4', w4e.filter((p) => p.j.w4).length, w4e.length, 'new whose day 27 is over'),
    line('saw the feedback invitation', base.filter((p) => p.fbShown > 0).length, base.filter((p) => p.ms.length >= 3).length, 'people with 3+ meaningful days', 'app 0.54+'),
    line('  agreed ("אשמח לעזור")', base.filter((p) => p.fbYes > 0).length, base.filter((p) => p.fbShown > 0).length, 'those who saw it'),
    line('  tapped WhatsApp (not proof of a talk)', base.filter((p) => p.fbWa > 0).length, base.filter((p) => p.fbShown > 0).length, 'those who saw it'),
    line('  sent the short in-app feedback', base.filter((p) => p.fbSent > 0).length, base.filter((p) => p.fbShown > 0).length, 'those who saw it'),
    line('  said "אולי בפעם אחרת"', base.filter((p) => p.fbNo > 0).length, base.filter((p) => p.fbShown > 0).length, 'those who saw it'),
    line('recurring_user_qualified sent by the app', base.filter((p) => p.rq > 0).length, recAll.length, 'app 0.54+ only; the report above is the source of truth')
  ], 'מכנה, תקופה וגודל מדגם בכל שורה. "סגור" = עברו 14 ימים מהפתיחה הראשונה.');

  // by origin class, status, first version
  const by = (title, keyf, xs) => {
    const g = {};
    for (const p of xs) { const k = keyf(p); (g[k] = g[k] || []).push(p); }
    print(title, ['group', 'new', 'meaningful action', 'opened 2+ days', '3 meaningful days', 'window closed', 'recurring (met)', 'recurring / closed (95% range)',
      'early sign: 2 meaningful days in days 0-6 / 7+ days old'],
      Object.entries(g).sort((a, b) => b[1].length - a[1].length).map(([k, v]) => {
        const c = v.filter((p) => p.j.closed), e = v.filter((p) => p.j.early !== null);
        return [k, v.length, v.filter((p) => p.ms.length).length, v.filter((p) => p.days >= 2).length, v.filter((p) => p.j.three).length, c.length,
          v.filter((p) => p.j.met).length, pcr(c.filter((p) => p.j.met).length, c.length), pcr(e.filter((p) => p.j.early).length, e.length)];
      }));
  };
  by('4א. לפי סוג מקור (לא ידוע אינו אורגני)', (p) => CLASS_HE[p.cls], base);
  by('4ב. לפי מקור מפורט', (p) => p.src, base);
  by('4ג. לפי סטטוס', (p) => p.status, base);
  by('4ז. לפי סוג מקור, ישראל מאז 1.10 (כאן יש חלונות סגורים)', (p) => CLASS_HE[p.cls], people.filter((p) => p.il));
  by('4ד. לפי גרסה בפתיחה הראשונה', (p) => verBucket(p.v0), base);
  by('4ה. לפי משטח בפתיחה הראשונה', (p) => p.surf, base);
  const recL = {}, recT = {};
  for (const p of recAll) { for (const l of p.lids) recL[l] = (recL[l] || 0) + 1; for (const t of p.tools) recT[t] = (recT[t] || 0) + 1; }
  print(`4ו. שיעורים וכלים פופולריים בקרב המשתמשים הקבועים (n=${recAll.length})`, ['kind', 'id', 'recurring people'],
    [...Object.entries(recL).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => ['lesson', k, n]),
     ...Object.entries(recT).sort((a, b) => b[1] - a[1]).map(([k, n]) => ['tool', k, n])]);

  // all-time (since 1.10) so earlier people who already made it are not lost
  const allIL = people.filter((p) => p.il);
  const recEver = allIL.filter((p) => p.j.met);
  const by3 = {}; for (const p of recEver) by3[CLASS_HE[p.cls]] = (by3[CLASS_HE[p.cls]] || 0) + 1;
  print('5. היעד: 20 משתמשים קבועים (ישראל, כל מי שפתח מאז 1.10, בלי הצוות)', ['metric', 'value'], [
    ['recurring users found so far', `${recEver.length} of 20`],
    ['recurring / window closed (all classes)', pcr(recEver.length, allIL.filter((p) => p.j.closed).length)],
    ['recurring / window closed, not friends (organic + unknown + ads)', pcr(recEver.filter((p) => p.cls !== 'friends').length, allIL.filter((p) => p.j.closed && p.cls !== 'friends').length)],
    ['people needed for 20 at this rate (point / range)', (() => { const n = recEver.length, d = allIL.filter((p) => p.j.closed).length; if (!n || !d) return '-';
      const r = wil(n, d).split('-').map((x) => parseFloat(x) / 100); return `${Math.round(20 * d / n)} (${Math.round(20 / r[1])}-${Math.round(20 / r[0])})`; })()],
    ['  of them with an identifiable organic origin', `${recEver.filter((p) => p.cls === 'organic').length}`],
    ['  by origin class', Object.entries(by3).map(([k, n]) => `${k} ${n}`).join(', ') || '-'],
    ['people who could still make it (window open)', `${allIL.filter((p) => p.j.state === 'open').length}`],
    ['people who already have 2 meaningful days in the window and can still make it', `${allIL.filter((p) => p.j.state === 'open' && p.j.md.filter((x) => x <= 13).length === 2).length}`],
    ['people with 3+ meaningful days ever (any window)', `${allIL.filter((p) => p.ms.length >= 3).length}`]
  ], 'אורגני = מקור מזוהה מרשת חברתית או מחיפוש. אייפון מחנות האפליקציות בלי מודעה = "לא ידוע", כי חבר שהתבקש להוריד וצופה בסרטון נראים אותו דבר.');

  // standard return columns by origin class (D1 / D7 / week 1), from retention-def, over the main period
  print('6. D1 / D7 / שבוע 1 לפי סוג מקור (ישראל, תקופה ראשית)', ['class', ...R.HEAD.map((h) => h)], Object.entries(
    base.reduce((g, p) => { (g[CLASS_HE[p.cls]] = g[CLASS_HE[p.cls]] || []).push(p); return g; }, {})).map(([k, v]) => {
    const e1 = v.filter((p) => dd(p.d0, td) >= 2), n1 = e1.filter((p) => p.ds.some((x) => dd(p.d0, x) === 1));
    const e7 = v.filter((p) => dd(p.d0, td) >= 8), n7 = e7.filter((p) => p.ds.some((x) => dd(p.d0, x) === 7));
    const nw = e7.filter((p) => p.ds.some((x) => { const q = dd(p.d0, x); return q >= 1 && q <= 7; }));
    const r = (a, b) => (b ? Math.round((100 * a) / b) : '-');
    return [k, e1.length, n1.length, r(n1.length, e1.length), e7.length, n7.length, r(n7.length, e7.length), nw.length, r(nw.length, e7.length)];
  }));

  // ---------- 7. people whose first open was inside TikTok's built-in browser: what did they actually get to? ----------
  // (3.12, his question: 13 such people since 19.11 and none did a meaningful action. Technical problem or just low intent?)
  const tt = people.filter((p) => p.surf === 'in_app_browser' && /tiktok/i.test(s(p.ia0) || s(p.fin))).sort((a, b) => (a.d0 < b.d0 ? -1 : 1));
  if (tt.length) {
    const q = tt.map((p) => `'${p.pid}'`).join(', ');
    const d = await hogql(`
      SELECT toString(person_id), count(), dateDiff('second', min(timestamp), max(timestamp)),
        uniqExact(${DAY}), groupUniqArray(event),
        countIf(event = 'lesson_started'), countIf(event = 'question_answered'), countIf(event = 'lesson_completed'),
        countIf(event IN ('lesson_exited', 'lesson_abandoned')), countIf(event = 'app_error'),
        argMaxIf(${P('message')}, timestamp, event = 'app_error'),
        countIf(event = 'inapp_open_tapped'), countIf(event = 'inapp_auto_stayed'), countIf(event = 'inapp_prompt_shown'),
        groupUniqArray(${P('surface')}), any(${P('$os')}), any(${P('$os_version')}), any(${P('$browser')}), any(toString(properties.$viewport_height)),
        groupUniqArrayIf(${P('in_app')}, ${P('in_app')} != '')
      FROM events WHERE ${SINCE} AND toString(person_id) IN (${q}) GROUP BY person_id LIMIT 1000`);
    const m = {}; for (const r of d) m[r[0]] = r;
    const firstEv = await hogql(`
      SELECT toString(person_id), groupArray(event) FROM (
        SELECT person_id, event FROM events WHERE ${SINCE} AND toString(person_id) IN (${q}) ORDER BY timestamp LIMIT 100000)
      GROUP BY person_id`);
    // all events inside 5 seconds, 10 or fewer, nothing tapped: the same 8-event burst the Play test devices left (2.12)
    const bot = (r) => r.length && Number(r[1]) <= 10 && Number(r[2]) <= 5 && !Number(r[5]) && !(r[4] || []).includes('app_hidden');
    const fe = {}; for (const r of firstEv) fe[r[0]] = (r[1] || []).filter((e) => !/^\$/.test(e)).slice(0, 14).join(' > ');
    print(`7. נכנסו לראשונה מהדפדפן של טיקטוק (n=${tt.length}, מאז 1.10, כל המדינות; שורה לאדם, בלי מזהים)`,
      ['#', 'from', 'IL', 'os', 'ver', 'events', 'secs', 'days', 'lesson started', 'answers', 'lessons done', 'exited lesson', 'errors', 'last error',
        'tapped open-in-browser', 'auto-escape stayed', 'surfaces', 'status', 'meaningful days', 'paid promo visit', 'viewport h', 'looks automated'],
      tt.map((p, i) => { const r = m[p.pid] || []; return [i + 1, p.d0 >= FROM ? 'new' : 'old', p.il ? 'IL' : p.c, `${s(r[15])} ${s(r[16])}`, s(p.v0), r[1], r[2], r[3],
        r[5], r[6], r[7], r[8], r[9], s(r[10]).slice(0, 40), r[11], r[12], (r[14] || []).filter(Boolean).join('/'), p.status, p.ms.length,
        p.paidLp ? 'yes' : '', s(r[18]), bot(r) ? 'yes' : '']; }),
      'secs = שניות בין האירוע הראשון לאחרון. surfaces = כל המשטחים שבהם האדם נראה (browser = עבר לדפדפן עם אותו מזהה).');
    const ilNew = tt.filter((p) => p.il && p.d0 >= FROM), hum = ilNew.filter((p) => !bot(m[p.pid] || []));
    console.log(`  ישראל מאז ${FROM}: ${ilNew.length}; נראים אוטומטיים ${ilNew.length - hum.length}; אנשים: ${hum.length}, מהם התחילו שיעור ${hum.filter((p) => Number((m[p.pid] || [])[5]) > 0).length}, הגיעו מקידום ממומן ${hum.filter((p) => p.paidLp).length}.`);
    print('7א. רצף האירועים הראשונים (14 ראשונים, בלי אירועי מערכת)', ['#', 'first events'], tt.map((p, i) => [i + 1, fe[p.pid] || '-']));
  }

  // ---------- 8. how lessons are left in the middle (sizes the "why did you stop?" question; a quit button vs just closing) ----------
  const ex = await hogql(`
    SELECT ${P('reason')}, count(), uniqExact(person_id), countIf(${P('first_time')} = 'true'), countIf(${P('lesson_id')} = '0.2')
    FROM events WHERE timestamp >= toDateTime('${FROM} 00:00:00') AND ${T} AND event = 'lesson_exited' AND properties.$geoip_country_code = 'IL'
    GROUP BY 1 ORDER BY 2 DESC LIMIT 20`);
  print(`8. יציאה משיעור באמצע (ישראל, מאז ${FROM}, lesson_exited לפי סיבה; lesson_abandoned קיים רק מ-0.50)`, ['reason', 'times', 'people', 'first time in that lesson', 'in lesson 1 (0.2)'],
    ex.map((r) => [s(r[0]) || '-', r[1], r[2], r[3], r[4]]),
    'quit = כפתור היציאה בשיעור (שם תופיע השאלה). back = כפתור החזרה של הטלפון. מי שפשוט סגר את האפליקציה לא נספר כאן.');

  // ---------- 9. the strategic question (3.12): do people come back for learning, or for tools that solve their own money problem? ----------
  // Every meaningful day of an IL person with meaningful actions on 2+ days, split by what was done that day.
  const multi = people.filter((p) => p.il && p.ms.length >= 2);
  if (multi.length) {
    const q9 = multi.map((p) => `'${p.pid}'`).join(', ');
    const dd9 = await hogql(`
      SELECT toString(person_id), ${DAY},
        countIf(event IN ('lesson_completed', 'practice_completed', 'repair_completed', 'skip_test_passed')) > 0,
        countIf(event IN ('tool_completed', 'tool_used', 'calculator_used', 'simulation_completed', 'practical_action_completed', 'practical_goal_checked')) > 0
      FROM events WHERE ${SINCE} AND toString(person_id) IN (${q9}) AND ${MEAN} GROUP BY 1, 2 LIMIT 50000`);
    const per = {};
    for (const r of dd9) { const o = (per[r[0]] = per[r[0]] || { L: 0, T: 0, B: 0 }); const l = !!Number(r[2]), t = !!Number(r[3]); if (l && t) o.B++; else if (t) o.T++; else o.L++; }
    const rowsOf = (xs, label) => {
      const t = xs.reduce((a, p) => { const o = per[p.pid] || { L: 0, T: 0, B: 0 }; a.L += o.L; a.T += o.T; a.B += o.B; if (o.T + o.B > 0) a.anyT += 1; if (o.T > 0) a.toolOnly += 1; return a; }, { L: 0, T: 0, B: 0, anyT: 0, toolOnly: 0 });
      const n = t.L + t.T + t.B;
      return [label, xs.length, n, pc(t.L, n), pc(t.T, n), pc(t.B, n), pc(t.anyT, xs.length), pc(t.toolOnly, xs.length)];
    };
    print('9. בשביל מה חוזרים? כל יום עם פעולה משמעותית (ישראל, מי שעשו פעולה משמעותית ב-2+ ימים, מאז 1.10)',
      ['group', 'people', 'meaningful days', 'learning only', 'tool / simulation / personal step only', 'both', 'people with a tool day', 'people with a tool-only day'],
      [rowsOf(multi, 'meaningful on 2+ days'), rowsOf(multi.filter((p) => p.ms.length >= 3), 'meaningful on 3+ days'), rowsOf(multi.filter((p) => p.j.met), 'recurring (E15)')],
      'כלים = מחשבונים, סימולציה, צעד אישי ובדיקת יעד. אם ימי "כלי בלבד" נשארים נדירים גם אחרי הגיוס, ההשערה שהכלים הם הסיבה לחזור נחלשת.');
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
