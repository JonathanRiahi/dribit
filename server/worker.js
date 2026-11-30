// Dribit social server (0.31): groups with a weekly leaderboard, and refer-a-friend. A Cloudflare Worker with a D1
// database, on Cloudflare's free plan (100,000 requests a day; past that, requests fail until the next day and nothing
// is billed). The app works without it: lessons, points and progress never depend on this server.
//
// No login for friends and groups. On first use the app registers and gets an id and a secret; it sends "Authorization: Bearer <id>.<secret>".
// The database keeps only the SHA-256 of the secret. Stored per person: a chosen nickname, points, this week's points,
// streak, lessons done, who invited them (an id) and how many friends they brought. No name, phone, email or IP.
//
// Endpoints (JSON):
//   GET  /                      health
//   GET  /v1/stats              totals (team devices left out)
//   POST /v1/register           { ref?, team?, nick?, xp, week, weekXp, streak, lessons } -> { token, me }
//   POST /v1/sync               { xp, week, weekXp, streak, lessons, team? } -> { me }
//   POST /v1/nick               { nick } -> { me }
//   POST /v1/groups             { name } -> { group }            create (and join)
//   GET  /v1/groups/CODE        -> { group }                     the board for a member, the name and size for anyone
//   POST /v1/groups/CODE/join   -> { group }
//   POST /v1/groups/CODE/leave  -> { ok }
//   POST /v1/groups/CODE/kick   { user } -> { group }            the creator removes someone
//
// 0.46 accounts (Jonathan, 30.11: "שכל אחד יירשם עם כניסה בגוגל"): optional sign-in with Google or Apple, so progress
// survives a new phone and the people who use the app can be counted. Stored per account: the provider's id for the
// person, their email, first and last name, whether they agreed to get emails (and when), and the last saved progress
// (the app's own transfer code). The provider's token is checked here (signature, issuer, audience, expiry, nonce) and
// never stored. A session is "Authorization: Account <id>.<secret>"; the database keeps only the SHA-256 of the secret.
//   POST /v1/account/return     Google's and Apple's sign-in pages post their answer here (response_mode=form_post); the
//                               person's browser is sent back to the app with it after # (#signin=...). Nothing is kept.
//   POST /v1/account/signin     { provider, idToken, code?, nonce, first?, last?, consent?, platform?, team? }
//                               -> { session, account, progress: { code, xp, lessons, at } | null, created }
//   GET  /v1/account            -> { account, saved: { xp, lessons, at } | null }
//   POST /v1/account/progress   { code, xp, lessons } -> { at }
//   POST /v1/account/update     { first?, last?, consent? } -> { account }
//   POST /v1/account/signout    -> { ok }                             this phone only
//   POST /v1/account/delete     { social? } -> { ok }                 the account, its sessions, its saved progress and
//                                                                     the friends-and-groups identity (Apple 5.1.1(v))
// Errors: { error: 'code' } with a 4xx status. The app shows its own Hebrew text per code.

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I: codes are read aloud and typed
const LIMITS = {
  groupSize: 50,        // members in one group
  groupsPerUser: 5,     // groups one person is in
  createPerDay: 3,      // groups one person creates in a day
  registerPerDay: 40,   // new registrations from one network in a day (a base or a school shares one address)
  maxXp: 10000000, maxWeekXp: 50000, maxStreak: 3650, maxLessons: 1000
};
const DAY = 86400000;

// 0.46: who may sign in. The client ids are public (they sit in the app's config.js too); wrangler.toml [vars] holds them.
const ISSUERS = { google: ['https://accounts.google.com', 'accounts.google.com'], apple: ['https://appleid.apple.com'] };
const JWKS_URL = { google: 'https://www.googleapis.com/oauth2/v3/certs', apple: 'https://appleid.apple.com/auth/keys' };
const ACCOUNT = { sessionsKept: 10, newPerDay: 40, maxCode: 60000, maxBody: 64000 };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400'
};

class Fail extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

function json(body, status) {
  return new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, CORS) });
}

function randomCode(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHA[b[i] % ALPHA.length]; // 256 % 32 = 0: no bias
  return s;
}
function randomHex(bytes) {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('');
}
// constant-time compare of two hex strings of the same length
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function int(x, max) {
  const n = Math.floor(Number(x));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
}
function cleanCode(x) {
  const s = String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length >= 4 && s.length <= 8 ? s : '';
}

// ----- weeks: Sunday to Saturday, Israel time -----
function ilParts(ms) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
  const p = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
function weekKey(ms) {
  const p = ilParts(ms);
  const sunday = new Date(Date.UTC(p.y, p.m - 1, p.d) - p.wd * DAY);
  return sunday.toISOString().slice(0, 10);
}
function isWeek(x) { return typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x); }

// ----- names -----
// a nickname or group name: letters (any language), digits, spaces and a few marks. No links, no phone numbers,
// and a short list of words a group of 19-year-olds will try first.
const BAD = ['זונה', 'שרמוט', 'כוסאמ', 'כוס אמ', 'כוסעמק', 'זין של', 'מזדיי', 'לזיין', 'חרא', 'מניאק', 'קוקסינ', 'נאצי', 'היטלר',
  'fuck', 'shit', 'bitch', 'cunt', 'dick', 'nigg', 'porn', 'sex', 'nazi', 'hitler'];
