/* Tools check (16.12.2026, Jonathan: "how many come into the tools page and everything that tells us if it is relevant
   and how good it is"). Measurement only: it reads events the app already sends (tools_viewed, tool_opened, tool_used,
   tool_completed, calculator_used, tool_returned, tool_unlocked, tool_locked_tapped, lesson_started_from_tool,
   share_completed from the discharge tool, plan_copied, $screen). Nothing in the app changes.
   People = Israel (country of the first open), team left out (tools/team.js). Counts only, never an id (public log). */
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
async function section(title, head, query) {
  try { print(title, head, await hogql(query)); } catch (e) { console.log(`\n=== ${title} === FAILED: ${String(e.message || e).slice(0, 300)}`); }
}

const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const CTRY = 'toString(properties.$geoip_country_code)';
const OPEN = "event IN ('app_opened', 'day_started')";
const SINCE = "timestamp >= toDateTime('2026-10-01 00:00:00')";
const FROM19 = "timestamp >= toDateTime('2026-11-19 00:00:00', 'Asia/Jerusalem')";
const P = (k) => `toString(properties.${k})`;
// one tool id for every event of a tool (the discharge calculator sends calculator_*; the rest send tool_id)
const TID = `if(event IN ('calculator_used', 'calculator_opened', 'calculator_official_clicked'), 'discharge', if(event = 'share_completed', if(${P('from')} = 'grant_tool', 'discharge', 'left_at_discharge'), if(event = 'plan_copied', 'my_plan', ${P('tool_id')})))`;
const TOOL_EV = "('tool_unlocked', 'tool_locked_tapped', 'tool_opened', 'tool_used', 'tool_completed', 'calculator_used', 'tool_returned', 'lesson_started_from_tool', 'share_completed', 'plan_copied')";
const USED = "event IN ('tool_used', 'tool_completed', 'calculator_used')";

