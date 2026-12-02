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
   Who is counted (only matured groups): a person joins the D1 count once their day 1 is over (day 0 is 2+ days ago),
   and the D7 and week 1 counts once their day 7 is over (day 0 is 8+ days ago). So "D1 eligible" is the base of the
   D1 percentage, and it is smaller than "new" while the latest days are still open.
   Always say which group: country by first open, the first-day range, and the surface (iPhone app / web).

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
const pct = (num, den) => `if(${den} = 0, NULL, round(100 * ${num} / ${den}))`;

// the retention columns of a table, for a query over people with d0, ds and td (names can be changed)
function cols(d0, ds, td) {
  d0 = d0 || 'd0'; ds = ds || 'ds'; td = td || 'td';
  const e1 = `countIf(${can1(d0, td)})`, n1 = `countIf(${d1(d0, ds, td)})`;
  const e7 = `countIf(${can7(d0, td)})`, n7 = `countIf(${d7(d0, ds, td)})`, nw = `countIf(${w1(d0, ds, td)})`;
  return [e1, n1, pct(n1, e1), e7, n7, pct(n7, e7), nw, pct(nw, e7)].join(', ');
}
const HEAD = ['D1 eligible', 'D1 back', 'D1 %', 'D7 eligible', 'D7 back (that day)', 'D7 %', 'week 1 back (days 1-7)', 'week 1 %'];

const LINES = [
  'ההגדרה (אחת לכל הדוחות, tools/retention-def.js; שעון ישראל, בלי מכשירי הצוות):',
  '  פתיחה = app_opened או day_started. יום 0 = היום של הפתיחה הראשונה.',
  '  D1 = פתחו ביום 0 + 1. D7 = פתחו ביום 0 + 7 בדיוק. שבוע 1 = פתחו באחד מהימים 1 עד 7.',
  '  נספרים רק מי שהיום הזה כבר נגמר אצלם: D1 אחרי יומיים מהיום הראשון, D7 ושבוע 1 אחרי 8 ימים ("eligible").',
  '  לזכור: חלק מההתקנות באייפון הן חברים שהתבקשו להתקין ולדרג, ואי אפשר להפריד אותם. הם מורידים את האחוזים.'
];

module.exports = { OPEN, IL, DAY, TODAY, can1, can7, d1, d7, w1, pct, cols, HEAD, LINES };