function cleanName(x, min, max) {
  if (typeof x !== 'string') return null;
  const s = x.normalize('NFC').replace(/[‎‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
  if (s.length < min || s.length > max) return null;
  if (!/^[\p{L}\p{N} _.'"\-׳״]+$/u.test(s)) return null;
  if (/\d{5,}/.test(s.replace(/[\s\-.]/g, ''))) return null; // a phone number
  if (/(www|http|\.com|\.co\b|\.il\b)/i.test(s)) return null;
  const flat = s.toLowerCase().replace(/[\s_.'"\-׳״]/g, '');
  if (BAD.some((w) => flat.includes(w.replace(/\s/g, '')))) return null;
  return s;
}

// ----- limits -----
async function hit(env, key, max, ms) {
  const now = Date.now();
  const row = await env.DB.prepare('SELECT n, until FROM limits WHERE k = ?').bind(key).first();
  if (row && row.until > now) {
    if (row.n >= max) return false;
    await env.DB.prepare('UPDATE limits SET n = n + 1 WHERE k = ?').bind(key).run();
    return true;
  }
  await env.DB.prepare('INSERT INTO limits (k, n, until) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = 1, until = excluded.until').bind(key, now + ms).run();
  return true;
}
async function netKey(req, env, what) {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  // a daily salt, so the stored key cannot be matched to an address later. 0.39: plus the secret IP_SALT when it is set
  // (Cloudflare > the Worker > Settings > Variables and Secrets): without it, anyone who reads this public code could
  // try every address against a stored key.
  return what + ':' + (await sha256(ip + '|' + new Date().toISOString().slice(0, 10) + '|' + (env.IP_SALT || 'dribit'))).slice(0, 20);
}

// ----- people -----
async function auth(req, env, need) {
  const h = req.headers.get('Authorization') || '';
  const m = /^Bearer ([A-Z0-9]{10})\.([a-f0-9]{48})$/.exec(h);
  if (!m) { if (need) throw new Fail(401, 'auth'); return null; }
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(m[1]).first();
  if (!u || !same(u.secret, await sha256(m[2]))) { if (need) throw new Fail(401, 'auth'); return null; }
  return u;
}

// the person's numbers from the app. The week's points are the app's own count for this week (it has them per day);
// a sync from another week (a phone with the wrong date, a sync just after midnight on Saturday) adds nothing to it.
function scores(body, now) {
  const week = weekKey(now);
  return {
    xp: int(body.xp, LIMITS.maxXp),
    streak: int(body.streak, LIMITS.maxStreak),
    lessons: int(body.lessons, LIMITS.maxLessons),
    week: week,
    weekXp: isWeek(body.week) && body.week === week ? Math.min(int(body.weekXp, LIMITS.maxWeekXp), int(body.xp, LIMITS.maxXp)) : 0
  };
}

async function saveScores(env, u, sc, now, team) {
  const stmts = [];
  // a new week: last week's points are kept for "last week's winner"
  if (u.week && u.week !== sc.week && u.week_xp > 0) {
    stmts.push(env.DB.prepare('INSERT OR REPLACE INTO weeks (user, week, xp) VALUES (?, ?, ?)').bind(u.id, u.week, u.week_xp));
  }
  stmts.push(env.DB.prepare('UPDATE users SET xp = ?, streak = ?, lessons = ?, week = ?, week_xp = ?, seen = ?' + (team == null ? '' : ', team = ' + (team ? 1 : 0)) + ' WHERE id = ?')
    .bind(sc.xp, sc.streak, sc.lessons, sc.week, sc.weekXp, now, u.id));
  // a friend counts for the person who invited them once they finished a lesson, once
  if (u.invited_by && !u.counted && sc.lessons >= 1) {
    stmts.push(env.DB.prepare('UPDATE users SET counted = 1 WHERE id = ? AND counted = 0').bind(u.id));
    stmts.push(env.DB.prepare('UPDATE users SET friends = friends + 1 WHERE id = ?').bind(u.invited_by));
  }
  await env.DB.batch(stmts);
}

async function me(env, id) {
  const u = await env.DB.prepare('SELECT id, nick, ref, friends, invited_by, counted, xp, week, week_xp FROM users WHERE id = ?').bind(id).first();
  if (!u) throw new Fail(401, 'auth');
  const week = weekKey(Date.now());
  const groups = (await env.DB.prepare(
    'SELECT g.code, g.name, g.owner, (SELECT COUNT(*) FROM members x WHERE x.code = g.code) AS size, ' +
    '(SELECT COUNT(*) FROM members y JOIN users v ON v.id = y.user WHERE y.code = g.code AND v.week = ? AND v.week_xp > ?) AS ahead ' +
    'FROM members m JOIN groups g ON g.code = m.code WHERE m.user = ? ORDER BY m.joined'
  ).bind(week, u.week === week ? u.week_xp : 0, id).all()).results;
  const friends = (await env.DB.prepare('SELECT nick FROM users WHERE invited_by = ? AND counted = 1 ORDER BY seen DESC LIMIT 20').bind(id).all()).results;
  let inviter = null;
  if (u.invited_by) {
    const iv = await env.DB.prepare('SELECT nick FROM users WHERE id = ?').bind(u.invited_by).first();
    inviter = { nick: (iv && iv.nick) || null };
  }
  return {
    id: u.id, nick: u.nick, ref: u.ref, friends: u.friends, friendNicks: friends.map((f) => f.nick || null),
    invitedBy: inviter, counted: !!u.counted, week: week, weekXp: u.week === week ? u.week_xp : 0,
    groups: groups.map((g) => ({ code: g.code, name: g.name, size: g.size, rank: g.ahead + 1, owner: g.owner === id }))
  };
}

async function board(env, code, viewer) {
  const g = await env.DB.prepare('SELECT code, name, owner, created FROM groups WHERE code = ?').bind(code).first();
  if (!g) throw new Fail(404, 'no_group');
  const now = Date.now(), week = weekKey(now), prev = weekKey(now - 7 * DAY);
  const rows = (await env.DB.prepare(
    'SELECT u.id, u.nick, u.xp, u.streak, u.lessons, u.week, u.week_xp, w.xp AS prev_xp, m.joined FROM members m ' +
    'JOIN users u ON u.id = m.user LEFT JOIN weeks w ON w.user = u.id AND w.week = ? WHERE m.code = ?'
  ).bind(prev, code).all()).results;
  const member = !!viewer && rows.some((r) => r.id === viewer.id);
  const out = { code: g.code, name: g.name, size: rows.length, member: member, week: week };
  if (!member) return out;
  const people = rows.map((r) => ({
    id: r.id, nick: r.nick || 'בלי כינוי', me: r.id === viewer.id, owner: r.id === g.owner,
    week: r.week === week ? r.week_xp : 0, prev: r.week === prev ? r.week_xp : (r.prev_xp || 0),
    xp: r.xp, streak: r.streak, lessons: r.lessons, joined: r.joined
  }));
  people.sort((a, b) => b.week - a.week || b.xp - a.xp || a.joined - b.joined);
  // last week's winner: the most points that week, only if someone earned any
  const won = people.filter((p) => p.prev > 0).sort((a, b) => b.prev - a.prev || a.joined - b.joined)[0] || null;
  out.owner = g.owner === viewer.id;
  out.people = people.map((p, i) => ({ id: p.id, nick: p.nick, me: p.me, owner: p.owner, rank: i + 1, week: p.week, xp: p.xp, streak: p.streak, lessons: p.lessons }));
  out.lastWinner = won ? { nick: won.nick, xp: won.prev, me: won.me } : null;
  return out;
}

// the last one out closes the group; a creator who leaves hands it to the longest member
async function leaveGroup(env, code, uid, owner) {
  await env.DB.prepare('DELETE FROM members WHERE code = ? AND user = ?').bind(code, uid).run();
  const left = await env.DB.prepare('SELECT user FROM members WHERE code = ? ORDER BY joined LIMIT 1').bind(code).first();
  if (!left) await env.DB.prepare('DELETE FROM groups WHERE code = ?').bind(code).run();
  else if (owner === uid) await env.DB.prepare('UPDATE groups SET owner = ? WHERE code = ?').bind(left.user, code).run();
}

async function readBody(req, max) {
  if (req.method !== 'POST') return {};
  max = max || 4000; // 0.46: the account's saved progress is bigger (up to ACCOUNT.maxBody)
  if (Number(req.headers.get('Content-Length') || 0) > max) throw new Fail(413, 'too_big'); // before reading it
  const t = await req.text();
  if (t.length > max) throw new Fail(413, 'too_big');
  if (!t) return {};
  try { const b = JSON.parse(t); return b && typeof b === 'object' && !Array.isArray(b) ? b : {}; } catch (e) { throw new Fail(400, 'bad_json'); }
}

async function newRef(env) {
  for (let i = 0; i < 6; i++) {
    const r = randomCode(6);
    if (!(await env.DB.prepare('SELECT 1 FROM users WHERE ref = ?').bind(r).first())) return r;
  }
  throw new Fail(500, 'busy');
}

async function route(req, env) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const now = Date.now();

  if (path === '/' && req.method === 'GET') return json({ ok: true, name: 'dribit-social', week: weekKey(now) });

  if (path === '/v1/stats' && req.method === 'GET') {
    const r = await env.DB.prepare(
      'SELECT (SELECT COUNT(*) FROM users WHERE team = 0) AS people, (SELECT COUNT(*) FROM users WHERE team = 0 AND nick IS NOT NULL) AS with_nick, ' +
      '(SELECT COUNT(*) FROM users WHERE team = 0 AND invited_by IS NOT NULL) AS came_from_link, ' +
      '(SELECT COUNT(*) FROM users WHERE team = 0 AND counted = 1) AS friends_counted, (SELECT COUNT(*) FROM groups) AS groups, ' +
      '(SELECT COUNT(*) FROM members) AS memberships, (SELECT COUNT(*) FROM users WHERE team = 0 AND seen > ?) AS active_7d, ' +
      // 0.46: signed-up people (counts only, never a name or an email here: this address is public)
      '(SELECT COUNT(*) FROM accounts WHERE team = 0) AS accounts, (SELECT COUNT(*) FROM accounts WHERE team = 0 AND consent = 1) AS accounts_mail_ok, ' +
      '(SELECT COUNT(*) FROM accounts WHERE team = 0 AND seen > ?) AS accounts_active_7d'
    ).bind(now - 7 * DAY, now - 7 * DAY).first();
    return json(r);
  }

  if (path === '/v1/account/return') return signinReturn(req, env);

  const body = await readBody(req, path.indexOf('/v1/account') === 0 ? ACCOUNT.maxBody : 4000);

  if (path.indexOf('/v1/account') === 0) return accountRoute(req, env, path, body, now);

  if (path === '/v1/register' && req.method === 'POST') {
    if (!(await hit(env, await netKey(req, env, 'reg'), LIMITS.registerPerDay, DAY))) throw new Fail(429, 'slow_down');
    const id = randomCode(10), secret = randomHex(24), ref = await newRef(env);
    const sc = scores(body, now);
    let inviter = null;
    const rc = cleanCode(body.ref);
    if (rc) inviter = await env.DB.prepare('SELECT id FROM users WHERE ref = ?').bind(rc).first();
    const nick = body.nick == null ? null : cleanName(body.nick, 2, 16);
    await env.DB.prepare('INSERT INTO users (id, secret, nick, ref, invited_by, xp, streak, lessons, week, week_xp, team, created, seen) VALUES (?, ?, ?, ?, ?, 0, 0, 0, NULL, 0, ?, ?, ?)')
      .bind(id, await sha256(secret), nick, ref, inviter ? inviter.id : null, body.team ? 1 : 0, now, now).run();
    const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    await saveScores(env, u, sc, now, null);
    return json({ token: id + '.' + secret, me: await me(env, id) });
  }

  if (path === '/v1/sync' && req.method === 'POST') {
    const u = await auth(req, env, true);
    await saveScores(env, u, scores(body, now), now, body.team == null ? null : !!body.team);
    return json({ me: await me(env, u.id) });
  }

  if (path === '/v1/nick' && req.method === 'POST') {
    const u = await auth(req, env, true);
    const nick = cleanName(body.nick, 2, 16);
    if (!nick) throw new Fail(400, 'bad_nick');
    await env.DB.prepare('UPDATE users SET nick = ?, seen = ? WHERE id = ?').bind(nick, now, u.id).run();
    return json({ me: await me(env, u.id) });
  }

  if (path === '/v1/groups' && req.method === 'POST') {
    const u = await auth(req, env, true);
    if (!u.nick) throw new Fail(400, 'need_nick');
    const name = cleanName(body.name, 2, 24);
    if (!name) throw new Fail(400, 'bad_name');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM members WHERE user = ?').bind(u.id).first();
    if (n.n >= LIMITS.groupsPerUser) throw new Fail(409, 'too_many_groups');
    if (!(await hit(env, 'create:' + u.id, LIMITS.createPerDay, DAY))) throw new Fail(429, 'slow_down');
    let code = '';
    for (let i = 0; i < 6 && !code; i++) {
      const c = randomCode(6);
      if (!(await env.DB.prepare('SELECT 1 FROM groups WHERE code = ?').bind(c).first())) code = c;
    }
    if (!code) throw new Fail(500, 'busy');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO groups (code, name, owner, created) VALUES (?, ?, ?, ?)').bind(code, name, u.id, now),
      env.DB.prepare('INSERT INTO members (code, user, joined) VALUES (?, ?, ?)').bind(code, u.id, now)
    ]);
    return json({ group: await board(env, code, u) });
  }

  const gm = /^\/v1\/groups\/([A-Za-z0-9]{4,8})(\/(join|leave|kick))?$/.exec(path);
  if (gm) {
    const code = cleanCode(gm[1]), action = gm[3] || '';
    if (!action && req.method === 'GET') {
      const u = await auth(req, env, false);
      return json({ group: await board(env, code, u) });
    }
    if (req.method !== 'POST') throw new Fail(405, 'method');
    const u = await auth(req, env, true);
    const g = await env.DB.prepare('SELECT code, owner FROM groups WHERE code = ?').bind(code).first();
    if (!g) throw new Fail(404, 'no_group');
    if (action === 'join') {
      if (!u.nick) throw new Fail(400, 'need_nick');
      const already = await env.DB.prepare('SELECT 1 FROM members WHERE code = ? AND user = ?').bind(code, u.id).first();
      if (!already) {
        const size = await env.DB.prepare('SELECT COUNT(*) AS n FROM members WHERE code = ?').bind(code).first();
        if (size.n >= LIMITS.groupSize) throw new Fail(409, 'group_full');
        const mine = await env.DB.prepare('SELECT COUNT(*) AS n FROM members WHERE user = ?').bind(u.id).first();
        if (mine.n >= LIMITS.groupsPerUser) throw new Fail(409, 'too_many_groups');
        await env.DB.prepare('INSERT OR IGNORE INTO members (code, user, joined) VALUES (?, ?, ?)').bind(code, u.id, now).run();
      }
      return json({ group: await board(env, code, u), joined: !already });
    }
    if (action === 'leave') {
      await leaveGroup(env, code, u.id, g.owner);
      return json({ ok: true });
    }
    if (action === 'kick') {
      if (g.owner !== u.id) throw new Fail(403, 'not_owner');
      const who = typeof body.user === 'string' && /^[A-Z0-9]{10}$/.test(body.user) ? body.user : '';
      if (!who || who === u.id) throw new Fail(400, 'bad_user');
      await env.DB.prepare('DELETE FROM members WHERE code = ? AND user = ?').bind(code, who).run();
      return json({ group: await board(env, code, u) });
    }
  }
  throw new Fail(404, 'not_found');
}

// 0.39 (security check, 21.11): Cloudflare's own rate limiter (wrangler.toml [[ratelimits]], free, kept in Cloudflare's
// memory, nothing written to the database). One network: 300 requests a minute (a whole base behind one address still
// fits). One person (their token): 30 a minute. Past that: 429 'too_fast', before the database is touched, so a flood
// cannot use up the free plan's database reads and writes. Without the binding (local tests) nothing is limited.
async function tooFast(req, env) {
  try {
    const ip = req.headers.get('CF-Connecting-IP') || 'local';
    if (env.RL_NET && !(await env.RL_NET.limit({ key: 'n:' + ip })).success) return true;
    const h = req.headers.get('Authorization') || '';
    if (env.RL_USER && h && !(await env.RL_USER.limit({ key: 'u:' + h.slice(0, 80) })).success) return true;
  } catch (e) { /* the limiter failing never blocks anyone */ }
  return false;
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (await tooFast(req, env)) throw new Fail(429, 'too_fast'); // the app shows "נסו שוב עוד רגע"
      const res = await route(req, env);
      // now and then, old abuse counters go
      if (Math.random() < 0.02) ctx.waitUntil(env.DB.prepare('DELETE FROM limits WHERE until < ?').bind(Date.now()).run().catch(() => {}));
      return res;
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.code }, e.status);
      console.error(e && e.stack || e);
      return json({ error: 'server' }, 500);
    }
  }
};

