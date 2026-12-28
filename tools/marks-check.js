/* Marks check (28.12.2026, Jonathan: "אתה יכול לבדוק אם אנשים סימנו דברים באפליקציה, או שכתבו הערות").
   What people tapped as an answer or a rating, and how many wrote something, today against before (Israel time).
   Counts only, team excluded: no ids and never the free text (the Actions log of this repository is public). */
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
async function section(title, head, query) {
  try {
    const rows = await hogql(query);
    console.log(`\n=== ${title} ===`);
    console.log('  ' + head.join(' | '));
    for (const r of rows) console.log('  ' + r.map((x) => (x === null || x === undefined || x === '' ? '-' : String(x))).join(' | '));
  } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 400)}`); }
}
const P = (k) => `toString(properties.${k})`;
const DAY = "toDate(toTimeZone(timestamp, 'Asia/Jerusalem'))";
const TODAY = "toDate(toTimeZone(now(), 'Asia/Jerusalem'))";
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Marks check. Now: ${now[0] && now[0][0]} (Israel). Since 1.10, team out.`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());
  const HEAD = ['people today', 'people before today', 'taps today', 'taps before today'];
  const COLS = `uniqIf(person_id, ${DAY} = ${TODAY}), uniqIf(person_id, ${DAY} < ${TODAY}), countIf(${DAY} = ${TODAY}), countIf(${DAY} < ${TODAY})`;
  const by = (title, event, expr, extra) => section(title, ['value', ...HEAD],
    `SELECT ${expr} AS v, ${COLS} FROM events WHERE event = '${event}' AND ${SINCE} AND ${T}${extra ? ' AND ' + extra : ''} GROUP BY v ORDER BY uniq(person_id) DESC LIMIT 60`);

  await section('אנשים חדשים (פתיחה ראשונה) לפי מדינה ומשטח', ['country', 'surface', 'new today', 'new before today'], `
    SELECT c, s, countIf(d0 = ${TODAY}), countIf(d0 < ${TODAY}) FROM (
      SELECT person_id, toDate(toTimeZone(min(timestamp), 'Asia/Jerusalem')) AS d0,
        if(argMin(toString(properties.$geoip_country_code), timestamp) = 'IL', 'IL', 'other') AS c,
        multiIf(countIf(${P('source')} = 'ios' OR ${P('surface')} = 'ios_app') > 0, 'iPhone app',
          countIf(${P('source')} = 'android' OR ${P('surface')} = 'android_app') > 0, 'Android app', 'web') AS s
      FROM events WHERE ${R.OPEN} AND ${SINCE} AND ${T} GROUP BY person_id) GROUP BY c, s ORDER BY c, s`);

  await by('למה הפסיקו את השיעור', 'lesson_exit_reason_answered', P('reason'));
  await section('שאלת היציאה: הוצגה / ענו / דילגו', ['event', ...HEAD], `
    SELECT event, ${COLS} FROM events WHERE event IN ('lesson_exit_reason_shown', 'lesson_exit_reason_answered', 'lesson_exit_reason_skipped') AND ${SINCE} AND ${T} GROUP BY event ORDER BY event`);
  await by('למה הפסיקו: באיזה שיעור', 'lesson_exit_reason_answered', `concat(${P('lesson_id')}, ' / ', ${P('reason')})`);
  await by('למה הפסיקו: כמה מהשיעור עברו (אחוז)', 'lesson_exit_reason_answered', `concat(multiIf(toFloatOrZero(${P('pct')}) < 10, 'a 0-9', toFloatOrZero(${P('pct')}) < 33, 'b 10-32', toFloatOrZero(${P('pct')}) < 66, 'c 33-65', 'd 66-100'), ' / first lesson: ', if(${P('lessons_done')} = '0', 'yes', 'no'))`);
  await by('דירוג שיעור (great = מעולה, ok = בסדר, hard = לא ברור)', 'lesson_rated', "JSONExtractString(properties, 'rating')");
  await by('"לא ברור" לפי שיעור', 'lesson_rated', P('lesson_id'), "JSONExtractString(properties, 'rating') = 'hard'");
  await by('"מעולה" לפי שיעור', 'lesson_rated', P('lesson_id'), "JSONExtractString(properties, 'rating') = 'great'");
  await by('אתגר: רוצה עוד כאלה? (more / less)', 'simulation_rated', P('v'));
  await by('מה עושים עם המענק', 'grant_answered', P('answer'));
  await by('חושבים לפתוח תיק מסחר', 'invest_intent', P('answer'));
  await by('איפה אתם עומדים היום (מעל ההטבות)', 'partner_stand_answered', P('answer'));
  await by('מה הכי מפחיד', 'partner_fear_answered', P('answer'));
  await by('מתי', 'partner_when_answered', P('answer'));
  await by('פתחת את החשבון? (שאלת המשך)', 'partner_followup_answered', P('answer'));
  await by('בדיקה עצמית לפני הקישור', 'partner_selfcheck', `concat(${P('partner_id')}, ' / ', ${P('answer')})`);
  await by('סטטוס שבחרו', 'status_set', P('status'));

  // free text: how much of it there is, never the words themselves
  await by('משוב שנכתב (איפה נשלח / דירוג / מאיפה / יש טקסט)', 'feedback_sent',
    `concat(${P('channel')}, ' / rating ', ${P('rating')}, ' / ', ${P('context')}, ' / ', if(${P('text')} IN ('', 'null'), 'no text', 'has text'), ' / ', toString(${DAY}))`);
  await by('צור קשר: הודעה נשלחה', 'contact_sent', `concat(${P('topic')}, ' / ', ${P('channel')}, ' / ', toString(${DAY}))`);
  await by('צור קשר: לחצו על דרך פנייה', 'contact_channel', P('channel'));
  await section('הזמנה לשיחת משוב', ['event', ...HEAD], `
    SELECT event, ${COLS} FROM events WHERE event IN ('user_feedback_prompt_shown', 'user_feedback_prompt_accepted', 'user_feedback_prompt_dismissed', 'user_feedback_submitted', 'user_feedback_whatsapp_clicked', 'group_report_clicked', 'partner_help_tapped', 'review_link_opened') AND ${SINCE} AND ${T} GROUP BY event ORDER BY event`);
})().catch((e) => { console.error(e); process.exit(1); });
