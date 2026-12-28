/* One definition of "came back" for every report (2.12.2026).

   Why: the same weeks were quoted as D1 13% and D1 10%, and "back after a week" as 8% and 4%. Nothing was miscounted:
   13% was everyone new from Israel since 19.11 (13 of 103) and 10% was only the week from 26.11 (3 of 30), and the
   week numbers mixed "on day 7 exactly", "any day in the first week" and "day 7 or later". From now on every report
   takes its columns from here and prints the group next to the number.

   The definition (Israel time, team devices left out by tools/team.js):
     an open     = app_opened or day_started. The app sends app_opened on a fresh load and on coming back after 10+
                   minutes away, and day_started on the first screen of each new calendar day, so any real visit counts.
                   A reminder that arrives, or anything the server sends, is not an open.
     day 0       = the calendar day of the person's first open
     D1          = opened on day 0 + 1 (the calendar day after, not "24 hours later")
     D7          = opened on day 0 + 7, that day exactly
     week 1      = opened on any of days 1 to 7 (with few people this one moves first)
     activation  = finished a lesson on day 0
     later in week 1 = did not open on day 1, but did on one of days 2 to 7 (Jonathan, 28.12: joined on Sunday, nothing on
                   Monday and Tuesday, back on Wednesday: "a person who does come back"). They are inside week 1 and never
                   in D1, so D1 back + later in week 1 = week 1 back. Counted once day 7 is over, like week 1.
     return days = on how many of days 1 to 7 they opened the app
   Who is counted (only matured groups): a person joins the D1 count once their day 1 is over (day 0 is 2+ days ago),
   and the D7 and week 1 counts once their day 7 is over (day 0 is 8+ days ago). So "D1 eligible" is the base of the
   D1 percentage, and it is smaller than "new" while the latest days are still open.
   Always say which group: country by first open, the first-day range, and the surface (iPhone app / web).

   3.12.2026 (app 0.53), the KPI list of the analysis document (section 14):
     D30           = opened on day 0 + 30, that day exactly ("exact day")
     day 30+       = opened on day 30 or on any later day ("rolling"; it only grows with time, so it is always printed
                     next to D30 and never instead of it)
     Both join the count once day 30 is over (day 0 is 31+ days ago).
     activation 24h = finished a first lesson within 24 hours of the first open (by the clock, not by calendar day)
     time to first value = minutes from the first open to the end of the first lesson, for those who finished one
     meaningful action = a finished lesson, practice, streak rescue or passed skip test, a tool or calculator that gave
                     a result, the personal step or its goal check, a finished simulation, a daily check, a mission.
                     Opening the app is not one.
     north star    = people in a week (Sunday to Saturday) with 2+ meaningful actions on 2+ different days

   3.12.2026 (app 0.54), experiment "Finding 20 Genuine Recurring Users" (tools/recurring-users.js):
     recurring user = a meaningful action on 3 different days within the first 14 days (day 0 to day 13), and at least
                     one of those days in week 2 (day 7 to day 13). Judged once day 13 is over; before that a person is
                     "still open", never "not met", unless they already made it (possible from day 7).
     week 3 / week 4 = a meaningful action on days 14-20 / 21-27 (does the habit last after the first excitement)
     The north star above stays the weekly number; this one names the people the experiment looks for.

   Keep in mind when reading (Jonathan, 2.12): many iPhone installs are friends who were asked to install and rate.
   They cannot be told apart from video or ad people, so start and return rates are pulled down by them. */
'use strict';

const OPEN = "event IN ('app_opened', 'day_started')";
const IL = (x) => `toTimeZone(${x || 'timestamp'}, 'Asia/Jerusalem')`;
const DAY = (x) => `toDate(${IL(x)})`;
const TODAY = "toDate(toTimeZone(now(), 'Asia/Jerusalem'))";

// conditions on one person: d0 = their day 0 (Date), ds = the days they opened the app (Array(Date)), td = today (Date)
const can1 = (d0, td) => `${d0} <= addDays(${td}, -2)`;
const can7 = (d0, td) => `${d0} <= addDays(${td}, -8)`;
const d1 = (d0, ds, td) => `(${can1(d0, td)} AND has(${ds}, addDays(${d0}, 1)))`;
const d7 = (d0, ds, td) => `(${can7(d0, td)} AND has(${ds}, addDays(${d0}, 7)))`;
const w1 = (d0, ds, td) => `(${can7(d0, td)} AND arrayExists(x -> x >= addDays(${d0}, 1) AND x <= addDays(${d0}, 7), ${ds}))`;
const later = (d0, ds, td) => `(${can7(d0, td)} AND NOT has(${ds}, addDays(${d0}, 1)) AND arrayExists(x -> x >= addDays(${d0}, 2) AND x <= addDays(${d0}, 7), ${ds}))`;
const returnDays = (d0, ds) => `length(arrayFilter(x -> x >= addDays(${d0}, 1) AND x <= addDays(${d0}, 7), ${ds}))`;
const pct = (num, den) => `if(${den} = 0, NULL, round(100 * ${num} / ${den}))`;
const can30 = (d0, td) => `${d0} <= addDays(${td}, -31)`;
const d30 = (d0, ds, td) => `(${can30(d0, td)} AND has(${ds}, addDays(${d0}, 30)))`;
const r30 = (d0, ds, td) => `(${can30(d0, td)} AND arrayExists(x -> x >= addDays(${d0}, 30), ${ds}))`;

