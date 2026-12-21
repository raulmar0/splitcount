import { browserSignInUrl } from './google-auth.js';
import { SESSION_ID } from './session.js';
import { parseInvite } from './sync.js';

const PAIR_KEY = 'splitcount-pair-v1';

// A normal _blank link can open inside the iOS Home Screen app's cookie jar.
// Both app schemes are best-effort; Google can also run in the original dialog.
export function browserLinks(url, platform) {
  if (platform !== 'ios' || !url.startsWith('https://')) return { primary: url, target: '_blank' };
  return { primary: `x-safari-${url}`, chrome: url.replace(/^https:/, 'googlechromes:') };
}

export function rememberPairing(pair) {
  try { sessionStorage.setItem(PAIR_KEY, JSON.stringify(pair)); }
  catch { /* The current tab can still finish without storage. */ }
}

export function forgetPairing() {
  try { sessionStorage.removeItem(PAIR_KEY); } catch { /* Storage may be blocked. */ }
}

function takePairing() {
  try {
    const raw = sessionStorage.getItem(PAIR_KEY);
    if (!raw) return null;
    forgetPairing();
    const saved = JSON.parse(raw);
    if (saved?.until > Date.now() && SESSION_ID.test(saved.verifier)) return saved;
  } catch { /* Private browsing can block storage. */ }
  return null;
}

// Never replace the initiating window with the screen that issues a code.
// Only a matching local request may restore a route or an explicit group save.
export async function signInRoute(installed) {
  const connecting = new URLSearchParams(location.search).get('conectar') === '1';
  const challenge = location.hash.slice(1);
  const pending = takePairing();
  if (connecting) {
    const local = pending && new URL(await browserSignInUrl(pending.verifier)).hash === location.hash;
    if (!installed && !local && /^[a-f0-9]{64}$/.test(challenge)) return { challenge };
    const hash = local && parseInvite(pending.hash) ? pending.hash : '';
    history.replaceState(local ? { buenpar: pending.route } : null, '', location.pathname + hash);
    return local ? { resume: { direct: true, saveInvite: !!hash && pending.saveInvite } } : {};
  }
  if (installed && pending && pending.hash === location.hash) return { resume: pending };
  return {};
}