// ===================================================================================================================
// 0.46 accounts
// ===================================================================================================================

function b64uBytes(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64uJson(s) { return JSON.parse(new TextDecoder().decode(b64uBytes(s))); }
function allowed(env, provider) {
  const raw = provider === 'google' ? env.GOOGLE_CLIENT_IDS : env.APPLE_CLIENT_IDS;
  return String(raw || '').split(',').map((x) => x.trim()).filter(Boolean);
}

// the providers' public keys, kept in memory for an hour (fetched again at once for a key id not seen yet, at most
// once a minute). TEST_ONLY_JWKS (a JSON string { google: {keys}, apple: {keys} }) replaces them in the local tests.
const keyCache = {};
async function providerKey(env, provider, kid) {
  const now = Date.now();
  let c = keyCache[provider];
  const fresh = c && now - c.at < 3600000;
  if (!fresh || (!c.keys[kid] && now - c.at > 60000)) {
    let set;
    if (env.TEST_ONLY_JWKS) set = JSON.parse(env.TEST_ONLY_JWKS)[provider];
    else {
      const r = await fetch(JWKS_URL[provider], { cf: { cacheTtl: 3600 } });
      if (!r.ok) throw new Fail(503, 'provider_down');
      set = await r.json();
    }
    const keys = {};
    for (const k of (set && set.keys) || []) {
      if (k.kty !== 'RSA' || !k.kid) continue;
      try {
        keys[k.kid] = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true },
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
      } catch (e) { /* a key we cannot use */ }
    }
    c = keyCache[provider] = { at: now, keys: keys };
  }
  return c.keys[kid] || null;
}

