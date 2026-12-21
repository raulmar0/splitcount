const APP = import.meta.env?.DEV ? 'http://127.0.0.1:5173/' : 'https://splitcount.raulmar.com/';
const headers = {
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

export function decodeCard(image) {
  if (typeof image !== 'string') return null;
  let binary;
  try { binary = atob(image); }
  catch { return null; }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return null;
  // Read the JPEG frame dimensions before accepting a canvas export.
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 255;) {
    const marker = bytes[i + 1];
    const length = bytes[i + 2] * 256 + bytes[i + 3];
    if (length < 2 || i + length + 2 > bytes.length || marker === 218) return null;
    if (marker === 192 || marker === 194) {
      const height = bytes[i + 5] * 256 + bytes[i + 6];
      const width = bytes[i + 7] * 256 + bytes[i + 8];
      return width === 1200 && height === 630 ? bytes : null;
    }
    i += length + 2;
  }
  return null;
}

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function inviteResponse(request, card, isImage) {
  const head = request.method === 'HEAD';
  if (isImage) {
    if (!card) return new Response(null, { status: 404, headers });
    return new Response(head ? null : card.image, { headers: {
      ...headers, 'Content-Type': 'image/jpeg', 'Content-Security-Policy': "default-src 'none'; sandbox",
    } });
  }
  const url = new URL(request.url);
  const branded = url.searchParams.has('branded');
  const page = escapeHtml(branded ? `${url.origin}/?i=${url.pathname.slice(3).replace('/', '.')}` : url.origin + url.pathname);
  const destination = branded ? '/' : APP;
  const title = card ? `${escapeHtml(card.name)} · Splitcount` : 'Splitcount';
  const description = card ? escapeHtml(card.names.join(' · ')) : 'Gastos entre amigos';
  const image = card ? `${page}.jpg` : `${APP}brand/og.jpg`;
  const nonce = crypto.randomUUID();
  // Crawlers see static metadata. Only the recipient's browser receives the fragment.
  const html = `<!doctype html><html><head><meta charset="utf-8">
<title>${title}</title>
<meta property="og:site_name" content="Splitcount">
<meta property="og:type" content="website">
<meta property="og:url" content="${page}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${image}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${title}: ${description}">
<meta name="twitter:card" content="summary_large_image">
<script nonce="${nonce}">location.replace('${destination}' + location.hash)</script>
</head><body><a href="${destination}">Splitcount</a></body></html>`;
  return new Response(head ? null : html, { headers: {
    ...headers, 'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
  } });
}
