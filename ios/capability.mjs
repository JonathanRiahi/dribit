// Run by the release job (.github/workflows/ios.yml) before signing: makes sure the app's id at Apple has the
// "Associated Domains" capability, which lets the app open its own dribit.app links. Does nothing when it is already on.
// Also registers the widget's own id (com.dribit.app.widget) once; it needs no capability.
// Uses the App Store Connect key of the workflow (ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH). Never prints a secret.
import { readFileSync } from 'node:fs';
import { createPrivateKey, sign } from 'node:crypto';

const BUNDLE = 'com.dribit.app', WANT = 'ASSOCIATED_DOMAINS', API = 'https://api.appstoreconnect.apple.com/v1';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = b64({ alg: 'ES256', kid: process.env.ASC_KEY_ID, typ: 'JWT' }) + '.' +
  b64({ iss: process.env.ASC_ISSUER_ID, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' });
const key = createPrivateKey(readFileSync(process.env.ASC_KEY_PATH));
const token = head + '.' + sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');

async function call(path, body) {
  const r = await fetch(API + path, {
    method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(path + ' answered ' + r.status + ': ' + JSON.stringify(j.errors || j).slice(0, 600));
  return j;
}

const found = (await call('/bundleIds?filter[identifier]=' + BUNDLE)).data.find((x) => x.attributes.identifier === BUNDLE);
if (!found) throw new Error('No app id ' + BUNDLE + ' in this Apple account');
const has = (await call('/bundleIds/' + found.id + '/bundleIdCapabilities')).data.map((x) => x.attributes.capabilityType);
if (has.includes(WANT)) console.log(WANT + ' is already on for ' + BUNDLE);
else {
  await call('/bundleIdCapabilities', { data: { type: 'bundleIdCapabilities', attributes: { capabilityType: WANT, settings: [] },
    relationships: { bundleId: { data: { type: 'bundleIds', id: found.id } } } } });
  console.log(WANT + ' was turned on for ' + BUNDLE);
}

const WIDGET = BUNDLE + '.widget';
const known = (await call('/bundleIds?filter[identifier]=' + WIDGET)).data.some((x) => x.attributes.identifier === WIDGET);
if (known) console.log(WIDGET + ' is already registered');
else {
  await call('/bundleIds', { data: { type: 'bundleIds', attributes: { identifier: WIDGET, name: 'Dribit widget', platform: 'IOS' } } });
  console.log(WIDGET + ' was registered');
}
