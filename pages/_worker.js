// Cloudflare Pages: keep invitations in the installed app's scope and the
// device cookie on the app's own origin. SYNC is a binding to entre-sync.
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const origin = request.headers.get('Origin');
      // Same-origin GETs omit Origin. A no-referrer POST may send "null".
      if (origin !== url.origin && (request.headers.get('Sec-Fetch-Site') !== 'same-origin'
        || (origin && origin !== 'null'))) return new Response(null, { status: 403 });
      url.pathname = url.pathname.slice(4);
      url.search = '';
      const api = new Request(url, request);
      api.headers.set('Origin', url.origin);
      api.headers.delete('Referer');
      return env.SYNC.fetch(api);
    }
    const invite = url.pathname === '/' && /^([a-f0-9-]{36})\.([a-f0-9-]{36})(\.jpg)?$/.exec(url.searchParams.get('i'));
    if (invite && ['GET', 'HEAD'].includes(request.method)) {
      url.pathname = `/i/${invite[1]}/${invite[2]}${invite[3] || ''}`;
      url.search = '?branded';
      return env.SYNC.fetch(new Request(url, { method: request.method }));
    }
    return env.ASSETS.fetch(request);
  },
};
