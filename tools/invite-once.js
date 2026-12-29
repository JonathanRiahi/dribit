/* One-off read (29.12.2026, Jonathan: "כמה יצרו קבוצות?", "מה עם הקישורים כמה ראו / לחצו"): groups and invitation links.
   Totals only, never an id, a name or a code (the Actions log of this repository is public). Team devices are counted apart. */
'use strict';
const { loadTeam } = require('./team.js');
const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
const PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
async function hogql(query) {
  for (let i = 0; ; i++) {
    const r = await fetch(`${PH_API}/api/projects/${PROJECT}/query/`, { method: 'POST',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' }) });
    if (r.ok) return (await r.json()).results || [];
    if (i >= 3 || (r.status < 500 && r.status !== 429)) throw new Error(`PostHog answered ${r.status}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 300)}`);
    await new Promise((s) => setTimeout(s, 15000));
  }
}
const P = (k) => `toString(properties.${k})`;
const IL = "toTimeZone(timestamp, 'Asia/Jerusalem')";
const CUT = (d) => `timestamp >= toDateTime('${d} 00:00:00', 'Asia/Jerusalem')`;
const W = "timestamp >= toDateTime('2026-10-01 00:00:00')";
async function print(title, head, q) {
  console.log(`\n=== ${title} ===\n  ${head.join(' | ')}`);
  try { for (const r of await hogql(q)) console.log('  ' + r.map((x) => (x === null || x === '' ? '-' : String(x))).join(' | ')); }
  catch (e) { console.log('  FAILED ' + e.message); process.exitCode = 1; }
}
(async () => {
  const team = await loadTeam(hogql);
  console.log(`team people left out: ${team.people}`);
  const EV = "('friends_viewed','group_create_opened','group_created','group_join_opened','group_invite_seen','group_joined','group_viewed','group_share_sheet','group_left','share_clicked','share_completed','share_failed','share_cancelled','invite_page_view','invite_page_tap','friend_gift_given','friend_reward','social_friends')";
  const cols = `uniqIf(person_id, ${CUT('2026-12-28')}), uniqIf(person_id, ${CUT('2026-12-28')} AND ${P('$geoip_country_code')} = 'IL'), uniqIf(person_id, ${CUT('2026-12-25')}), uniq(person_id), uniqIf(person_id, ${P('$geoip_country_code')} = 'IL'), count(), toString(min(${IL})), toString(max(${IL}))`;
  const head = ['people since 28.12', 'IL', 'people since 25.12', 'people all time', 'IL', 'times', 'first', 'last'];
  await print('events, team left out', ['event', ...head], `SELECT event, ${cols} FROM events WHERE ${W} AND event IN ${EV} AND ${team.not()} GROUP BY event ORDER BY event`);
  await print('groups, team included', ['event', ...head], `SELECT event, ${cols} FROM events WHERE ${W} AND event IN ('group_created','group_joined','group_invite_seen','invite_page_view','invite_page_tap') GROUP BY event ORDER BY event`);
  await print('group_joined by kind, team left out', ['from', 'new member', ...head], `SELECT ${P('from')}, ${P('new_member')}, ${cols} FROM events WHERE ${W} AND event = 'group_joined' AND ${team.not()} GROUP BY 1, 2 ORDER BY 1, 2`);
  await print('group_created per day', ['day', 'people (no team)', 'people (with team)'], `SELECT toDate(${IL}) AS d, uniqIf(person_id, ${team.not()}), uniq(person_id) FROM events WHERE ${W} AND event = 'group_created' GROUP BY d ORDER BY d`);
  await print('shares by place, team left out', ['event', 'from', ...head], `SELECT event, ${P('from')}, ${cols} FROM events WHERE ${W} AND event IN ('share_clicked','share_completed') AND ${team.not()} GROUP BY 1, 2 ORDER BY 1, 2`);
  await print('invite page, team left out', ['event', 'kind', 'to', ...head], `SELECT event, ${P('kind')}, ${P('to')}, ${cols} FROM events WHERE ${W} AND event IN ('invite_page_view','invite_page_tap') AND ${team.not()} GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`);
  await print('opened the app from an invitation (ref=share), team left out', ['event', ...head], `SELECT event, ${cols} FROM events WHERE ${W} AND event IN ('app_opened','lesson_completed') AND ${P('ref')} = 'share' AND ${team.not()} GROUP BY event`);
  await print('first came from a friend, team left out', ['source', ...head], `SELECT ${P('acquisition_source')}, ${cols} FROM events WHERE ${W} AND event = 'app_opened' AND ${team.not()} GROUP BY 1 ORDER BY 1`);
  await print('opened the app at all, team left out', ['event', ...head], `SELECT event, ${cols} FROM events WHERE ${W} AND event = 'app_opened' AND ${team.not()} GROUP BY event`);
})().catch((e) => { console.error(e.message); process.exit(1); });
