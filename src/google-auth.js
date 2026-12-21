import { SYNC_API, SyncError } from './sync.js';
import { authorization, SESSION_ID, SESSION_LIFETIME } from './session.js';
import { instaladaAhora } from './pwa.js';
import { GOOGLE_CLIENT_ID } from './google-config.js';

let activeLoad;
let loadedLanguage;
let scriptElement;

export function initializeGoogle(sdk, onCredential, challenge) {
  // Only Pages can receive a form POST. A separate browser can leave this
  // page, while a normal login must preserve the current form and workspace.
  if (challenge && SYNC_API === '/api') {
    sdk.initialize({
      client_id: GOOGLE_CLIENT_ID, ux_mode: 'redirect', login_uri: `${location.origin}/auth/google`,
      auto_select: false, use_fedcm_for_button: false, button_auto_select: false,
    });
    return;
  }
  sdk.initialize({
    client_id: GOOGLE_CLIENT_ID, ux_mode: 'popup', auto_select: false,
    use_fedcm_for_button: true, button_auto_select: false,
    callback: response => { if (typeof response?.credential === 'string') void onCredential(response.credential); },
  });
}

function insertIdentityScript(language) {
  return new Promise((resolve, reject) => {
    // Keep a single owned script; the initialized SDK and active credentials stay in memory.
    scriptElement?.remove();
    const script = document.createElement('script');
    scriptElement = script;
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.onload = script.onerror = null;
      if (error) {
        script.remove();
        if (scriptElement === script) scriptElement = null;
        reject(error);
      } else {
        loadedLanguage = language;
        resolve(globalThis.google.accounts.id);
      }
    };
    const timer = setTimeout(() => finish(new Error('Google está tardando en responder. Comprueba tu conexión y vuelve a intentarlo.')), 25000);
    script.src = `https://accounts.google.com/gsi/client?hl=${language}`;
    script.async = true;
    script.onload = () => finish(globalThis.google?.accounts?.id ? null : new Error('No se pudo cargar el acceso con Google. Vuelve a intentarlo.'));
    script.onerror = () => finish(new Error('No se pudo conectar con Google. Comprueba tu conexión o el bloqueador del navegador.'));
    document.head.appendChild(script);
  });
}

export function loadGoogleIdentity(locale = 'es') {
  const requested = String(locale).toLowerCase().split(/[-_]/)[0];
  const language = ['es', 'en', 'fr', 'pt', 'it'].includes(requested) ? requested : 'es';
  if (activeLoad?.language === language) return activeLoad.promise;
  if (!activeLoad && loadedLanguage === language && globalThis.google?.accounts?.id) {
    return Promise.resolve(globalThis.google.accounts.id);
  }
  const previous = activeLoad;
  const request = { language };
  // Loading different SDK locales concurrently can let a slower old script win.
  // Serialize them, while same-language callers share the current request.
  const loading = previous
    ? previous.promise.catch(() => {}).then(() => insertIdentityScript(language))
    : insertIdentityScript(language);
  request.promise = loading.then(sdk => {
    if (activeLoad === request) activeLoad = null;
    return sdk;
  }, error => {
    if (activeLoad === request) activeLoad = null;
    throw error;
  });
  activeLoad = request;
  return request.promise;
}

export const SESSION_KEY = 'splitcount-session-v1';
const INSTALL_COOKIE = '__Host-splitcount-install';

// Some Home Screen apps inherit cookies but not localStorage. This is only
// the selector: /auth/me still requires the API's matching HttpOnly cookie.
function installSelector() {
  return globalThis.document?.cookie?.split(/;\s*/).find(item => item.startsWith(`${INSTALL_COOKIE}=`))?.slice(INSTALL_COOKIE.length + 1);
}

function setInstallSelector(id, seconds) {
  if (globalThis.location?.protocol !== 'https:') return;
  document.cookie = `${INSTALL_COOKIE}=${id}; Max-Age=${seconds}; Secure; SameSite=Strict; Path=/`;
}

export function savedSessionId() {
  try {
    const local = globalThis.localStorage.getItem(SESSION_KEY);
    const value = local ?? (instaladaAhora() ? installSelector() : null);
    return SESSION_ID.test(value) ? value : null;
  } catch { return undefined; }
}

export function rememberSession(id, expiresAt) {
  try {
    globalThis.localStorage.setItem(SESSION_KEY, id);
    if (!instaladaAhora()) setInstallSelector(id, Math.floor((expiresAt - Date.now()) / 1000));
    else if (installSelector() === id) setInstallSelector('', 0);
  } catch { /* A browser can block persistence and still allow this tab to sign in. */ }
}

