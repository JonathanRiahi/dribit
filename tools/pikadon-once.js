'use strict';
// one-off, not for main: did the grant calculator's users go on to a lesson more, before and after 0.80 / 0.81 / 0.85
const KEY=(process.env.POSTHOG_API_KEY||'').trim(), H='https://eu.posthog.com', PR=(process.env.POSTHOG_PROJECT_ID||'').trim();
const { loadTeam } = require('./team');
async function q(query){const r=await fetch(`${H}/api/projects/${PR}/query/`,{method:'POST',headers:{Authorization:`Bearer ${KEY}`,'Content-Type':'application/json'},body:JSON.stringify({query:{kind:'HogQLQuery',query},refresh:'force_blocking'})});if(!r.ok)throw new Error(r.status+(await r.text()).slice(0,300));return (await r.json()).results||[];}
const P=k=>`toString(properties.${k})`;
async function show(t,s){try{const x=await q(s);console.log('\n=== '+t);for(const r of x)console.log('  '+r.join(' | '));}catch(e){console.log('\n=== '+t+'\nFAILED '+e.message);}}
const D=t=>`toDateTime('${t}','Asia/Jerusalem')`;
(async()=>{
 const team=await loadTeam(q),T=team.not();console.log(team.line());
 const S="timestamp >= toDateTime('2026-11-01 00:00:00')";
 const W=t=>`multiIf(${t}<${D('2026-12-28 00:00:00')},'1 before 28.12',${t}<${D('2026-12-28 14:45:00')},'2 28.12 to 14:45',${t}<${D('2026-12-28 19:21:00')},'3 28.12 14:45-19:21',${t}<${D('2026-12-29 18:33:00')},'4 new 19:21 to 29.12 18:33','5 after 29.12 18:33')`;
 const C=`SELECT person_id, minIf(timestamp, event='calculator_used') AS cu, minIf(timestamp, event='lesson_completed') AS lc, countIf(event='lesson_completed')>0 AS fin,
   groupArrayIf(timestamp, event='lesson_started') AS lss, groupArrayIf(timestamp, event='lesson_completed') AS lcs, groupArrayIf(timestamp, event='lesson_started' AND ${P('lesson_id')} IN ('2.1','2.4')) AS l21, countIf(event='calc_lesson_shown')>0 AS saw, countIf(event='grant_ask_shown')>0 AS ask
   FROM events WHERE event IN ('calculator_used','lesson_started','lesson_completed','calc_lesson_shown','grant_ask_shown') AND ${S} AND ${T} GROUP BY person_id HAVING countIf(event='calculator_used')>0`;
 const ten=a=>`countIf(arrayExists(x->x>cu AND x<cu+INTERVAL 10 MINUTE,${a}))`;
 const day=a=>`countIf(arrayExists(x->x>cu AND x<cu+INTERVAL 1 DAY,${a}))`;
 await Promise.all([
  show('first result | had finished a lesson | people | saw the button | saw the grant question | started any lesson in 10 min | started 2.1 or 2.4 in 10 min | started any in 24h | finished any in 24h',
   `SELECT ${W('cu')} AS w, fin AND lc<cu AS b, count(), countIf(saw), countIf(ask), ${ten('lss')}, ${ten('l21')}, ${day('lss')}, ${day('lcs')} FROM (${C}) GROUP BY w,b ORDER BY b,w`),
  show('button: period of first view | no lesson finished | people | tapped | started 2.1 from it | finished 2.1 later',
   `SELECT ${W('s')} AS w, n, count(), countIf(tp), countIf(st), countIf(fi) FROM (SELECT person_id, minIf(timestamp,event='calc_lesson_shown') AS s, argMinIf(${P('lessons_done')},timestamp,event='calc_lesson_shown')='0' AS n, countIf(event='calc_lesson_tapped')>0 AS tp, countIf(event='lesson_started_from_tool' AND ${P('tool_id')}='discharge')>0 AS st, maxIf(timestamp,event='lesson_completed' AND ${P('lesson_id')}='2.1')>minIf(timestamp,event='calc_lesson_shown') AS fi FROM events WHERE event IN ('calc_lesson_shown','calc_lesson_tapped','lesson_started_from_tool','lesson_completed') AND ${S} AND ${T} GROUP BY person_id HAVING countIf(event='calc_lesson_shown')>0) GROUP BY w,n ORDER BY n,w`),
 ]);
})().catch(e=>{console.error(e.message);process.exit(1);});
