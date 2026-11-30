// 0.46 account checks. Locally, with made-up Google and Apple keys:
//   node test-accounts.mjs keys > .jwks.json            (makes a key pair; the private half stays in .test-keys.json)
//   npx wrangler@4.40.0 d1 execute dribit-social --local --file=schema.sql
//   npx wrangler@4.40.0 dev --local --var "TEST_ONLY_JWKS:$(cat .jwks.json)" --var GOOGLE_CLIENT_IDS:web-id,ios-id --var APPLE_CLIENT_IDS:com.dribit.app
//   node test-accounts.mjs
import { generateKeyPairSync, createSign, createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

if (process.argv[2] === 'keys') {
  const make = (kid) => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = publicKey.export({ format: 'jwk' });
    return { kid, pub: Object.assign({ kid, alg: 'RS256', use: 'sig' }, jwk), priv: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  };
  const g = make('g1'), a = make('a1'), evil = make('g1');
  writeFileSync(new URL('.test-keys.json', import.meta.url), JSON.stringify({ g: g.priv, a: a.priv, evil: evil.priv }));
  process.stdout.write(JSON.stringify({ google: { keys: [g.pub] }, apple: { keys: [a.pub] } }));
  process.exit(0);
}

const B = process.env.API || 'http://localhost:8787';
const K = JSON.parse(readFileSync(new URL('.test-keys.json', import.meta.url)));
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const b64u = (b) => Buffer.from(b).toString('base64url');
function jwt(pem, kid, claims) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })), p = b64u(JSON.stringify(claims));
  const s = createSign('RSA-SHA256'); s.update(h + '.' + p);
  return h + '.' + p + '.' + b64u(s.sign(pem));
}
const now = () => Math.floor(Date.now() / 1000);
const nonce = () => randomBytes(18).toString('base64url');
const google = (o) => jwt(K.g, 'g1', Object.assign({ iss: 'https://accounts.google.com', aud: 'web-id', sub: '1111', email: 'Noa@Example.com', email_verified: true,
  given_name: 'נועה', family_name: 'כהן', iat: now(), exp: now() + 3600 }, o));
const apple = (o) => jwt(K.a, 'a1', Object.assign({ iss: 'https://appleid.apple.com', aud: 'com.dribit.app', sub: '001.apple', email: 'x1@privaterelay.appleid.com',
  email_verified: 'true', is_private_email: 'true', iat: now(), exp: now() + 600 }, o));