// the retention columns of a table, for a query over people with d0, ds and td (names can be changed)
function cols(d0, ds, td) {
  d0 = d0 || 'd0'; ds = ds || 'ds'; td = td || 'td';
  const e1 = `countIf(${can1(d0, td)})`, n1 = `countIf(${d1(d0, ds, td)})`;
  const e7 = `countIf(${can7(d0, td)})`, n7 = `countIf(${d7(d0, ds, td)})`, nw = `countIf(${w1(d0, ds, td)})`;
  return [e1, n1, pct(n1, e1), e7, n7, pct(n7, e7), nw, pct(nw, e7)].join(', ');
}
// the day-30 columns (their own table: almost nobody is 31 days old yet when a version is new)
function cols30(d0, ds, td) {
  d0 = d0 || 'd0'; ds = ds || 'ds'; td = td || 'td';
  const e = `countIf(${can30(d0, td)})`, n = `countIf(${d30(d0, ds, td)})`, r = `countIf(${r30(d0, ds, td)})`;
  return [e, n, pct(n, e), r, pct(r, e)].join(', ');
}
const HEAD30 = ['D30 eligible', 'D30 back (that day)', 'D30 %', 'day 30 or later (rolling)', 'rolling %'];
// what counts as a meaningful action (see the definition above)
const MEANINGFUL = "('lesson_completed', 'practice_completed', 'repair_completed', 'skip_test_passed', 'tool_completed', 'tool_used', 'calculator_used', " +
  "'practical_action_completed', 'practical_goal_checked', 'simulation_completed', 'daily_check_done', 'mission_completed')";
// the recurring-user window (see above): days 0..13, one of them 7..13, 3 different days
const RECURRING = { days: 3, window: 14, week2From: 7 };
const HEAD = ['D1 eligible', 'D1 back', 'D1 %', 'D7 eligible', 'D7 back (that day)', 'D7 %', 'week 1 back (days 1-7)', 'week 1 %'];

const LINES = [
  'ההגדרה (אחת לכל הדוחות, tools/retention-def.js; שעון ישראל, בלי מכשירי הצוות):',
  '  פתיחה = app_opened או day_started. יום 0 = היום של הפתיחה הראשונה.',
  '  D1 = פתחו ביום 0 + 1. D7 = פתחו ביום 0 + 7 בדיוק. שבוע 1 = פתחו באחד מהימים 1 עד 7.',
  '  "חזרו בשבוע, לא למחרת" = לא פתחו ביום 1, אבל פתחו באחד מהימים 2 עד 7. D1 ועוד הם = שבוע 1.',
  '  נספרים רק מי שהיום הזה כבר נגמר אצלם: D1 אחרי יומיים מהיום הראשון, D7 ושבוע 1 אחרי 8 ימים ("eligible").',
  '  לזכור: חלק מההתקנות באייפון הן חברים שהתבקשו להתקין ולדרג, ואי אפשר להפריד אותם. הם מורידים את האחוזים.',
  '  D30 = פתחו ביום 0 + 30 בדיוק. "יום 30 ומעלה" = פתחו ביום 30 או אחריו (רק גדל עם הזמן). נספרים אחרי 31 ימים.',
  '  הפעלה תוך 24 שעות = סיימו שיעור ראשון עד 24 שעות מהפתיחה הראשונה. פעולה משמעותית = שיעור, תרגול, כלי שנתן תוצאה,',
  '  הצעד האישי, סימולציה, בדיקה יומית, משימה (פתיחה לבדה לא נספרת).',
  '  משתמש קבוע = פעולה משמעותית ב-3 ימים שונים בימים 0-13, ולפחות אחד מהם בימים 7-13 (tools/recurring-users.js).'
];

module.exports = { RECURRING, OPEN, IL, DAY, TODAY, can1, can7, d1, d7, w1, later, returnDays, pct, cols, HEAD, LINES, can30, d30, r30, cols30, HEAD30, MEANINGFUL };