export function forgetSession(id) {
  if (!id || savedSessionId() !== id) return;
  try {
    globalThis.localStorage.removeItem(SESSION_KEY);
    if (installSelector() === id) setInstallSelector('', 0);
  } catch { /* Storage may be disabled. */ }
}

export async function revokeSession(sessionId) {
  try {
    await fetch(`${SYNC_API.replace(/\/$/, '')}/auth/session`, {
      method: 'DELETE', headers: { Authorization: `Session ${sessionId}` }, credentials: 'include',
      redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', keepalive: true, signal: AbortSignal.timeout(12000),
    });
  } catch { /* An offline browser can still discard the local selector. */ }
}

export async function browserSignInUrl(verifier) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const url = new URL('./', location.href);
  url.search = '?conectar=1';
  url.hash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  return url.href;
}

export async function requestPairCode(credential, challenge, signal) {
  const response = await fetch(`${SYNC_API.replace(/\/$/, '')}/auth/pair`, {
    method: 'POST', headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
    credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    body: JSON.stringify({ challenge }), signal,
  });
  if (!response.ok) throw new Error();
  const grant = await response.json();
  if (!/^\d{6}$/.test(grant?.code) || !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt <= Date.now()) throw new Error();
  return grant;
}

export async function startSession(credential, signal) {
  const paired = !!credential?.verifier;
  const { sessionId, ...google } = paired
    ? await verifySession(credential, { signal, remember: true })
    : await verifyGoogleCredential(credential, { signal, remember: savedSessionId() !== undefined });
  if (!sessionId) return { credential, verified: google };
  try {
    const verified = await verifySession({ sessionId }, { signal });
    if (verified.user.id !== google.user.id) throw new Error('El servidor devolvió una cuenta inválida. Vuelve a iniciar sesión.');
    return { credential: { sessionId }, verified };
  } catch (error) {
    // A browser that blocks the cookie can still use the original Google
    // credential in memory, but only until Google's own expiry.
    if (error.code === 'auth_required' && !paired) return { credential, verified: google };
    void revokeSession(sessionId);
    if (error.code === 'auth_required') throw new Error('No se pudo guardar la sesión. Permite las cookies y vuelve a intentarlo.');
    throw error;
  }
}

export async function verifyGoogleCredential(credential, options = {}) {
  if (typeof credential !== 'string' || !credential || credential.length > 8192) throw new Error('Google no devolvió una credencial válida. Vuelve a iniciar sesión.');
  return verifySession(credential, options);
}

export async function verifySession(credential, { fetcher = globalThis.fetch, base = SYNC_API, signal = AbortSignal.timeout(12000), remember = false } = {}) {
  const { header, credentials } = remember && credential?.verifier
    ? { header: `Pair ${credential.verifier}.${credential.code}` } : authorization(credential);
  let response;
  try {
    response = await fetcher(`${base.replace(/\/$/, '')}/auth/${remember ? 'session' : 'me'}`, {
      method: remember ? 'POST' : 'GET', headers: { Authorization: header },
      cache: 'no-store',
      credentials: remember ? 'include' : credentials,
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal,
    });
  } catch { throw new Error('No pudimos comprobar tu sesión. Revisa tu conexión.'); }
  if (response.status === 401 && credential?.verifier) throw new Error('Código incorrecto o vencido. Compruébalo o pide otro en el navegador.');
  if (response.status === 401) throw new SyncError('Tu acceso con Google no es válido o ya venció. Vuelve a iniciar sesión.', 'auth_required');
  if (!response.ok) throw new Error('No pudimos verificar tu cuenta con el servidor. Vuelve a intentarlo.');
  let data;
  try { data = await response.json(); } catch { throw new Error('El servidor devolvió una respuesta inválida. Vuelve a intentarlo.'); }
  const maxLifetime = typeof credential === 'string' ? 7200000 : SESSION_LIFETIME + 60000;
  if (typeof data?.user?.id !== 'string' || !data.user.id || typeof data.user.name !== 'string'
    || typeof data.user.email !== 'string' || !data.user.email || !Number.isSafeInteger(data.expiresAt)
    || data.expiresAt <= Date.now() || data.expiresAt > Date.now() + maxLifetime
    || (remember && !SESSION_ID.test(data.sessionId))
    || !['pending', 'approved', 'rejected'].includes(data.access?.status) || typeof data.access?.isAdmin !== 'boolean') {
    throw new Error('El servidor devolvió una cuenta inválida. Vuelve a iniciar sesión.');
  }
  return {
    user: { id: data.user.id, name: data.user.name, email: data.user.email }, expiresAt: data.expiresAt,
    access: { status: data.access.status, isAdmin: data.access.isAdmin },
    ...(remember ? { sessionId: data.sessionId } : {}),
  };
}
