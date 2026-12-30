// Cloudflare Worker for https://dribit.app
//
// Shows the landing page and the app (both hosted on GitHub Pages from this repo) under dribit.app, so there is one
// copy of each and every push to main updates both addresses.
// 0.32 (17.11, Jonathan saw jonathanriahi.github.io in the address bar): the app is shown at dribit.app/app/ too.
// The github.io address keeps working for everyone who installed the app there (home screen, Android app, iPhone app):
// their progress lives at that address, so they stay on it. A browser at dribit.app takes its progress from github.io
// once, on the first open (index.html + landing/move.html).
//
//   dribit.app/            -> github.io/dribit/landing/   (opens the app at dribit.app/app/)
//   dribit.app/app/...     -> github.io/dribit/...         (the app)
//   dribit.app/app         -> redirect to dribit.app/app/
//   dribit.app/media/...   -> github.io/dribit/landing/media/...
//   dribit.app/config.js   -> github.io/dribit/config.js   (the page loads ../config.js)
//   dribit.app/icons/...   -> github.io/dribit/icons/...
//   dribit.app/i/, /g/     -> github.io/dribit/landing/i/, /g/   (the invitation pages: a friend, a group)
//   dribit.app/.well-known/apple-app-site-association   -> which links the iPhone app opens by itself (written below)
//   www.dribit.app/...     -> redirect to dribit.app/...
//
// Deployed by the GitHub Action "Domain deploy" (.github/workflows/domain.yml) on every change to this folder.
// Setup steps (Hebrew): landing/domain/README.md

const ORIGIN = 'https://jonathanriahi.github.io';

// 0.71.5: on an iPhone with the app (from version 1.0.2) a tap on an invitation opens the app itself, not the browser.
// Apple's servers read this file, and every iPhone gets it from them when the app is installed or updated. Only links
// that carry an invitation: everything else at dribit.app stays in the browser. The team id comes from the deploy.
function appLinks(team) {
  return {
    applinks: {
      details: [{
        appIDs: [team + '.com.dribit.app'],
        components: [
          { '/': '/g/*', comment: 'an invitation to a group' },
          { '/': '/i/*', comment: 'an invitation from a friend' },
          { '/': '/app/', '?': { ref: 'share' }, comment: 'the invitations sent before 0.71.5' },
        ],
      }],
    },
  };
}

// 30.12: a friend's grant from the calculator (the same invitation page, with s=grant) comes with a picture of its own.
// WhatsApp reads the picture, the title and the line from the HTML itself and never runs invite.js, so they are changed here.
// A changed picture needs a new ?v=, here and nowhere else.
const GRANT = { title: 'כמה מענק יוצא לך בשחרור?', line: 'בודקים בחצי דקה. בחינם, בלי הרשמה.', picture: 'media/invite-grant.jpg?v=1' };
function grantPreview(res) {
  res.headers.delete('Content-Length'); // the page is no longer the length GitHub sent
  const set = (name, value) => ({ element(el) { el.setAttribute(name, value); } });
  return new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(GRANT.title); } })
    .on('meta[property="og:title"]', set('content', GRANT.title))
    .on('meta[property="og:description"]', set('content', GRANT.line))
    .on('meta[property="og:image"]', set('content', 'https://dribit.app/' + GRANT.picture))
    .on('img.pic', set('src', '../' + GRANT.picture))
    .transform(res);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 });
    }

    const path = url.pathname;
    if (path === '/.well-known/apple-app-site-association') {
      if (!env || !/^[A-Z0-9]{10}$/.test(env.APPLE_TEAM_ID || '')) return new Response('Not found', { status: 404 });
      return new Response(JSON.stringify(appLinks(env.APPLE_TEAM_ID)), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } });
    }
    if (path === '/g' || path === '/i') return Response.redirect(url.origin + path + '/' + url.search, 302);
    if (path === '/app') {
      return Response.redirect(url.origin + '/app/' + url.search, 302);
    }

    let target;
    if (path.startsWith('/app/')) {
      target = ORIGIN + '/dribit/' + path.slice('/app/'.length) + url.search;
    } else {
      const shared = path === '/config.js' || path.startsWith('/icons/');
      target = ORIGIN + (shared ? '/dribit' : '/dribit/landing') + path + url.search;
    }

    // keep the visitor's headers (Range lets the videos stream on iPhone)
    const res = await fetch(new Request(target, request), { redirect: 'follow' });
    const out = new Response(res.body, res);
    out.headers.delete('x-github-request-id');
    // 0.39 (security check): no other site may show dribit.app inside a frame (a fake page over the real buttons),
    // the browser never guesses a file's type, and other sites see only "dribit.app" as where a click came from
    out.headers.set('X-Frame-Options', 'SAMEORIGIN');
    out.headers.set('X-Content-Type-Options', 'nosniff');
    out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (path === '/i/' && url.searchParams.get('s') === 'grant' && res.status === 200) return grantPreview(out);
    return out;
  },
};