async function call(path, body, auth, method) {
  const r = await fetch(B + path, { method: method || (body ? 'POST' : 'GET'), headers: Object.assign({ 'Content-Type': 'application/json' }, auth ? { Authorization: auth } : {}), body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, j: await r.json() };
}
const signin = (provider, tok, n, extra) => call('/v1/account/signin', Object.assign({ provider, idToken: tok, nonce: n }, extra || {}));

let n = nonce();
let r = await signin('google', google({ nonce: n }), n, { consent: true, platform: 'android' });
ok(r.status === 200 && r.j.created && r.j.session && r.j.account.email === 'noa@example.com', 'google sign up ' + r.status + ' ' + JSON.stringify(r.j).slice(0, 120));
ok(r.j.account.first === 'נועה' && r.j.account.last === 'כהן' && r.j.account.consent === true && r.j.progress === null, 'name from token, consent, no progress yet');
const s1 = 'Account ' + r.j.session;
n = nonce();
r = await signin('google', google({ nonce: n }), 'x' + n.slice(1));
ok(r.status === 401 && r.j.error === 'bad_nonce', 'wrong nonce refused');
n = nonce();
ok((await signin('google', google({ nonce: n, aud: 'someone-else' }), n)).j.error === 'bad_token', 'other audience refused');
n = nonce();
ok((await signin('google', google({ nonce: n, iss: 'https://evil.example' }), n)).j.error === 'bad_token', 'other issuer refused');
n = nonce();
ok((await signin('google', google({ nonce: n, exp: now() - 120 }), n)).j.error === 'expired', 'expired refused');
n = nonce();
ok((await signin('google', jwt(K.evil, 'g1', { iss: 'https://accounts.google.com', aud: 'web-id', sub: '1111', nonce: n, iat: now(), exp: now() + 60 }), n)).j.error === 'bad_token', 'forged signature refused');
n = nonce();
const t = google({ nonce: n }).split('.'); t[1] = b64u(JSON.stringify({ iss: 'https://accounts.google.com', aud: 'web-id', sub: '9999', nonce: n, exp: now() + 60 }));
ok((await signin('google', t.join('.'), n)).j.error === 'bad_token', 'changed payload refused');
// progress
const code = 'D1.' + b64u(JSON.stringify({ v: 3, xp: 120, social: { token: null } })) + '.abcd';
r = await call('/v1/account/progress', { code, xp: 120, lessons: 2 }, s1);
ok(r.status === 200 && r.j.at > 0, 'progress saved');
ok((await call('/v1/account/progress', { code: 'hello', xp: 1 }, s1)).j.error === 'bad_code', 'bad code refused');
ok((await call('/v1/account/progress', { code, xp: 1 }, 'Account AAAAAAAAAA.' + 'a'.repeat(48))).status === 401, 'bad session 401');
// the same person on a second phone: same account, saved progress comes back, consent unchanged by an unticked box
n = nonce();
r = await signin('google', google({ nonce: n, aud: 'ios-id' }), n, { consent: false, platform: 'ios' });
ok(r.status === 200 && !r.j.created && r.j.progress && r.j.progress.code === code && r.j.progress.lessons === 2, 'second phone gets the saved progress');
ok(r.j.account.consent === true, 'an unticked box on sign-in keeps an earlier yes');
const s2 = 'Account ' + r.j.session;
r = await call('/v1/account/update', { consent: false, first: 'נועה-לי', last: '' }, s2);
ok(r.j.account.consent === false && r.j.account.first === 'נועה-לי' && r.j.account.last === null, 'update consent + name');
ok((await call('/v1/account/update', { first: 'http://x.com' }, s2)).j.error === 'bad_name', 'link as a name refused');
r = await call('/v1/account', null, s1);
ok(r.status === 200 && r.j.saved.lessons === 2 && r.j.account.consent === false, 'GET account from the first phone');
ok((await call('/v1/account/signout', {}, s1)).j.ok && (await call('/v1/account', null, s1)).status === 401, 'sign out ends only that phone');
ok((await call('/v1/account', null, s2)).status === 200, 'the other phone stays signed in');
// apple: private relay email, the name from the phone
n = nonce();
r = await signin('apple', apple({ nonce: createHash('sha256').update(n).digest('hex') }), n, { first: 'Dan', last: 'Levi', platform: 'ios' });
ok(r.status === 200 && r.j.created && r.j.account.privateEmail && r.j.account.first === 'Dan' && r.j.account.consent === false, 'apple (hashed nonce) with the name from the phone');
const sa = 'Account ' + r.j.session;
// delete: the account and its friends-and-groups identity
const reg = await call('/v1/register', { xp: 10, lessons: 1 });
await call('/v1/nick', { nick: 'דני' }, reg.j.token).then(() => 0);
const tok = reg.j.token;
await fetch(B + '/v1/nick', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ nick: 'דני' }) });
const grp = await fetch(B + '/v1/groups', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ name: 'צוות בדיקה' }) }).then((x) => x.json());
ok(grp.group && grp.group.code, 'social user with a group');
r = await call('/v1/account/delete', { social: tok }, sa);
ok(r.j.ok && r.j.social === 1, 'delete removes the account and the social user');
ok((await call('/v1/account', null, sa)).status === 401, 'deleted account session is gone');
ok((await fetch(B + '/v1/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: '{}' })).status === 401, 'deleted social token is gone');
ok((await call('/v1/groups/' + grp.group.code)).status === 404, 'their only-member group is gone');
n = nonce();
r = await signin('apple', apple({ nonce: n }), n);
ok(r.status === 200 && r.j.created && !r.j.account.first, 'after delete, signing in again starts a new empty account');
const st = await call('/v1/stats');
ok(st.j.accounts >= 2 && st.j.accounts_mail_ok >= 0, 'stats ' + JSON.stringify(st.j));
ok((await call('/v1/account/signin', { provider: 'facebook', idToken: 'x', nonce: n })).j.error === 'bad_provider', 'unknown provider');
// the sign-in pages post back here; the browser goes back to the app with the answer after #
const ret = async (form) => fetch(B + '/v1/account/return', { method: 'POST', redirect: 'manual', body: new URLSearchParams(form) });
let rr = await ret({ state: 'app.' + 'a'.repeat(20), id_token: 'aaa.bbb.ccc', user: JSON.stringify({ name: { firstName: 'דן', lastName: 'לוי' }, email: 'x@y.z' }) });
const loc = rr.headers.get('location') || '';
ok(rr.status === 303 && loc.indexOf('https://dribit.app/app/#signin=') === 0, 'return to dribit.app ' + rr.status + ' ' + loc.slice(0, 40));
const back = JSON.parse(Buffer.from(loc.split('#signin=')[1], 'base64url').toString('utf8'));
ok(back.t === 'aaa.bbb.ccc' && back.f === 'דן' && back.l === 'לוי' && back.s === 'app.' + 'a'.repeat(20), 'answer carried (token, Apple name, state)');
rr = await ret({ state: 'ios.' + 'b'.repeat(20), error: 'user_cancelled_authorize' });
ok((rr.headers.get('location') || '').indexOf('dribit://signin#signin=') === 0, 'iPhone app return');
ok((await ret({ state: 'evil.' + 'c'.repeat(20), id_token: 'x' })).status === 400, 'unknown return refused');
ok((await ret({ state: 'dev.' + 'c'.repeat(20), id_token: 'x' })).status === (process.env.DEV_RETURN ? 303 : 400), 'dev return only when set');
console.log(fails ? fails + ' FAILED' : 'ALL OK');
process.exit(fails ? 1 : 0);