// the provider's ID token (a signed JWT): who the person is. Everything is checked before anything is believed.
async function verifyIdToken(env, provider, token, nonce) {
  const aud = allowed(env, provider);
  if (!aud.length) throw new Fail(400, 'provider_off');
  if (typeof token !== 'string' || token.length > 6000) throw new Fail(400, 'bad_token');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Fail(400, 'bad_token');
  let head, pay;
  try { head = b64uJson(parts[0]); pay = b64uJson(parts[1]); } catch (e) { throw new Fail(400, 'bad_token'); }
  if (!head || head.alg !== 'RS256' || typeof head.kid !== 'string') throw new Fail(400, 'bad_token');
  const key = await providerKey(env, provider, head.kid);
  if (!key) throw new Fail(401, 'bad_token');
  const good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64uBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!good) throw new Fail(401, 'bad_token');
  const sec = Math.floor(Date.now() / 1000);
  if (ISSUERS[provider].indexOf(pay.iss) < 0) throw new Fail(401, 'bad_token');
  const auds = Array.isArray(pay.aud) ? pay.aud : [pay.aud];
  if (!auds.some((a) => aud.indexOf(a) >= 0)) throw new Fail(401, 'bad_token');
  if (!(pay.exp > sec - 30) || (pay.iat && pay.iat > sec + 300)) throw new Fail(401, 'expired');
  if (typeof pay.sub !== 'string' || !pay.sub || pay.sub.length > 255) throw new Fail(401, 'bad_token');
  // the nonce the app made for this one sign-in: Google and Apple on the web put it in the token as it is, the iPhone's
  // Sign in with Apple puts its SHA-256
  if (typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(nonce)) throw new Fail(400, 'bad_nonce');
  if (pay.nonce !== nonce && pay.nonce !== (await sha256(nonce))) throw new Fail(401, 'bad_nonce');
  const verified = pay.email_verified === true || pay.email_verified === 'true';
  const email = typeof pay.email === 'string' && pay.email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(pay.email) ? pay.email.toLowerCase() : null;
  return {
    sub: pay.sub, email: verified ? email : null, aud: auds.find((x) => aud.indexOf(x) >= 0),
    privateEmail: pay.is_private_email === true || pay.is_private_email === 'true',
    first: typeof pay.given_name === 'string' ? pay.given_name : null,
    last: typeof pay.family_name === 'string' ? pay.family_name : null
  };
}

