'use strict';
// One-off (28.12): fault check of the 25.12 changes. Counts only. Not for main.
const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
const PH_API = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
const PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
const { loadTeam } = require('./team');
async function hogql(query) {
  const r = await fetch(`${PH_API}/api/projects/${PROJECT}/query/`, { method: 'POST', headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' }) });
  if (!r.ok) throw new Error(`${r.status}: ${(await r.text()).slice(0, 300)}`);
  return (await r.json()).results || [];
}
async function show(title, q) {
  try { console.log(`\n=== ${title} ===`); for (const r of await hogql(q)) console.log('  ' + r.map((x) => JSON.stringify(x)).join(' | ')); }
  catch (e) { console.log('FAILED ' + e.message); }
}
(async () => {
  const T = (await loadTeam(hogql)).not();
  const IL = `toString(properties.$geoip_country_code) = 'IL'`;
  const IOS = `(toString(properties.source) = 'ios' OR toString(properties.surface) = 'ios_app')`;
  const S = `timestamp >= toDateTime('2026-12-25 00:00:00', 'Asia/Jerusalem') AND ${T} AND ${IL}`;
  await show('practical_action_completed since 3.12: goal value, raw and as string', `SELECT toString(properties.goal), toString(properties.\`goal\`), JSONExtractString(toString(properties), 'goal'), toString(person.properties.practical_goal), count() FROM events WHERE event = 'practical_action_completed' AND timestamp >= toDateTime('2026-12-03 00:00:00') AND ${T} GROUP BY 1, 2, 3, 4 ORDER BY 5 DESC LIMIT 20`);
  await show('property names on practical_action_completed', `SELECT arrayJoin(JSONExtractKeys(toString(properties))) AS k, count() FROM events WHERE event = 'practical_action_completed' AND ${S} GROUP BY k HAVING k NOT LIKE '$%' ORDER BY k`);
  await show('events of the 25.12 changes, IL since 25.12: event, platform, version, events, people', `SELECT event, if(${IOS}, 'ios', 'web'), toString(properties.app_version), count(), uniq(person_id) FROM events WHERE ${S} AND event IN ('practical_action_shown','practical_action_answered','practical_action_completed','practical_action_skipped','practical_goal_change','practical_goal_shown','practical_goal_checked','practical_goal_not_yet','practical_goal_late','four_weeks_shown','vip_popup_shown','vip_popup_tapped','vip_unlocked') GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`);
  await show('detail: goal events', `SELECT event, toString(properties.goal), toString(properties.card), toString(properties.answer), toString(properties.zero), toString(properties.kind), toString(properties.action), count(), uniq(person_id) FROM events WHERE ${S} AND event IN ('practical_action_answered','practical_action_completed','practical_goal_shown','practical_goal_checked','vip_popup_shown','vip_popup_tapped') GROUP BY 1,2,3,4,5,6,7 ORDER BY 1,2,3`);
  await show('leave lesson 1: the offer and its result', `SELECT event, toString(properties.result), toString(properties.placement), toString(properties.from), if(${IOS}, 'ios', 'web'), count(), uniq(person_id) FROM events WHERE ${S} AND ((event = 'push_popup_shown' AND toString(properties.placement) = 'lesson_exit') OR (event IN ('reminder_ask_result','push_declined','native_reminder_on') AND (toString(properties.from) = 'lesson_exit' OR toString(properties.placement) = 'lesson_exit'))) GROUP BY 1,2,3,4,5 ORDER BY 1`);
})().catch((e) => { console.error(e.message); process.exit(1); });
