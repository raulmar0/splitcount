// Cloudflare Pages: keep invitations in the installed app's scope and the
// device cookie on the app's own origin. SYNC is a binding to entre-sync.
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/auth/google') {
      if (request.method !== 'POST') return Response.redirect(`${url.origin}/`, 303);
      return googleReturn(request, env, url.origin);
    }
    if (url.pathname.startsWith('/api/')) {
      const origin = request.headers.get('Origin');
      // Same-origin GETs omit Origin. A no-referrer POST may send "null".
      if (origin !== url.origin && (request.headers.get('Sec-Fetch-Site') !== 'same-origin'
        || (origin && origin !== 'null'))) return new Response(null, { status: 403 });
      url.pathname = url.pathname.slice(4);
      if (!/^\?revision=\d+$/.test(url.search)) url.search = '';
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

// GIS posts in the same Safari tab. Only the short-lived result reaches the
// page, never the Google credential, the PWA's verifier or a session cookie.
async function googleReturn(request, env, origin) {
  const headers = {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Referrer-Policy': 'strict-origin', 'X-Frame-Options': 'DENY',
  };
  const invalid = () => new Response('<meta name="viewport" content="width=device-width"><p>No se pudo verificar el acceso. Vuelve a intentarlo desde la app.</p><a href="/">Volver</a>', { status: 400, headers });
  if (!request.body || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('Content-Type'))) return invalid();
  const decoder = new TextDecoder();
  let body = '';
  for await (const chunk of request.body) {
    if (body.length + chunk.byteLength > 16384) return invalid();
    body += decoder.decode(chunk, { stream: true });
  }
  const form = new URLSearchParams(body + decoder.decode());
  const challenge = form.get('state');
  const credential = form.get('credential');
  const csrf = /(?:^|;\s*)g_csrf_token=([^;]+)/.exec(request.headers.get('Cookie'))?.[1];
  if (!/^[a-f0-9]{64}$/.test(challenge)) return invalid();
  let status = 400, grant = null;
  if (csrf && csrf === form.get('g_csrf_token') && credential && /^[a-zA-Z0-9._-]{1,8192}$/.test(credential)) {
    try {
      const result = await env.SYNC.fetch(new Request(`${origin}/auth/pair`, {
        method: 'POST', headers: { Origin: origin, Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge }),
      }));
      status = result.status;
      if (result.ok) {
        const { code, email, expiresAt } = await result.json();
        if (/^\d{6}$/.test(code) && typeof email === 'string' && Number.isSafeInteger(expiresAt) && expiresAt > Date.now()) {
          grant = { code, email, expiresAt };
        } else status = 502;
      }
    } catch { status = 503; }
  }

  // Show the code even before React loads on a slow connection. Keep it out
  // of URLs and caches, and let the existing pairing view handle copy/retry.
  const data = JSON.stringify({ challenge, grant }).replaceAll('<', '\\u003c');
  const fallback = grant ? `<strong class="pair-code">${grant.code}</strong>` : '<p>No se pudo verificar el acceso.</p>';
  const shell = await env.ASSETS.fetch(new Request(`${origin}/`));
  const html = (await shell.text()).replace('<head>', '<head><base href="/">')
    .replace('<div id="root">', () => `<script id="google-result" type="application/json">${data}</script>
      <div id="root"><main class="session-check browser-pairing"><a class="pairing-back" href="/">Volver</a>${fallback}</main>`);
  return new Response(html, { status, headers });
}
