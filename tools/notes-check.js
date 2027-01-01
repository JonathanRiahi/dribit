/* Notes check: the whole repository is served to the public (GitHub Pages), comments included. This fails when a comment
   says something that is only for us about a partner:
     1. an amount next to a partner (what a referral pays, a deposit minimum that is still being checked)
     2. who approved what and how (by phone, in writing), or talks with a company
     3. how many people saw, opened or tapped the offers, inside config.partner
     4. a note in place of true / false in referralOk
   What the app shows on the screen is not a comment and is not checked. Such notes belong in the project files, not here.
   Prints only the file, the line and the rule, never the text (the Actions log of this repository is public).
   Use: node tools/notes-check.js [folder] */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SKIP = new Set(['.git', 'node_modules']);
const TEXT = /\.(js|mjs|css|html|yml|yaml|md|swift|txt)$/;
const SELF = 'tools/notes-check.js';

const AMOUNT = /\d[\d,.]*\s*(?:₪|ש"ח|שקל|ILS|NIS)|(?:₪|ILS|NIS)\s*\d/;
const APPROVAL = /(?:אישור|אישר|אישרה|אישרו|יאשר\S*)[^.]{0,30}(?:טלפוני|בטלפון|בכתב)|(?:טלפוני|בטלפון|בכתב)[^.]{0,30}(?:אישור|אישר)|אין אישור|נציג[^.]{0,30}(?:אישר|יודע|ידע)|מו"מ|משא ומתן|negotiat|approved (?:by phone|in writing)/i;
const COUNTS = /\d[\d,]*\s+(?:אנשים|ראו|פתחו|לחצו|ענו|חשבונות|people|saw|opened|tapped|answered|accounts)|(?:ראו|פתחו|לחצו|ענו)\s+\d[\d,]*/;

// the comment part of every line of a file ('' when the line has none)
function comments(text, ext) {
  const lines = text.split(/\r?\n/);
  if (ext === '.md' || ext === '.txt') return lines;
  if (ext === '.yml' || ext === '.yaml') return lines.map((l) => (/(?:^|\s)#(.*)$/.exec(l) || ['', ''])[1]);
  let open = null; // the end mark of a block comment we are inside of
  return lines.map((l) => {
    let out = '', i = 0;
    while (i < l.length) {
      if (open) {
        const e = l.indexOf(open, i);
        if (e < 0) return out + l.slice(i);
        out += l.slice(i, e) + ' '; i = e + open.length; open = null;
        continue;
      }
      const m = /\/\*|<!--|(^|[^:'"\\/])\/\/(?!\/)/.exec(l.slice(i));
      if (!m) break;
      const at = i + m.index;
      if (m[0] === '/*') { open = '*/'; i = at + 2; } else if (m[0] === '<!--') { open = '-->'; i = at + 4; } else return out + l.slice(at + m[0].length);
    }
    return out;
  });
}

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (SKIP.has(d.name)) return [];
    const p = path.join(dir, d.name);
    return d.isDirectory() ? files(p) : TEXT.test(d.name) ? [p] : [];
  });
}

const cfgPath = path.join(ROOT, 'config.js');
const cfgLines = fs.existsSync(cfgPath) ? fs.readFileSync(cfgPath, 'utf8').split(/\r?\n/) : [];
const from = cfgLines.findIndex((l) => /^  partner: \{/.test(l));
const to = from < 0 ? -1 : cfgLines.findIndex((l, i) => i > from && /^  \},?\s*$/.test(l));
if (from < 0 || to < 0) { console.error('notes check: the partner block of config.js was not found, so nothing was checked'); process.exit(1); }
const names = [...cfgLines.slice(from, to).join('\n').matchAll(/\bid: '([\w-]+)', optionId: '[^']*', name: '([^']+)'/g)].flatMap((m) => [m[1], m[2], m[2].split(' ')[0]]);
if (!names.length) { console.error('notes check: no partner names were found in config.js, so nothing was checked'); process.exit(1); }
const PARTNER = new RegExp([...new Set(names), 'שותף', 'הפניה', 'המפנה', 'בית השקעות', 'בתי השקעות', 'referral'].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');

const bad = [];
let seen = 0;
for (const f of files(ROOT)) {
  const rel = path.relative(ROOT, f).split(path.sep).join('/');
  if (rel === SELF) continue;
  seen++;
  const text = fs.readFileSync(f, 'utf8');
  const cs = comments(text, path.extname(f));
  cs.forEach((c, i) => {
    const inPartner = rel === 'config.js' && i >= from && i <= to;
    // a note often runs over two lines, so the partner's name may be on the line before or after
    const near = inPartner || PARTNER.test([cs[i - 1], c, cs[i + 1]].join(' '));
    if (near && AMOUNT.test(c)) bad.push([rel, i + 1, 'an amount next to a partner']);
    if (near && APPROVAL.test(c)) bad.push([rel, i + 1, 'who approved what, or talks with a company']);
    if (inPartner && COUNTS.test(c)) bad.push([rel, i + 1, 'how many people saw or tapped the offers']);
  });
  text.split(/\r?\n/).forEach((l, i) => {
    const m = /^\s*referralOk:\s*([^,]+)/.exec(l);
    if (m && !/^(true|false)$/.test(m[1].trim())) bad.push([rel, i + 1, 'referralOk must be true or false, with no note']);
  });
}
if (bad.length) {
  console.error(`notes check: ${bad.length} internal notes in files that anyone can read:`);
  for (const [f, n, why] of bad) console.error(`  ${f}:${n}  ${why}`);
  process.exit(1);
}
console.log(`notes check: ok (${seen} files)`);
