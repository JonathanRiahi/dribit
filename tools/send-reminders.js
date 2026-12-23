#!/usr/bin/env node
/* Dribit daily reminder sender. GitHub Actions runs it every day (.github/workflows/reminders.yml).
   1. Reads the push subscriptions from PostHog: the app records push_subscribed and push_unsubscribed events.
   2. Skips people who finished a lesson today (Israel time) and people who already got today's reminder.
   3. Sends one short Web Push message to everyone else; the app's service worker shows it.
   4. Records reminder_sent per person, and push_unsubscribed for subscriptions the push service reports as gone.
   GitHub starts scheduled runs late and creates only a few of them (17-19.10.2026: 4 of 30 slots, all late; on 19.10 the
   only one came at 23:17), so the main trigger is a daily workflow_dispatch at 18:04 Israel time with backup=true (a Claude
   scheduled task), and the cron every 10 minutes is the fallback. Either way the script sends only in the window: from
   SEND_HOUR until WINDOW_HOURS later (18:00 to 21:59 Israel time).
   At most one reminder a day per person: reminder_sent is recorded before the pushes go out (if PostHog does not take it,
   nothing is sent and the run fails), and the run does not end until PostHog shows it, so the next run, which the
   workflow's concurrency group holds until this one ends, skips those people. Queries skip PostHog's result cache.
   Once PostHog took those records, the run also records reminder_index events that list everyone it reminds, three
   copies under the sender's own ids (INDEX_IDS), and the next run skips anyone found in any of them. PostHog stores
   events by distinct id, and one person's record can show up many minutes late: on 18.11.2026 one of 10 records came
   more than 7 minutes after the others, and on 1.12.2026 two of 12 were still missing after 4 minutes, so the run warned
   that a run right after it could remind them again. Each copy of the list sits under its own id, so the run can end as
   soon as the personal records or one full copy of the list shows. Because of that, a run that cannot read the lists
   sends nothing and fails (the next run tries again).
   Needs: POSTHOG_API_KEY (a PostHog personal API key with query:read) and VAPID_PRIVATE_KEY (the pair of
   reminders.vapidPublicKey in config.js). Without them the run fails once a day (the first run in the window) with the
   reason, so the red mark in Actions shows reminders are not going out. Optional: POSTHOG_PROJECT_ID, DRY_RUN=1 (count only),
   FORCE=1 (ignore the hour), SEND_HOUR, WINDOW_HOURS, NOW=ISO time (tests), POLL_MS (tests), POSTHOG_API_HOST,
   POSTHOG_INGEST_HOST.
   ONLY_LATEST=1 is a test send (the only_latest box of a manual run): one message only to the person who used the app last,
   even if they already got today's reminder or finished a lesson today. If that person has no reminder turned on, nothing is
   sent to anyone and the run fails with the reason.
   EVERYONE=1 (the everyone box) sends one message right now to every subscription, even people already reminded or active
   today. MESSAGE (the message box) replaces the text of a test or everyone send: one line, at most 180 characters; a longer
   text, or a text without one of the two boxes, stops the run before anything is sent. Test and everyone sends do not count
   as the day's reminder, so the evening reminder still goes out.
   DIAGNOSE=1 (the diagnose box) sends nothing and records nothing. It prints, for each subscription and for everyone who
   used the app today, the last 3 days (Israel time): app opens, finished lessons, reminders and taps, plus today's runs.
   It answers "why didn't I get today's reminder". People show only as the first 8 characters of their PostHog person id
   (as in a PostHog export). Delete the run's log once read.
   Each day's reminder has its own notification tag (daily-<date>), so it pops up with a sound even when yesterday's
   reminder is still in the phone's notification list. With one tag for every day, the new one quietly replaced the old.
   The log never contains endpoints, distinct ids or keys. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const webpush = require('web-push');

const config = fs.readFileSync(path.join(__dirname, '..', 'config.js'), 'utf8');
const cfg = (key) => { const m = config.match(new RegExp(key + ":\\s*'([^']*)'")); return m ? m[1] : ''; };
const flag = (name) => /^(1|true|yes)$/i.test(process.env[name] || '');

const VAPID_PUBLIC = cfg('vapidPublicKey');
const PH_KEY = cfg('posthogKey');
const PH_INGEST = (process.env.POSTHOG_INGEST_HOST || cfg('host') || 'https://eu.i.posthog.com').replace(/\/$/, '');
const PH_API = (process.env.POSTHOG_API_HOST || PH_INGEST.replace('.i.posthog.com', '.posthog.com')).replace(/\/$/, '');
const APP_VERSION = cfg('version');
const SEND_HOUR = +(process.env.SEND_HOUR || (config.match(/reminders:[\s\S]*?hour:\s*(\d+)/) || [])[1] || 18);
const WINDOW_HOURS = +(process.env.WINDOW_HOURS || 4);
const SITE = 'https://jonathanriahi.github.io/dribit/';
const DRY = flag('DRY_RUN');
const FORCE = flag('FORCE');
const ONLY_LATEST = flag('ONLY_LATEST');
const EVERYONE = flag('EVERYONE') && !ONLY_LATEST;
const DIAGNOSE = flag('DIAGNOSE');
// the text of a test or everyone send: the message box of a manual run, one line, at most MESSAGE_MAX characters
const MESSAGE_MAX = 180;
const CUSTOM_MESSAGE = (process.env.MESSAGE || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
// the test goes to someone who just used the app; everyone includes people who already did today's lesson
const NOW_MESSAGE = CUSTOM_MESSAGE || (ONLY_LATEST ? 'השיעור של היום מחכה לך. כמה דקות וזה מאחוריך.' : 'יש לך כמה דקות? השיעור הבא בדריבית מחכה לך.');
const API_KEY = (process.env.POSTHOG_API_KEY || '').trim();
// this run's id on its daily reminder_sent and reminder_index events, to wait until PostHog shows them
const RUN = crypto.randomUUID();
const POLL_MS = +(process.env.POLL_MS || 10000);
const POLL_TRIES = 48; // about 8 minutes; timeout-minutes in the workflow leaves room for it and for slow PostHog requests
// people per reminder_index event, so no single event grows large
const INDEX_CHUNK = 200;
// one copy of the list per id: PostHog can be late with one id and on time with the others
const INDEX_IDS = ['dribit-reminders', 'dribit-reminders-2', 'dribit-reminders-3'];
// how long one PostHog request may take before it counts as failed (a hung request must not use up the job's time).
// The personal records get longer: if PostHog stores them but answers too late, those people get no reminder today
// (15.12: two evening runs in a row died on 60 s while PostHog was slow, so reads before sending get 120 s; the checks
// after sending keep 60 s, a late check only makes the wait longer)
const QUERY_TIMEOUT_MS = +(process.env.QUERY_TIMEOUT_MS || 120000);
const CHECK_TIMEOUT_MS = Math.min(60000, QUERY_TIMEOUT_MS);
// a read slower than this gets a line in the log, so a slow evening shows which read it was
const SLOW_READ_MS = 15000;
const RECORDS_TIMEOUT_MS = 120000;
const CAPTURE_TIMEOUT_MS = 20000;
// how long one push may stay silent before it counts as failed
const PUSH_TIMEOUT_MS = 30000;
// a push that got no answer (a timeout, a dropped connection) or a 429/5xx from the push service is tried again, up to
// PUSH_TRIES times in all: by then the person is already recorded as reminded, so no later run would send it. If the
// first try did arrive after all, the second lands on the same notification tag and replaces it on the phone.
const PUSH_TRIES = 3;
const PUSH_RETRY_MS = +(process.env.PUSH_RETRY_MS || 2000);
async function push(s, body, opts) {
  const tries = [];
  for (let i = 0; ; i++) {
    if (i) await new Promise((r) => setTimeout(r, PUSH_RETRY_MS * i));
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, Object.assign({ timeout: PUSH_TIMEOUT_MS }, opts));
      if (tries.length) console.log(`push went through on try ${i + 1} via ${host(s.endpoint)} (earlier tries: ${tries.join('; ')})`);
      return;
    } catch (e) {
      const code = e && e.statusCode;
      tries.push(`HTTP ${code || '?'}: ${String((e && e.message) || e).split('\n')[0].slice(0, 60)}`);
      if ((!code || code === 429 || code >= 500) && i < PUSH_TRIES - 1) continue;
      if (e && typeof e === 'object') e.tries = tries;
      throw e;
    }
  }
}
const VAPID_PRIVATE = (process.env.VAPID_PRIVATE_KEY || '').trim();

// 0.61 (Jonathan, 13.12: the reminders lead with the streak, with a fire emoji): the daily line's title. It shows only on
// days the phone planned nothing of its own (app.js webReminderPlan writes the person's streak lines for two weeks after
// each open), so it says nothing that may be false: no streak number, no "broken".
const TITLE = '🔥 הרצף שלך מחכה';
// 0.68 (Jonathan, 19.12: "הקופי רייטינג שם על הפנים", rewritten with GPT): lines for 18:00 that fit any day and anyone,
// one per date so two days in a row never repeat. A moment, or a whole fact with its number (no question that only one
// lesson answers: the tap lands on the person's next lesson), never "חזור לשיעור". The person's own
// lines (streak, next lesson's question, payday, his ₪ a day) come from app.js webReminderPlan, which wins on its days.
const MESSAGES = [
  'טעות עם כסף בחיים יכולה לעלות ביוקר. פה היא עולה 0 ₪. ננסה?',
  'יש תור בשק״ם? נראה אם אתה פוגע ב-3 שאלות ברצף עד הקופה.',
  'ירדת משמירה ואין לך ראש לשיעור שלם? שאלה אחת, ותחליט אם בא לך עוד.',
  '5,000 ₪ שישבו שנה בעו״ש קונים היום פחות ממה שקנו לפני שנה. ככה עובדת אינפלציה.',
  'בטלגרם מבטיחים 20% בשבוע? הבטחה לרווח גבוה וקבוע היא הנורה האדומה הראשונה של עוקץ.',
  'מינוס של 3,000 ₪ בריבית של 12% בשנה עולה כ-360 ₪. בלי שמרגישים.',
  'קנית ב-300 ₪ באשראי? הם יורדים מהחשבון רק ביום החיוב, ועד אז העו״ש נראה עשיר ממה שהוא.',
  'מי בחדר הכי מבין בכסף? תקריאו את השאלה הראשונה ותראו מי פוגע.',
  'חצי אחוז דמי ניהול נשמע כמו כלום. על חיסכון של שנים הוא יכול להגיע לאלפי ₪.',
  'היום הוצאת 0 ₪? נראה אם תסגור גם שיעור עם 0 טעויות.'
];

function israelNow() {
  const parts = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short'
  }).formatToParts(process.env.NOW ? new Date(process.env.NOW) : new Date()).forEach((p) => { parts[p.type] = p.value; });
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: +parts.hour % 24, minute: +parts.minute, weekday: days[parts.weekday] || 0 };
}
const host = (url) => { try { return new URL(url).hostname; } catch (e) { return '?'; } };
const two = (n) => (n < 10 ? '0' : '') + n;

let PROJECT = (process.env.POSTHOG_PROJECT_ID || '').trim();
// reads only; a network error, 429 (too many queries) or 5xx is tried again twice, a 4xx (a bad query or key) is not.
// what names the read in the log: a read that failed says which one and how each try ended, a slow one says how long
async function api(pathname, body, what, ms) {
  const began = Date.now();
  const secs = (from) => Math.round((Date.now() - from) / 1000);
  const tries = [];
  for (let i = 0; ; i++) {
    if (i) await new Promise((r) => setTimeout(r, 2000 * i));
    const at = Date.now();
    let r, text;
    try {
      r = await fetch(PH_API + pathname, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(ms || QUERY_TIMEOUT_MS)
      });
      text = await r.text();
    } catch (e) {
      tries.push(`${String((e && e.message) || e).slice(0, 80)} after ${secs(at)} s`);
      if (i < 2) continue;
      throw new Error(`PostHog did not answer the read of ${what || pathname} in 3 tries (${tries.join('; ')}).`);
    }
    if (r.ok) {
      if (tries.length || Date.now() - began >= SLOW_READ_MS) console.log(`PostHog took ${secs(began)} s to answer the read of ${what || pathname}${tries.length ? ` (earlier tries: ${tries.join('; ')})` : ''}.`);
      return JSON.parse(text);
    }
    tries.push(`HTTP ${r.status} after ${secs(at)} s`);
    if ((r.status === 429 || r.status >= 500) && i < 2) continue;
    throw new Error(`PostHog answered ${r.status} to the read of ${what || pathname}${tries.length > 1 ? ` (tries: ${tries.join('; ')})` : ''}: ${text.replace(/\s+/g, ' ').slice(0, 200)}`);
  }
}
async function projectId() {
  if (PROJECT) return PROJECT;
  const j = await api('/api/projects/', undefined, 'the project list');
  const list = j.results || [];
  if (!list.length) throw new Error('PostHog listed no project for this key. Add the POSTHOG_PROJECT_ID secret (PostHog > Settings > Project).');
  return String(list[0].id);
}
// force_blocking: always compute, never answer from PostHog's cache (a cached answer would hide the reminders that a run
// a minute earlier recorded, and everyone would get a second one)
async function hogql(query, what, ms) {
  const j = await api(`/api/projects/${PROJECT}/query/`, { query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' }, what || 'a query', ms);
  return j.results || [];
}

// events are sent the way the app sends them: the public project key, distinct_id inside properties
// must: true throws when PostHog does not take the events (after 3 tries), so a run that cannot record who it reminded
// sends nothing and shows red
async function capture(list, must) {
  if (!list.length) return true;
  if (!PH_KEY) { if (must) throw new Error('config.js has no posthogKey, so the run cannot record who it reminded. Nothing was sent.'); return false; }
  const batch = list.map((e) => ({
    uuid: crypto.randomUUID(), event: e.event, timestamp: new Date().toISOString(),
    properties: Object.assign({ distinct_id: e.distinct_id, app_version: APP_VERSION, platform: 'sender' }, e.properties)
  }));
  let why = '';
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 2000 * i));
    try {
      const r = await fetch(`${PH_INGEST}/batch/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ api_key: PH_KEY, batch }), signal: AbortSignal.timeout(must ? RECORDS_TIMEOUT_MS : CAPTURE_TIMEOUT_MS) });
      if (r.ok) return true;
      why = `HTTP ${r.status}`;
    } catch (e) { why = String((e && e.message) || e).slice(0, 100); }
  }
  if (must) throw new Error(`PostHog did not confirm the reminder records (${why}), so nothing was sent. The next run tries again; if PostHog stored the records anyway, it skips these people today.`);
  console.log(`PostHog did not accept the run's events (${why})`);
  return false;
}

async function main() {
  const t = israelNow();
  console.log(`Israel time ${t.date} ${two(t.hour)}:${two(t.minute)}${DIAGNOSE ? ' (diagnose: nothing is sent)' : DRY ? ' (dry run)' : ''}${DIAGNOSE ? '' : ONLY_LATEST ? ' (test: only the person who used the app last)' : EVERYONE ? ' (everyone with reminders on, now)' : ''}`);
  if (ONLY_LATEST && flag('EVERYONE')) console.log('Both only_latest and everyone were ticked: sending only to the person who used the app last.');
  if (CUSTOM_MESSAGE && !ONLY_LATEST && !EVERYONE && !DIAGNOSE) throw new Error('The message box is used only with only_latest or everyone. Nothing was sent: run again with one of them ticked.');
  const len = Array.from(CUSTOM_MESSAGE).length;
  if (len > MESSAGE_MAX) throw new Error(`The message is ${len} characters, and the limit is ${MESSAGE_MAX}. Nothing was sent: shorten it and run again.`);
  const inWindow = t.hour >= SEND_HOUR && t.hour < SEND_HOUR + WINDOW_HOURS;
  if (!FORCE && !ONLY_LATEST && !EVERYONE && !DIAGNOSE && !inWindow) {
    console.log(`Reminders go out between ${two(SEND_HOUR)}:00 and ${two(SEND_HOUR + WINDOW_HOURS - 1)}:59. Nothing to do now.`);
    return;
  }
  const missing = [!API_KEY && 'POSTHOG_API_KEY (a PostHog personal API key with query:read)', !DRY && !DIAGNOSE && !VAPID_PRIVATE && 'VAPID_PRIVATE_KEY'].filter(Boolean);
  if (missing.length) {
    const msg = `No reminders were sent: missing the repository secret${missing.length > 1 ? 's' : ''} ${missing.join(' and ')}. Settings > Secrets and variables > Actions.`;
    // fail once a day (the first hour of the window, or a manual run) so Actions shows a red mark; later runs only warn
    if (FORCE || ONLY_LATEST || EVERYONE || DIAGNOSE || t.hour === SEND_HOUR) throw new Error(msg);
    console.log(`::warning::${msg}`);
    return;
  }
  if (!VAPID_PUBLIC) throw new Error('config.js has no reminders.vapidPublicKey.');
  if (!DRY && !DIAGNOSE) webpush.setVapidDetails(SITE, VAPID_PUBLIC, VAPID_PRIVATE);
  PROJECT = await projectId();

  // 1. the subscriptions: the newest push_subscribed or push_unsubscribed event per endpoint wins
  const rows = await hogql(
    "SELECT properties.endpoint, event, properties.p256dh, properties.auth, distinct_id, toString(toTimeZone(timestamp, 'Asia/Jerusalem')), " +
    'properties.from, substring(toString(person_id), 1, 8) FROM events ' +
    "WHERE event IN ('push_subscribed', 'push_unsubscribed') AND timestamp > now() - INTERVAL 400 DAY " +
    'ORDER BY timestamp DESC LIMIT 10000', 'the reminder subscriptions');
  const subs = new Map();
  for (const [endpoint, event, p256dh, auth, uid, at, from, person] of rows) {
    if (!endpoint || subs.has(endpoint)) continue;
    subs.set(endpoint, event === 'push_subscribed' && p256dh && auth ? { endpoint, p256dh, auth, uid, at, from, person } : null);
  }
  const all = [...subs.values()].filter(Boolean);
  if (DIAGNOSE) return diagnose(all, t);
  if (ONLY_LATEST) return onlyLatest(all, t);
  if (EVERYONE) {
    console.log(`Everyone with reminders on: ${all.length} subscription${all.length === 1 ? '' : 's'}.`);
    return sendNow(all, 'everyone', t);
  }

  // 2. who already did something today (the Israel calendar date, also right on the days the clock changes), and who
  // already got a reminder today
  const today = `toDate(toTimeZone(timestamp, 'Asia/Jerusalem')) = toDate('${t.date}') AND timestamp > now() - INTERVAL 2 DAY`;
  const ids = async (where, what) => new Set((await hogql(`SELECT distinct_id FROM events WHERE ${where} AND ${today} LIMIT 10000`, what)).map((r) => r[0]));
  const active = await ids("event IN ('lesson_completed', 'practice_completed', 'repair_completed')", 'who learned today');
  // only the daily reminder counts (it has message, the weekday text); test and everyone sends do not. Earlier runs'
  // reminder_index events list the same people, and count too, in case a person's own record is late in PostHog (if the
  // lists cannot be read, the run stops here, before recording or sending)
  const reminded = await ids("event = 'reminder_sent' AND properties.message IS NOT NULL", "today's reminder records");
  (await indexed(today)).forEach((uid) => reminded.add(uid));
  const targets = all.filter((s) => !active.has(s.uid) && !reminded.has(s.uid));
  const counts = { subscriptions: all.length, skipped_active: all.filter((s) => active.has(s.uid)).length, skipped_reminded: 0, sent: 0, gone: 0, failed: 0 };
  counts.skipped_reminded = all.length - counts.skipped_active - targets.length;

  // 3. record, then send the daily message
  const which = Math.floor((Date.UTC(+t.date.slice(0, 4), +t.date.slice(5, 7) - 1, +t.date.slice(8, 10)) - Date.UTC(+t.date.slice(0, 4), 0, 1)) / 864e5) % MESSAGES.length;
  // a tag per day: a new day's reminder pops up even if yesterday's is still in the notification list (one tag for every
  // day made the new one quietly replace the old one, with no sound or banner)
  const payload = JSON.stringify({ title: TITLE, body: MESSAGES[which], url: './?source=push', tag: 'daily-' + t.date });
  const events = [];
  const sentRecord = (s) => ({ event: 'reminder_sent', distinct_id: s.uid, properties: { weekday: t.weekday, message: which, push_service: host(s.endpoint), run: RUN } });
  // the same people again, a few hundred per event, once under each of the sender's own ids (a comma would break the
  // list; app ids have none)
  const listed = targets.map((s) => String(s.uid || '')).filter((uid) => uid && !uid.includes(','));
  const chunks = [];
  for (let i = 0; i < listed.length; i += INDEX_CHUNK) chunks.push(listed.slice(i, i + INDEX_CHUNK).join(','));
  const indexRecords = [];
  INDEX_IDS.forEach((id) => chunks.forEach((uids) => {
    indexRecords.push({ event: 'reminder_index', distinct_id: id, properties: { run: RUN, uids, $process_person_profile: false } });
  }));
  const send = async (s, body, onSent) => {
    try {
      await push(s, body, { TTL: 6 * 3600, urgency: 'normal' });
      onSent();
    } catch (e) {
      const code = e && e.statusCode;
      if (code === 404 || code === 410) {
        counts.gone++;
        events.push({ event: 'push_unsubscribed', distinct_id: s.uid, properties: { endpoint: s.endpoint, reason: 'gone', status: code, $set: { reminders: false } } });
      } else {
        counts.failed++;
        console.log(`push failed: HTTP ${code || '?'} via ${host(s.endpoint)}: ${String((e && e.message) || e).split('\n')[0].slice(0, 100)}${e && e.tries && e.tries.length > 1 ? ` (after ${e.tries.length} tries)` : ''}`);
      }
    }
  };
  const inBatches = async (list, fn) => { for (let i = 0; i < list.length; i += 10) await Promise.all(list.slice(i, i + 10).map(fn)); };
  if (DRY) {
    console.log(`Would send "${MESSAGES[which]}" to ${targets.length} of ${all.length} subscriptions.`);
    await shown(); // checks that the wait queries work, without waiting
  } else if (targets.length) {
    await capture(targets.map(sentRecord), true);
    // the lists only after PostHog took the personal records: a list must never name people who got no push. If the lists
    // do not go in, the run still sends and waits for the personal records alone, as before the lists existed
    if (!(await capture(indexRecords))) console.log("::warning::PostHog did not take this run's reminder lists; the run waits for the personal records alone.");
    await inBatches(targets, (s) => send(s, payload, () => { counts.sent++; }));
  }
  events.push({ event: 'reminder_run', distinct_id: 'dribit-reminders', properties: Object.assign({ dry_run: DRY, weekday: t.weekday, run: RUN, $process_person_profile: false }, counts) });
  if (!DRY) await capture(events);
  // hold the concurrency group until PostHog shows this run's reminder_sent records, or one full copy of its
  // reminder_index list, so the next run skips these people. The wait ends after POLL_TRIES checks, or at a fixed time
  // when checks are slow or retried (at most one more check runs past it)
  if (!DRY && targets.length) {
    let why = '';
    const started = Date.now();
    const deadline = started + POLL_TRIES * POLL_MS + 120000;
    for (let i = 0; ; i++) {
      // a failed check counts as nothing shown yet, so the run keeps the concurrency group and tries again
      let n = { records: 0, index: 0 };
      try { n = await shown(); why = ''; } catch (e) { why = String((e && e.message) || e).slice(0, 300); }
      if (n.records >= targets.length) { console.log(`PostHog shows the ${n.records} reminder record${n.records === 1 ? '' : 's'} of this run.`); break; }
      if (chunks.length && n.index >= chunks.length) {
        console.log(`PostHog shows this run's reminder list${n.records < targets.length ? ` (and ${n.records} of ${targets.length} personal records so far)` : ''}.`);
        break;
      }
      if (i >= POLL_TRIES || Date.now() >= deadline) { console.log(`::warning::PostHog shows only ${n.records} of ${targets.length} reminder records and no full copy of the reminder list after about ${Math.round((Date.now() - started) / 1000)} s; a run right after this one could remind them again.${why ? ` Last check failed: ${why}` : ''}`); break; }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }
  console.log(JSON.stringify(counts)); // last line, so the counts are easy to find in the log
}
// the diagnose box: what happened to each subscription, and to everyone who used the app today, in the last 3 days
async function diagnose(all, t) {
  const tz = "toString(toTimeZone(timestamp, 'Asia/Jerusalem'))";
  const rows = await hogql(
    `SELECT substring(toString(person_id), 1, 8), distinct_id, event, ${tz}, properties.platform, properties.standalone, ` +
    'properties.app_version, properties.message, properties.test, properties.everyone FROM events ' +
    "WHERE timestamp > now() - INTERVAL 4 DAY AND event IN ('app_opened', 'lesson_completed', 'practice_completed', " +
    "'repair_completed', 'reminder_sent', 'push_clicked', 'push_subscribed', 'push_unsubscribed') " +
    "AND distinct_id != 'dribit-reminders' ORDER BY timestamp LIMIT 10000");
  const runs = await hogql(
    `SELECT ${tz}, properties.sent, properties.skipped_active, properties.skipped_reminded, properties.failed, properties.gone, ` +
    "properties.dry_run, properties.only_latest, properties.everyone FROM events WHERE event = 'reminder_run' " +
    'AND timestamp > now() - INTERVAL 4 DAY ORDER BY timestamp LIMIT 500');
  const day = (n) => { const d = new Date(t.date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  const days = [day(2), day(1), day(0)];
  const dm = (date) => date.slice(8, 10) + '.' + date.slice(5, 7);
  const hm = (at) => String(at || '').slice(11, 16);
  const service = (url) => {
    const h = host(url);
    return /apple\.com$/.test(h) ? 'iPhone/iPad (Apple push)' : /googleapis\.com$/.test(h) ? 'Android/Chrome (Google push)' :
      /mozilla/.test(h) ? 'Firefox (Mozilla push)' : /windows\.com$/.test(h) ? 'Windows push' : 'push service ' + h;
  };
  const done = { lesson_completed: 'lesson', practice_completed: 'practice', repair_completed: 'streak repair' };
  const evs = rows.map(([person, uid, event, at, platform, standalone, version, message, test, everyone]) =>
    ({ person, uid, event, at: String(at || ''), date: String(at || '').slice(0, 10), platform, standalone, version, message, test, everyone }));
  const dayLine = (list, date) => {
    const of = list.filter((e) => e.date === date);
    const parts = [];
    const opens = of.filter((e) => e.event === 'app_opened');
    if (opens.length) {
      const last = opens[opens.length - 1];
      const where = last.standalone === true || last.standalone === 'true' ? 'home-screen app' : last.standalone === false || last.standalone === 'false' ? 'browser' : '?';
      parts.push(`opened ${opens.length}x (last ${hm(last.at)}, ${last.platform || '?'}, ${where}, ${last.version || '?'})`);
    }
    of.filter((e) => done[e.event]).forEach((e) => parts.push(`finished a ${done[e.event]} ${hm(e.at)}`));
    of.filter((e) => e.event === 'reminder_sent').forEach((e) => parts.push(`${e.message != null && e.message !== '' ? 'daily reminder' : e.test ? 'test reminder' : e.everyone ? 'everyone send' : 'reminder'} sent ${hm(e.at)}`));
    of.filter((e) => e.event === 'push_clicked').forEach((e) => parts.push(`tapped a reminder ${hm(e.at)}`));
    of.filter((e) => e.event === 'push_subscribed').forEach((e) => parts.push(`turned reminders on ${hm(e.at)}`));
    of.filter((e) => e.event === 'push_unsubscribed').forEach((e) => parts.push(`reminders off ${hm(e.at)}`));
    return `    ${dm(date)}: ${parts.length ? parts.join('; ') : 'nothing'}`;
  };
  console.log(`Subscriptions with reminders on: ${all.length}`);
  const subUids = new Set(all.map((s) => s.uid));
  all.slice().sort((a, b) => String(a.at || '').localeCompare(String(b.at || ''))).forEach((s, i) => {
    const mine = evs.filter((e) => e.uid === s.uid);
    const person = s.person || (mine.find((e) => e.person) || {}).person || '?';
    console.log(`#${i + 1} person ${person}, ${service(s.endpoint)}, on since ${s.at ? dm(String(s.at).slice(0, 10)) + ' ' + hm(s.at) : '?'}${s.from ? ' (from ' + s.from + ')' : ''}`);
    days.forEach((d) => console.log(dayLine(mine, d)));
    const today = mine.filter((e) => e.date === t.date);
    const sent = today.find((e) => e.event === 'reminder_sent' && e.message != null && e.message !== '');
    const learned = today.filter((e) => done[e.event]);
    console.log('    today: ' + (sent ? `got the daily reminder at ${hm(sent.at)}` :
      learned.length ? `no daily reminder: finished a ${done[learned[0].event]} today at ${hm(learned[0].at)}, and people who already learned today get none` :
        'no daily reminder sent yet'));
  });
  const others = new Map();
  evs.filter((e) => e.date === t.date && e.event === 'app_opened' && !subUids.has(e.uid)).forEach((e) => {
    const k = e.person || e.uid;
    if (!others.has(k)) others.set(k, []);
    others.get(k).push(e);
  });
  console.log(`Used the app today without reminders on: ${others.size}`);
  [...others.entries()].forEach(([person, list]) => {
    const all3 = evs.filter((e) => (e.person || e.uid) === person);
    console.log(`  person ${String(person).slice(0, 8)}`);
    days.forEach((d) => console.log(dayLine(all3, d)));
  });
  console.log('Reminder runs (only runs that reached the sending step):');
  days.forEach((d) => {
    const of = runs.filter((r) => String(r[0] || '').slice(0, 10) === d);
    console.log(`  ${dm(d)}: ` + (of.length ? of.map(([at, sent, act, rem, failed, gone, dry, only, every]) =>
      `${hm(at)} ${dry === true || dry === 'true' ? 'dry run' : only === true || only === 'true' ? 'test' : every === true || every === 'true' ? 'everyone' : 'daily'}: sent ${sent || 0}` +
      (act != null ? `, skipped (learned today) ${act || 0}` : '') + (rem != null ? `, skipped (already reminded) ${rem || 0}` : '') +
      `, failed ${failed || 0}, gone ${gone || 0}`).join('; ') : 'none'));
  });
  console.log(JSON.stringify({ diagnose: true, subscriptions: all.length, used_today_without_reminders: others.size }));
}

// how many of this run's daily reminder_sent events PostHog shows, and how many reminder_index events the most complete
// copy of its list has (one query per try). Counted by event uuid: capture() sends the same events again after an error,
// and a copy PostHog had already stored stays in the table for a while, so counting rows could end the wait early
async function shown() {
  const perCopy = INDEX_IDS.map((id) => `uniqIf(uuid, event = 'reminder_index' AND distinct_id = '${id}')`).join(', ');
  const r = await hogql(`SELECT uniqIf(uuid, event = 'reminder_sent'), ${perCopy} FROM events ` +
    `WHERE event IN ('reminder_sent', 'reminder_index') AND properties.run = '${RUN}' AND timestamp > now() - INTERVAL 1 HOUR`, "this run's records", CHECK_TIMEOUT_MS);
  const row = r[0] || [];
  return { records: +(row[0] || 0), index: Math.max(0, ...INDEX_IDS.map((id, i) => +(row[i + 1] || 0))) };
}

// everyone that today's earlier daily runs listed in reminder_index, in any copy. An earlier run may have ended on these lists while
// someone's own reminder_sent was still late, so a run that cannot read them must not send: it stops before recording or
// sending anything (red in Actions), and the next run tries again.
async function indexed(today) {
  let rows;
  try {
    rows = await hogql(`SELECT properties.uids FROM events WHERE event = 'reminder_index' AND distinct_id IN (${INDEX_IDS.map((id) => `'${id}'`).join(', ')}) AND ${today} LIMIT 10000`, "today's reminder lists");
  } catch (e) {
    throw new Error(`Could not read today's reminder lists from PostHog (${String((e && e.message) || e).slice(0, 400)}), so nothing was sent. The next run tries again.`);
  }
  const set = new Set();
  rows.forEach((r) => String((r && r[0]) || '').split(',').forEach((uid) => { uid = uid.trim(); if (uid) set.add(uid); }));
  return set;
}

// the test send: one message to whoever used the app last (their newest event in the last 7 days, not counting this script's own)
async function onlyLatest(all, t) {
  const rows = await hogql(
    "SELECT distinct_id, argMax(event, timestamp), dateDiff('minute', max(timestamp), now()) FROM events " +
    "WHERE timestamp > now() - INTERVAL 7 DAY AND event NOT IN ('reminder_sent', 'reminder_run') " +
    "AND coalesce(properties.platform, '') != 'sender' AND distinct_id != 'dribit-reminders' " +
    'GROUP BY distinct_id ORDER BY max(timestamp) DESC LIMIT 1000');
  if (!rows.length) throw new Error('Nobody used the app in the last 7 days, so there is no one to send the test to.');
  const subscribed = new Set(all.map((s) => s.uid));
  const ago = (m) => (m < 1 ? 'less than a minute' : m === 1 ? '1 minute' : `${m} minutes`) + ' ago';
  const [uid, lastEvent, minutes] = rows[0];
  const mine = all.filter((s) => s.uid === uid);
  console.log(`The person who used the app last: "${lastEvent}" ${ago(+minutes)}, ${mine.length} reminder subscription${mine.length === 1 ? '' : 's'}.`);
  if (!mine.length) {
    const next = rows.find((r) => subscribed.has(r[0]));
    throw new Error('Nothing was sent: the person who used the app last has no reminder turned on (Profile > reminder switch, on that phone).' +
      (next ? ` The most recent person with reminders on was last active ${ago(+next[2])}.` : ' Nobody has reminders on.'));
  }
  return sendNow(mine, 'test', t);
}

// a send outside the daily rules (test or everyone): NOW_MESSAGE to each subscription in the list. Each run has its own
// notification tag, so it shows (and sounds) as a new notification instead of quietly replacing an earlier one; the link
// carries kind, so a tap on it is not counted as a tap on the daily reminder. An everyone send waits up to 12 hours for a
// phone that is off (soldiers hand phones in); a test, 1 hour.
async function sendNow(list, kind, t) {
  const counts = { [kind === 'test' ? 'only_latest' : 'everyone']: true, subscriptions: list.length, sent: 0, gone: 0, failed: 0 };
  const events = [];
  if (DRY) {
    console.log(`Would send "${NOW_MESSAGE}" to ${list.length} subscription${list.length === 1 ? '' : 's'}.`);
  } else {
    const payload = JSON.stringify({ title: 'דריבית', body: NOW_MESSAGE, url: './?source=push&kind=' + kind, tag: kind + '-' + Date.now() });
    const ttl = kind === 'test' ? 3600 : 12 * 3600;
    const one = async (s) => {
      try {
        await push(s, payload, { TTL: ttl, urgency: 'high' });
        counts.sent++;
        events.push({ event: 'reminder_sent', distinct_id: s.uid, properties: { [kind === 'test' ? 'test' : 'everyone']: true, custom_text: !!CUSTOM_MESSAGE, weekday: t.weekday, push_service: host(s.endpoint) } });
      } catch (e) {
        const code = e && e.statusCode;
        if (code === 404 || code === 410) {
          counts.gone++;
          events.push({ event: 'push_unsubscribed', distinct_id: s.uid, properties: { endpoint: s.endpoint, reason: 'gone', status: code, $set: { reminders: false } } });
        } else {
          counts.failed++;
          console.log(`push failed: HTTP ${code || '?'} via ${host(s.endpoint)}: ${String((e && e.message) || e).split('\n')[0].slice(0, 100)}${e && e.tries && e.tries.length > 1 ? ` (after ${e.tries.length} tries)` : ''}`);
        }
      }
    };
    for (let i = 0; i < list.length; i += 10) await Promise.all(list.slice(i, i + 10).map(one));
    events.push({ event: 'reminder_run', distinct_id: 'dribit-reminders', properties: Object.assign({ dry_run: false, weekday: t.weekday, $process_person_profile: false }, counts) });
    await capture(events);
  }
  console.log(JSON.stringify(counts));
  if (!DRY && list.length && !counts.sent) throw new Error('The message did not go out (see above).');
}

main().catch((e) => { console.error(String((e && e.message) || e) + (e && e.cause ? ' (' + String(e.cause.message || e.cause) + ')' : '')); process.exit(1); });
