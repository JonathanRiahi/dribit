// The invitation pages: dribit.app/i/?r=FRIEND and dribit.app/g/?g=GROUP&r=FRIEND (0.71.5, Jonathan 25.12: a tap on the
// link opened the web app at "מתחילים כאן", as if he had never been in the app he already has).
//   an iPhone with the app (from 1.0.2)   never gets here: the phone opens the app itself (landing/domain/worker.js)
//   any other iPhone                      stays here: the group's name, its code and the way to the app
//   Android, computers, and an iPhone whose browser already holds progress      go straight on to the web app
// What the page says about the app depends on config.invite.iosLinks (true = the App Store version opens links itself).
(function () {
  'use strict';
  var CFG = window.DRIBIT_CONFIG || {}, A = CFG.analytics || {}, V = CFG.invite || {}, SOC = CFG.social || {}, doc = document;
  var q = new URLSearchParams(location.search), ua = navigator.userAgent || '';
  var code = function (k) { var v = (q.get(k) || '').toUpperCase(); return /^[A-Z0-9]{4,8}$/.test(v) ? v : ''; };
  var g = code('g'), r = code('r'), group = doc.documentElement.getAttribute('data-kind') === 'group';
  var APP = /(^|\.)dribit\.app$/.test(location.hostname) ? 'https://dribit.app/app/' : '../../';
  // 0.85: s=grant, a friend's sum from the grant calculator ("גם לך יוצא ככה?"): the web app opens on that calculator
  var grant = !group && q.get('s') === 'grant';
  var web = APP + '?ref=share' + (grant ? '_grant' : '') + (r ? '&r=' + r : '') + (g ? '&g=' + g : '');

  function hasProgress() {
    try { var s = JSON.parse(localStorage.getItem('dribit.progress.v1')); return !!s && Object.keys(s.lessons || {}).length > 0; } catch (e) { return false; }
  }
  var iphone = /iPhone|iPod/.test(ua);
  if (!iphone || q.get('web') === '1' || hasProgress() || (group && !g)) { location.replace(web); return; }
  doc.documentElement.classList.add('stay');

  function $(id) { return doc.getElementById(id); }
  function track(event, props) {
    if (!A.posthogKey || !A.host) return;
    var uid = null;
    try {
      uid = localStorage.getItem('dribit.landing.uid');
      if (!uid) { uid = 'lp-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); localStorage.setItem('dribit.landing.uid', uid); }
    } catch (e) { uid = uid || 'lp-' + Math.random().toString(36).slice(2, 14); }
    var p = { distinct_id: uid, landing_version: 'invite-1', kind: group ? 'group' : 'friend', from: grant ? 'grant_tool' : null, ios_links: !!V.iosLinks, $current_url: location.href.split('#')[0] };
    for (var k in props || {}) p[k] = props[k];
    try {
      navigator.sendBeacon(A.host.replace(/\/$/, '') + '/batch/', new Blob([JSON.stringify({ api_key: A.posthogKey, batch: [{ event: event, timestamp: new Date().toISOString(), properties: p }] })], { type: 'text/plain' }));
    } catch (e) { /* ignore */ }
  }
  function copy() {
    var ok = false, t = doc.createElement('textarea');
    t.value = g; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;opacity:0';
    doc.body.appendChild(t); t.select(); t.setSelectionRange(0, 99);
    try { ok = doc.execCommand('copy'); } catch (e) { ok = false; }
    t.remove();
    if (!ok && navigator.clipboard) navigator.clipboard.writeText(g).catch(function () { /* the code is on the screen */ });
  }

  var links = !!V.iosLinks;
  doc.querySelectorAll('[data-links]').forEach(function (el) { el.hidden = (el.getAttribute('data-links') === 'yes') !== links; });
  $('web').href = web + '&here=1'; // here: index.html would send an old group link back to this page
  $('web').onclick = function () { track('invite_page_tap', { to: 'web' }); };
  $('store').onclick = function () { if (group) copy(); track('invite_page_tap', { to: 'app_store' }); };
  if (grant) {
    doc.querySelector('h1').textContent = 'כמה מענק יוצא לך?';
    doc.querySelector('.lead').textContent = 'חבר שלח לך את המענק שלו. את שלך רואים תוך חצי דקה: באפליקציה, בלשונית "כלים", או כאן בדפדפן.';
  }
  track('invite_page_view');
  if (!group) return;

  $('code').textContent = g;
  $('copy').onclick = function () { copy(); $('copied').textContent = 'הועתק'; track('invite_page_tap', { to: 'copy' }); };
  if (SOC.api) {
    fetch(SOC.api + '/v1/groups/' + g).then(function (x) { return x.json().then(function (j) { return { ok: x.ok, j: j }; }); }).then(function (a) {
      if (a.ok && a.j.group) {
        $('name').textContent = a.j.group.name;
        $('size').textContent = a.j.group.size > 1 ? a.j.group.size + ' חברים כבר בפנים.' : 'הקבוצה מחכה לך.';
      } else if (a.j.error === 'no_group') {
        $('name').textContent = 'הקבוצה כבר לא קיימת';
        $('size').textContent = 'אפשר לבקש קישור חדש ממי ששלח.';
        doc.querySelectorAll('[data-group]').forEach(function (el) { el.hidden = true; });
        $('store').textContent = 'לפתוח את דריבית';
      }
    }).catch(function () { /* no connection: the page works without the name */ });
  }
})();