(async () => {
  if (!API_KEY) throw new Error('POSTHOG_API_KEY is missing.');
  if (!PROJECT) PROJECT = String(((await api('/api/projects/')).results || [])[0].id);
  const now = await hogql(`SELECT toString(toTimeZone(now(), 'Asia/Jerusalem'))`);
  console.log(`Tools check (Israel, team out). Now: ${now[0] && now[0][0]}`);
  const team = await loadTeam(hogql);
  const T = team.not();
  console.log(team.line());

  // every person from Israel: first open day (Israel time) and whether they finished lesson 1 on that day
  const PPL = `
    SELECT person_id, d0, fl = d0 AS fin0 FROM (
      SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c,
        minIf(toDate(${IL}), event = 'lesson_completed') AS fl
      FROM events WHERE (${OPEN} OR event = 'lesson_completed') AND ${SINCE} AND ${T} GROUP BY person_id HAVING countIf(${OPEN}) > 0
    ) WHERE c = 'IL'`;
  const ILP = `person_id IN (SELECT person_id FROM (${PPL}))`;
  const NEWP = `person_id IN (SELECT person_id FROM (${PPL}) WHERE d0 >= toDate('2026-11-19'))`;

  // 0. from the grant calculator to the lesson on the deposit (0.80, config.calculator.lessonDoor). Within 24 hours of seeing the line.
  await section('0. מהמחשבון לשיעור על הפיקדון (0.80): מי שראה את השורה, לפי מה שהיה לו באותו רגע',
    ['had finished a lesson', 'iPhone app', 'people', 'tapped', '% tapped', 'started the lesson', '% started', 'finished it', '% finished'], `
    SELECT if(before > 0, 'yes', 'no') AS b, app, count(), countIf(tp), round(100 * countIf(tp) / count()), countIf(st), round(100 * countIf(st) / count()), countIf(fin), round(100 * countIf(fin) / count())
    FROM (
      SELECT s.person_id AS pid, any(s.before) AS before, any(s.app) AS app,
        countIf(e.event = 'calc_lesson_tapped' AND e.timestamp >= s.t0 AND e.timestamp < s.t0 + INTERVAL 1 DAY) > 0 AS tp,
        countIf(e.event = 'lesson_started_from_tool' AND e.timestamp >= s.t0 AND e.timestamp < s.t0 + INTERVAL 1 DAY) > 0 AS st,
        countIf(e.event = 'lesson_completed' AND e.timestamp >= s.t0 AND e.timestamp < s.t0 + INTERVAL 1 DAY) > 0 AS fin
      FROM (SELECT person_id, min(timestamp) AS t0, argMin(toFloat(properties.lessons_done), timestamp) AS before, argMin(${P('native')}, timestamp) = 'ios' AS app
        FROM events WHERE event = 'calc_lesson_shown' AND ${FROM19} AND ${T} AND ${ILP} GROUP BY person_id) s
      LEFT JOIN (SELECT person_id, event, timestamp FROM events WHERE ${FROM19} AND ${T} AND (event = 'calc_lesson_tapped'
        OR (event = 'lesson_started_from_tool' AND ${P('tool_id')} = 'discharge') OR (event = 'lesson_completed' AND ${P('lesson_id')} = '2.1'))) e ON e.person_id = s.person_id
      GROUP BY s.person_id
    ) GROUP BY b, app ORDER BY b, app`);

  // 0b. 0.81: "what will you do with the grant?" under the calculator (config.calculator.grantAsk). Everything is counted from
  // the first time the person saw the question, with no time limit: opening an account takes days.
  await section('0ב. 0.81: "מה תעשה עם המענק?": מי שראה את השאלה, לפי התשובה האחרונה שלו (כולם מישראל)',
    ['last answer', 'people', 'tapped the lesson', '% tapped', 'finished 2.4', 'saw an offer', "tapped a partner's link"], `
    SELECT if(ans = '', 'no answer', ans) AS a, count(), countIf(tp), round(100 * countIf(tp) / count()), countIf(fin), countIf(ofr), countIf(lnk)
    FROM (
      SELECT s.person_id AS pid, argMaxIf(e.ans1, e.timestamp, e.event = 'grant_answered') AS ans,
        countIf(e.event = 'grant_lesson_tapped') > 0 AS tp,
        countIf(e.event = 'lesson_completed') > 0 AS fin, countIf(e.event = 'partner_offer_seen') > 0 AS ofr, countIf(e.event = 'partner_link_clicked') > 0 AS lnk
      FROM (SELECT person_id, min(timestamp) AS t0 FROM events WHERE event = 'grant_ask_shown' AND ${FROM19} AND ${T} AND ${ILP} GROUP BY person_id) s
      LEFT JOIN (SELECT person_id, event, timestamp, coalesce(${P('answer')}, '') AS ans1 FROM events WHERE ${FROM19} AND ${T} AND (event IN ('grant_answered', 'grant_lesson_tapped', 'partner_offer_seen', 'partner_link_clicked')
        OR (event = 'lesson_completed' AND ${P('lesson_id')} = '2.4'))) e ON e.person_id = s.person_id
      WHERE e.event IS NULL OR e.event = '' OR e.timestamp >= s.t0
      GROUP BY s.person_id
    ) GROUP BY a ORDER BY count() DESC`);

  // 0c. 0.85: the grant as a message to a friend (config.calculator.share). The other calculator's card is from 'left_tool', never here.
  // Goal (Nehorai, 29.12, the same as the other card's): 10% of the people who saw the button finish a share.
  await section('0ג. 0.85: "לשלוח לחבר ולהשוות" במחשבון המענק: מי שראה את הכפתור, ומה עשה (היעד: 10% שיתפו)',
    ['came from', 'saw the button', 'tapped', '% tapped', 'shared (or WhatsApp opened)', '% shared'], `
    SELECT src, count(), countIf(tp), round(100 * countIf(tp) / count()), countIf(sh), round(100 * countIf(sh) / count())
    FROM (
      SELECT person_id, if(countIf(event = 'grant_share_shown' AND ${P('tool_from')} = 'share_link') > 0, 'a friend', 'by themselves') AS src,
        countIf(event = 'share_clicked') > 0 AS tp,
        countIf(event = 'share_completed' OR (event = 'share_clicked' AND ${P('method')} = 'wa_link')) > 0 AS sh
      FROM events WHERE ${FROM19} AND ${T} AND ${ILP} AND (event = 'grant_share_shown' OR (event IN ('share_clicked', 'share_completed') AND ${P('from')} = 'grant_tool'))
      GROUP BY person_id HAVING countIf(event = 'grant_share_shown') > 0
    ) GROUP BY src ORDER BY src`);

  await section('0ג. חדשים שהגיעו מכפתור המענק של חבר (בלי מי שהוריד מהאפ סטור: שם הקישור לא עובר)',
    ['new people', 'used the grant calculator', 'finished a lesson'], `
    SELECT count(), countIf(cu), countIf(ls) FROM (
      SELECT person_id, countIf(event = 'calculator_used') > 0 AS cu, countIf(event = 'lesson_completed') > 0 AS ls
      FROM events WHERE ${FROM19} AND ${T} AND ${ILP} GROUP BY person_id
      HAVING countIf(event = 'first_open' AND ${P('ref')} IN ('share_grant', 'lp_share_grant')) > 0)`);

  // 0c, the details: where the people who tapped stopped, and whether the two things under the button lost taps to it.
  await section('0ג. מי שלחצו על הכפתור: איפה זה נעצר (ביטל, נכשל, נשלח)',
    ['iPhone app', 'before / from the picture (30.12 12:08)', 'saw', 'tapped', 'cancelled', 'failed', 'shared (or WhatsApp opened)', 'errors'], `
    SELECT app, per, count(), countIf(tp), countIf(ca), countIf(fa), countIf(sh), arrayStringConcat(groupUniqArrayArray(er), ' ')
    FROM (
      SELECT person_id, argMin(${P('native')}, timestamp) = 'ios' AS app,
        if(minIf(timestamp, event = 'grant_share_shown') < toDateTime('2026-12-30 10:08:00', 'UTC'), 'before', 'from') AS per,
        countIf(event = 'share_clicked') > 0 AS tp, countIf(event = 'share_cancelled') > 0 AS ca, countIf(event = 'share_failed') > 0 AS fa,
        countIf(event = 'share_completed' OR (event = 'share_clicked' AND ${P('method')} = 'wa_link')) > 0 AS sh,
        groupUniqArrayIf(coalesce(${P('error')}, ''), event = 'share_failed') AS er
      FROM events WHERE ${FROM19} AND ${T} AND ${ILP} AND (event = 'grant_share_shown' OR (event IN ('share_clicked', 'share_completed', 'share_cancelled', 'share_failed') AND ${P('from')} = 'grant_tool'))
      GROUP BY person_id HAVING countIf(event = 'grant_share_shown') > 0
    ) GROUP BY app, per ORDER BY app, per`);

  await section('0ג. מה שמתחת לכפתור השיתוף, לפני ואחרי שהוא עלה (29.12 18:33): אותו אדם נספר לפי הפעם הראשונה שראה',
    ['what', 'first seen', 'people', 'tapped / answered', '%'], `
    SELECT w, per, count(), countIf(n > 0), round(100 * countIf(n > 0) / count())
    FROM (
      SELECT person_id, w, if(minIf(timestamp, shown) < toDateTime('2026-12-29 16:33:00', 'UTC'), 'before', 'from') AS per, countIf(NOT shown) AS n
      FROM (SELECT person_id, timestamp, if(event LIKE 'calc_lesson%', 'the deposit lesson', 'what to do with the grant') AS w, event IN ('calc_lesson_shown', 'grant_ask_shown') AS shown
        FROM events WHERE ${FROM19} AND ${T} AND ${ILP} AND event IN ('calc_lesson_shown', 'calc_lesson_tapped', 'grant_ask_shown', 'grant_answered'))
      GROUP BY person_id, w HAVING countIf(shown) > 0
    ) GROUP BY w, per ORDER BY w, per`);

  // 1. how many reach the tools page at all
  await section('1. מי מגיע לעמוד הכלים: חדשים מישראל מאז 19.11 (כמה מהם ראו את העמוד אי פעם, פתחו כלי, השתמשו בכלי)',
    ['group', 'people', 'saw the tools page', '% saw', 'opened a tool (any way)', '% opened', 'used a tool (got a result)', '% used', 'came back to a tool on another day', 'went from a tool to a lesson'], `
    SELECT g, count(), countIf(tv), round(100 * countIf(tv) / count()), countIf(op), round(100 * countIf(op) / count()), countIf(us), round(100 * countIf(us) / count()), countIf(rt), countIf(ls)
    FROM (
      SELECT p.person_id AS pid, p.fin0 AS fin0, coalesce(e.tv, 0) AS tv, coalesce(e.op, 0) AS op, coalesce(e.us, 0) AS us, coalesce(e.rt, 0) AS rt, coalesce(e.ls, 0) AS ls, coalesce(e.f1, 0) AS f1
      FROM (SELECT person_id, d0, fl IS NOT NULL AND fl = d0 AS fin0 FROM (
        SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c,
          minIf(toDate(${IL}), event = 'lesson_completed') AS fl
        FROM events WHERE (${OPEN} OR event = 'lesson_completed') AND ${SINCE} AND ${T} GROUP BY person_id HAVING countIf(${OPEN}) > 0
      ) WHERE c = 'IL' AND d0 >= toDate('2026-11-19')) p
      LEFT JOIN (
        SELECT person_id, countIf(event = 'tools_viewed') > 0 AS tv, countIf(event = 'tool_opened' OR event = 'calculator_opened') > 0 AS op, countIf(${USED}) > 0 AS us,
          countIf(event = 'tool_returned') > 0 AS rt, countIf(event = 'lesson_started_from_tool') > 0 AS ls, countIf(event = 'lesson_completed') > 0 AS f1
        FROM events WHERE ${FROM19} AND ${T} GROUP BY person_id
      ) e ON p.person_id = e.person_id
    ) ARRAY JOIN arrayFilter(x -> x != '', ['1 all new', if(f1, '2 finished a lesson', ''), if(NOT f1, '3 never finished a lesson', '')]) AS g
    GROUP BY g ORDER BY g`);

  // 2. visits to the page, by week
  await section('2. ביקורים בעמוד הכלים לפי שבוע (כל האנשים מישראל, לא רק חדשים): אנשים, ביקורים, ומאיפה הגיעו',
    ['week from (Sun)', 'people on the tools page', '% of people active that week', 'people active that week', 'visits', 'from the nav bar', 'from the intro', 'from elsewhere'], `
    SELECT v.w, v.pp, round(100 * v.pp / greatest(a.ap, 1)), a.ap, v.n, v.nav, v.intro, v.other FROM (
      SELECT toString(toStartOfWeek(toDate(${IL}), 0)) AS w, uniq(person_id) AS pp, count() AS n, countIf(${P('from')} = 'nav') AS nav, countIf(${P('from')} = 'intro') AS intro, countIf(${P('from')} NOT IN ('nav', 'intro')) AS other
      FROM events WHERE event = 'tools_viewed' AND ${FROM19} AND ${T} AND ${ILP} GROUP BY w) v
    LEFT JOIN (
      SELECT toString(toStartOfWeek(toDate(${IL}), 0)) AS w, uniq(person_id) AS ap
      FROM events WHERE ${OPEN} AND ${FROM19} AND ${T} AND ${ILP} GROUP BY w) a ON v.w = a.w
    ORDER BY v.w`);

  // 3. how long people stay on the page (the $screen event after it carries the seconds)
  await section('3. כמה זמן נשארים בעמוד הכלים (לפי המסך הבא), ולאן הולכים משם',
    ['next screen', 'times', 'people', 'median seconds on the tools page', 'left within 5 s'], `
    SELECT ${P('$screen_name')}, count(), uniq(person_id), round(median(toFloat(properties.prev_sec))), countIf(toFloat(properties.prev_sec) < 5)
    FROM events WHERE event = '$screen' AND ${P('prev_screen')} = 'tools' AND ${FROM19} AND ${T} AND ${ILP}
    GROUP BY 1 ORDER BY 2 DESC LIMIT 12`);
  await section('3ב. כל הביקורים בעמוד הכלים ביחד',
    ['visits', 'people', 'median seconds', 'p75 seconds', 'left within 5 s', '% left within 5 s'], `
    SELECT count(), uniq(person_id), round(median(toFloat(properties.prev_sec))), round(quantile(0.75)(toFloat(properties.prev_sec))),
      countIf(toFloat(properties.prev_sec) < 5), round(100 * countIf(toFloat(properties.prev_sec) < 5) / count())
    FROM events WHERE event = '$screen' AND ${P('prev_screen')} = 'tools' AND ${FROM19} AND ${T} AND ${ILP}`);

  // 4. per tool: from unlocked to used, returned and a lesson after it
  await section('4. כל כלי לחוד (אנשים מישראל מאז 19.11): נפתח להם, לחצו על נעול, פתחו, השתמשו, חזרו ביום אחר, עברו לשיעור, שיתפו או העתיקו',
    ['tool', 'unlocked', 'tapped while locked', 'opened (people, incl. calculator from a lesson card)', 'opens', 'first opens', 'used, got a result (people)', '% used of opened', 'came back on another day', 'lesson right after', 'shared or copied'], `
    SELECT ${TID} AS tid, uniqIf(person_id, event = 'tool_unlocked'), uniqIf(person_id, event = 'tool_locked_tapped'), uniqIf(person_id, event IN ('tool_opened', 'calculator_opened')),
      countIf(event IN ('tool_opened', 'calculator_opened')), countIf(event = 'tool_opened' AND ${P('first_open')} = 'true'), uniqIf(person_id, ${USED}),
      round(100 * uniqIf(person_id, ${USED}) / greatest(uniqIf(person_id, event IN ('tool_opened', 'calculator_opened')), 1)),
      uniqIf(person_id, event = 'tool_returned'), uniqIf(person_id, event = 'lesson_started_from_tool'),
      uniqIf(person_id, (event = 'share_completed' AND ${P('from')} IN ('left_tool', 'grant_tool')) OR (event = 'plan_copied' AND ${P('ok')} = 'true'))
    FROM events WHERE (event IN ${TOOL_EV} OR event = 'calculator_opened') AND ${FROM19} AND ${T} AND ${ILP}
      AND (event != 'share_completed' OR ${P('from')} IN ('left_tool', 'grant_tool'))
    GROUP BY tid ORDER BY 4 DESC`);

  // 5. where each tool is opened from (the tools page, a lesson card, the profile...)
  await section('5. מאיפה פותחים כל כלי (tool_opened.from)',
    ['tool', 'from', 'opens', 'people'], `
    SELECT ${P('tool_id')}, ${P('from')}, count(), uniq(person_id)
    FROM events WHERE event = 'tool_opened' AND ${FROM19} AND ${T} AND ${ILP} GROUP BY 1, 2 ORDER BY 1, 3 DESC`);

  // 6. per day, last 14 days
  await section('6. לפי יום, 14 ימים אחרונים (ישראל): אנשים בעמוד הכלים, פתיחות כלי, שימושים, חזרה לכלי',
    ['day', 'people on the tools page', 'page visits', 'people who opened a tool', 'tool opens', 'people who used a tool', 'came back to a tool'], `
    SELECT toString(toDate(${IL})) AS d, uniqIf(person_id, event = 'tools_viewed'), countIf(event = 'tools_viewed'), uniqIf(person_id, event = 'tool_opened'),
      countIf(event = 'tool_opened'), uniqIf(person_id, ${USED}), uniqIf(person_id, event = 'tool_returned')
    FROM events WHERE event IN ('tools_viewed', 'tool_opened', 'tool_used', 'tool_completed', 'calculator_used', 'tool_returned')
      AND timestamp >= now() - INTERVAL 14 DAY AND ${T} AND ${ILP} GROUP BY d ORDER BY d`);

  // 7. do tools go with coming back? Only people who finished a lesson on day 0, so the tool is not just a sign of a keen person
  //    who would come back anyway (it still is partly: read it as a hint, not as proof)
  await section('7. האם כלים הולכים יחד עם חזרה? חדשים מישראל מאז 19.11 שסיימו שיעור ביום הראשון, לפי האם פתחו כלי באותו יום. (רמז, לא הוכחה: מי שפותח כלי הוא גם מי שממילא מתעניין יותר)',
    ['opened a tool on day 0', 'people', 'D1 eligible', 'came back on day 1', 'D1 %', 'week-1 eligible', 'back on days 1-7', 'week-1 %'], `
    SELECT t0, count(), countIf(e1), countIf(e1 AND b1), round(100 * countIf(e1 AND b1) / greatest(countIf(e1), 1)), countIf(e7), countIf(e7 AND b7), round(100 * countIf(e7 AND b7) / greatest(countIf(e7), 1))
    FROM (
      SELECT p.person_id, p.d0 AS d0, has(o.ds, p.d0) AS t0d, if(has(o.ds, p.d0), 'yes', 'no') AS t0,
        p.d0 + 1 < today() AS e1, has(a.ds, p.d0 + 1) AS b1, p.d0 + 8 <= today() AS e7, arrayExists(x -> x > p.d0 AND x <= p.d0 + 7, a.ds) AS b7
      FROM (SELECT person_id, d0 FROM (${PPL}) WHERE d0 >= toDate('2026-11-19') AND fin0) p
      LEFT JOIN (SELECT person_id, groupUniqArray(toDate(${IL})) AS ds FROM events WHERE (event = 'tool_opened' OR event = 'calculator_opened') AND ${FROM19} AND ${T} GROUP BY person_id) o ON p.person_id = o.person_id
      LEFT JOIN (SELECT person_id, groupUniqArray(toDate(${IL})) AS ds FROM events WHERE ${OPEN} AND ${FROM19} AND ${T} GROUP BY person_id) a ON p.person_id = a.person_id
    ) GROUP BY t0 ORDER BY t0 DESC`);

  // 9. the discharge calculator "כמה יישאר לך בשחרור?" (left_at_discharge) on day 0, iPhone app only, and coming back the next day.
  //    Split by whether they finished a lesson on day 0, so the calculator is not just a stand-in for "finished lesson 1".
  const IOS = "(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')";
  const LAD = `(event IN ('tool_opened', 'tool_used', 'tool_completed') AND ${P('tool_id')} = 'left_at_discharge')`;
  await section('9. המחשבון "כמה יישאר לך בשחרור?" ביום הראשון: חדשים מישראל באפליקציה לאייפון מאז 19.11, האם חזרו למחרת (רמז, לא הוכחה)',
    ['finished a lesson on day 0', 'opened the calculator on day 0', 'people', 'D1 eligible', 'came back on day 1', 'D1 %', 'week-1 eligible', 'back on days 1-7', 'week-1 %'], `
    SELECT if(g = 0, 'all', if(fin, 'yes', 'no')) AS f, if(calc, 'yes', 'no'), count(), countIf(e1), countIf(e1 AND b1), round(100 * countIf(e1 AND b1) / greatest(countIf(e1), 1)),
      countIf(e7), countIf(e7 AND b7), round(100 * countIf(e7 AND b7) / greatest(countIf(e7), 1))
    FROM (
      SELECT person_id, d0, has(cd, d0) AS calc, fl = d0 AS fin, d0 + 1 < today() AS e1, has(od, d0 + 1) AS b1, d0 + 8 <= today() AS e7,
        arrayExists(x -> x > d0 AND x <= d0 + 7, od) AS b7
      FROM (
        SELECT person_id, toDate(toTimeZone(minIf(timestamp, ${OPEN}), 'Asia/Jerusalem')) AS d0, argMinIf(${CTRY}, timestamp, ${OPEN}) AS c,
          argMinIf(${IOS}, timestamp, ${OPEN}) AS ios0, minIf(toDate(${IL}), event = 'lesson_completed') AS fl,
          groupUniqArrayIf(toDate(${IL}), ${LAD}) AS cd, groupUniqArrayIf(toDate(${IL}), ${OPEN}) AS od
        FROM events WHERE (${OPEN} OR event = 'lesson_completed' OR ${LAD}) AND ${SINCE} AND ${T} GROUP BY person_id HAVING countIf(${OPEN}) > 0
      ) WHERE c = 'IL' AND ios0 AND d0 >= toDate('2026-11-19')
    ) ARRAY JOIN [0, 1] AS g
    GROUP BY f, 2 ORDER BY f, 2 DESC`);

  // 8. what people chose inside the tools (ranges only)
  await section('8. מה בחרו בתוך הכלים (טווחים בלבד, בלי סכומים)',
    ['tool', 'choice', 'value', 'times', 'people'], `
    SELECT tid, k, v, count(), uniq(person_id) FROM (
      SELECT person_id, ${TID} AS tid, arrayJoin([('months_band', ${P('months_band')}), ('daily_band', ${P('daily_band')}), ('goal_set', ${P('goal_set')}),
        ('amount_band', ${P('amount_band')}), ('years', ${P('years')}), ('verdict', ${P('verdict')}), ('service_type', ${P('service_type')}), ('source', ${P('source')})]) AS kv,
        kv.1 AS k, kv.2 AS v
      FROM events WHERE ${USED} AND ${FROM19} AND ${T} AND ${ILP}
    ) WHERE isNotNull(v) AND v NOT IN ('', 'null') GROUP BY tid, k, v ORDER BY tid, k, 4 DESC`);
})().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