// a person's name: letters (any language), spaces, ' and -. No digits, links or marks.
function cleanPersonName(x) {
  if (typeof x !== 'string') return null;
  const s = x.normalize('NFC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 40) return null;
  if (!/^[\p{L}\p{M} '׳"״.\-]+$/u.test(s)) return null;
  return s;
}

// where the browser goes back to after Google's or Apple's page. The state the app sent starts with one of these keys;
// the rest of the state (random) is checked by the app against what it saved before leaving.
const RETURN_TO = { app: 'https://dribit.app/app/', gh: 'https://jonathanriahi.github.io/dribit/', ios: 'dribit://signin' };
async function signinReturn(req, env) {
  let f = {};
  if (req.method === 'POST') {
    if (Number(req.headers.get('Content-Length') || 0) > 20000) throw new Fail(413, 'too_big');
    try { const fd = await req.formData(); for (const [k, v] of fd.entries()) if (typeof v === 'string') f[k] = v; } catch (e) { f = {}; }
  } else {
    const u = new URL(req.url);
    for (const [k, v] of u.searchParams.entries()) f[k] = v;
  }
  const m = /^(app|gh|ios|dev)\.([A-Za-z0-9_-]{16,64})$/.exec(String(f.state || ''));
  // a test address only when the server was started with one (local checks)
  const to = m && (m[1] === 'dev' ? env.TEST_ONLY_RETURN : RETURN_TO[m[1]]);
  if (!to) return new Response('Bad request', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  const out = { s: f.state };
  if (typeof f.id_token === 'string' && f.id_token.length < 6000) out.t = f.id_token;
  if (typeof f.code === 'string' && f.code.length < 1000) out.c = f.code;
  if (typeof f.error === 'string') out.e = f.error.slice(0, 60);
  // Apple sends the name (and email) as JSON in "user", only the first time this person signs in to the app
  if (typeof f.user === 'string' && f.user.length < 2000) {
    try {
      const uj = JSON.parse(f.user), n = (uj && uj.name) || {};
      if (typeof n.firstName === 'string') out.f = n.firstName.slice(0, 40);
      if (typeof n.lastName === 'string') out.l = n.lastName.slice(0, 40);
    } catch (e) { /* no name */ }
  }
  const frag = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(out)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return new Response(null, { status: 303, headers: { Location: to + '#signin=' + frag, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}

// ----- Sign in with Apple: tokens are revoked when an account is deleted (Apple's rule for account deletion) -----
// Needs three secrets on the Worker (Cloudflare > dribit-social > Settings > Variables and Secrets): APPLE_TEAM_ID,
// APPLE_KEY_ID and APPLE_KEY_P8 (a "Sign in with Apple" key from the Apple developer site, the .p8 file's text).
// Without them, sign-in still works; only the revoke at deletion is skipped.
function appleReady(env) { return !!(env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_KEY_P8); }
async function appleClientSecret(env, clientId) {
  const pem = String(env.APPLE_KEY_P8).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const enc = (o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const sec = Math.floor(Date.now() / 1000);
  const data = enc({ alg: 'ES256', kid: env.APPLE_KEY_ID }) + '.' + enc({ iss: env.APPLE_TEAM_ID, iat: sec, exp: sec + 600, aud: 'https://appleid.apple.com', sub: clientId });
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(data)));
  return data + '.' + btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// the one-time code from the sign-in becomes a refresh token, kept only to revoke it later
async function appleRefreshToken(env, clientId, code) {
  if (!appleReady(env) || typeof code !== 'string' || !code || code.length > 1000) return null;
  try {
    const r = await fetch('https://appleid.apple.com/auth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: await appleClientSecret(env, clientId), code: code, grant_type: 'authorization_code' }) });
    const j = await r.json().catch(() => ({}));
    return r.ok && typeof j.refresh_token === 'string' ? j.refresh_token : null;
  } catch (e) { return null; }
}
async function appleRevoke(env, clientId, token) {
  if (!appleReady(env) || !token || !clientId) return false;
  try {
    const r = await fetch('https://appleid.apple.com/auth/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: await appleClientSecret(env, clientId), token: token, token_type_hint: 'refresh_token' }) });
    return r.ok;
  } catch (e) { return false; }
}

function pubAccount(a) {
  return {
    id: a.id, provider: a.provider, email: a.email, privateEmail: !!a.email_private, first: a.first_name, last: a.last_name,
    consent: !!a.consent, created: a.created
  };
}

async function accountAuth(req, env) {
  const h = req.headers.get('Authorization') || '';
  const m = /^Account ([A-Z0-9]{10})\.([a-f0-9]{48})$/.exec(h);
  if (!m) throw new Fail(401, 'auth');
  const s = await env.DB.prepare('SELECT * FROM sessions WHERE id = ?').bind(m[1]).first();
  if (!s || !same(s.secret, await sha256(m[2]))) throw new Fail(401, 'auth');
  const a = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(s.account).first();
  if (!a) throw new Fail(401, 'auth');
  const now = Date.now();
  // "seen" is written at most once an hour per phone: the free plan has 100,000 writes a day
  if (now - s.seen > 3600000) {
    await env.DB.batch([
      env.DB.prepare('UPDATE sessions SET seen = ? WHERE id = ?').bind(now, s.id),
      env.DB.prepare('UPDATE accounts SET seen = ? WHERE id = ?').bind(now, a.id)
    ]);
  }
  return { account: a, session: s };
}

async function newAccountId(env, table) {
  for (let i = 0; i < 6; i++) {
    const id = randomCode(10);
    if (!(await env.DB.prepare('SELECT 1 FROM ' + table + ' WHERE id = ?').bind(id).first())) return id;
  }
  throw new Fail(500, 'busy');
}

// the friends-and-groups identity of a token (checked against its stored hash), or null
async function socialUserOf(env, token) {
  const m = /^([A-Z0-9]{10})\.([a-f0-9]{48})$/.exec(String(token || ''));
  if (!m) return null;
  const u = await env.DB.prepare('SELECT id, secret FROM users WHERE id = ?').bind(m[1]).first();
  return u && same(u.secret, await sha256(m[2])) ? u.id : null;
}
// the social token inside a saved transfer code (the app's progress carries it, so a new phone keeps its friends)
function socialTokenInCode(code) {
  try {
    const m = /^D1\.([A-Za-z0-9_-]+)\.[0-9a-f]{4}$/.exec(String(code || ''));
    if (!m) return null;
    const o = b64uJson(m[1]);
    return o && o.social && typeof o.social.token === 'string' ? o.social.token : null;
  } catch (e) { return null; }
}
async function deleteSocialUser(env, uid) {
  const groups = (await env.DB.prepare('SELECT m.code, g.owner FROM members m JOIN groups g ON g.code = m.code WHERE m.user = ?').bind(uid).all()).results;
  for (const g of groups) await leaveGroup(env, g.code, uid, g.owner);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM weeks WHERE user = ?').bind(uid),
    env.DB.prepare('UPDATE users SET invited_by = NULL WHERE invited_by = ?').bind(uid),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(uid)
  ]);
}

async function accountRoute(req, env, path, body, now) {
  if (path === '/v1/account/signin' && req.method === 'POST') {
    const provider = body.provider === 'google' || body.provider === 'apple' ? body.provider : '';
    if (!provider) throw new Fail(400, 'bad_provider');
    const who = await verifyIdToken(env, provider, body.idToken, body.nonce);
    // Apple sends the name only the first time, from the phone (not in the token): the app passes it on
    const first = cleanPersonName(body.first) || cleanPersonName(who.first);
    const last = cleanPersonName(body.last) || cleanPersonName(who.last);
    const platform = ['ios', 'android', 'web'].indexOf(body.platform) >= 0 ? body.platform : 'web';
    let a = await env.DB.prepare('SELECT * FROM accounts WHERE provider = ? AND sub = ?').bind(provider, who.sub).first();
    let created = false;
    if (!a) {
      if (!(await hit(env, await netKey(req, env, 'acct'), ACCOUNT.newPerDay, DAY))) throw new Fail(429, 'slow_down');
      const id = await newAccountId(env, 'accounts');
      const consent = body.consent === true ? 1 : 0;
      await env.DB.prepare('INSERT INTO accounts (id, provider, sub, email, email_private, first_name, last_name, consent, consent_at, platform, team, created, seen) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, provider, who.sub, who.email, who.privateEmail ? 1 : 0, first, last, consent, consent ? now : null, platform, body.team ? 1 : 0, now, now).run();
      a = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(id).first();
      created = true;
    } else {
      // a returning person: a new email or name from the provider is kept; agreeing to emails here only adds (taking it
      // back is the switch in the app). An empty name never wipes a saved one.
      const sets = ['seen = ?'], vals = [now];
      if (who.email && who.email !== a.email) { sets.push('email = ?', 'email_private = ?'); vals.push(who.email, who.privateEmail ? 1 : 0); }
      if (first && !a.first_name) { sets.push('first_name = ?'); vals.push(first); }
      if (last && !a.last_name) { sets.push('last_name = ?'); vals.push(last); }
      if (body.consent === true && !a.consent) { sets.push('consent = 1', 'consent_at = ?'); vals.push(now); }
      if (body.team) sets.push('team = 1');
      await env.DB.prepare('UPDATE accounts SET ' + sets.join(', ') + ' WHERE id = ?').bind(...vals, a.id).run();
      a = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(a.id).first();
    }
    if (provider === 'apple' && body.code) {
      const rt = await appleRefreshToken(env, who.aud, body.code);
      if (rt) await env.DB.prepare('UPDATE accounts SET apple_refresh = ?, apple_client = ? WHERE id = ?').bind(rt, who.aud, a.id).run();
    }
    const sid = await newAccountId(env, 'sessions'), secret = randomHex(24);
    await env.DB.prepare('INSERT INTO sessions (id, account, secret, created, seen) VALUES (?, ?, ?, ?, ?)').bind(sid, a.id, await sha256(secret), now, now).run();
    // a person signed in on many phones keeps the newest sessions; older ones sign out
    await env.DB.prepare('DELETE FROM sessions WHERE account = ? AND id NOT IN (SELECT id FROM sessions WHERE account = ? ORDER BY created DESC LIMIT ?)')
      .bind(a.id, a.id, ACCOUNT.sessionsKept).run();
    return json({
      session: sid + '.' + secret, account: pubAccount(a), created: created,
      progress: a.progress ? { code: a.progress, xp: a.xp, lessons: a.lessons, at: a.progress_at } : null
    });
  }

  const { account: a, session: s } = await accountAuth(req, env);

  if (path === '/v1/account' && req.method === 'GET') {
    return json({ account: pubAccount(a), saved: a.progress ? { xp: a.xp, lessons: a.lessons, at: a.progress_at } : null });
  }

  if (path === '/v1/account/progress' && req.method === 'POST') {
    const code = typeof body.code === 'string' && body.code.length <= ACCOUNT.maxCode && /^D1\.[A-Za-z0-9_-]+\.[0-9a-f]{4}$/.test(body.code) ? body.code : null;
    if (!code) throw new Fail(400, 'bad_code');
    await env.DB.prepare('UPDATE accounts SET progress = ?, progress_at = ?, xp = ?, lessons = ?, seen = ? WHERE id = ?')
      .bind(code, now, int(body.xp, LIMITS.maxXp), int(body.lessons, LIMITS.maxLessons), now, a.id).run();
    return json({ at: now });
  }

  if (path === '/v1/account/update' && req.method === 'POST') {
    const sets = [], vals = [];
    if ('first' in body) { const f = body.first === '' || body.first == null ? null : cleanPersonName(body.first); if (body.first && !f) throw new Fail(400, 'bad_name'); sets.push('first_name = ?'); vals.push(f); }
    if ('last' in body) { const l = body.last === '' || body.last == null ? null : cleanPersonName(body.last); if (body.last && !l) throw new Fail(400, 'bad_name'); sets.push('last_name = ?'); vals.push(l); }
    if (typeof body.consent === 'boolean') { sets.push('consent = ?', 'consent_at = ?'); vals.push(body.consent ? 1 : 0, now); }
    if (sets.length) await env.DB.prepare('UPDATE accounts SET ' + sets.join(', ') + ' WHERE id = ?').bind(...vals, a.id).run();
    return json({ account: pubAccount(await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(a.id).first()) });
  }

  if (path === '/v1/account/signout' && req.method === 'POST') {
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(s.id).run();
    return json({ ok: true });
  }

  if (path === '/v1/account/delete' && req.method === 'POST') {
    // everything this person left on the server goes: the friends-and-groups identity of this phone and the one in the
    // saved progress (if their tokens are real), the account, every session
    const ids = [await socialUserOf(env, body.social), await socialUserOf(env, socialTokenInCode(a.progress))].filter(Boolean);
    for (const uid of ids.filter((x, i, l) => l.indexOf(x) === i)) await deleteSocialUser(env, uid);
    if (a.provider === 'apple' && a.apple_refresh) await appleRevoke(env, a.apple_client, a.apple_refresh);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE account = ?').bind(a.id),
      env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(a.id)
    ]);
    return json({ ok: true, social: ids.length });
  }

  throw new Fail(404, 'not_found');
}

// for the tests (node): the pure helpers
export { weekKey, cleanName, cleanCode, scores, cleanPersonName };
