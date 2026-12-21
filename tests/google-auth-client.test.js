import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer from 'react-test-renderer';
import { createServer } from 'vite';
import { browserSignInUrl, loadGoogleIdentity, SESSION_KEY, verifyGoogleCredential } from '../src/google-auth.js';
import { browserLinks, forgetPairing, rememberPairing, signInRoute } from '../src/sign-in-flow.js';
import useGoogleAuth from '../src/useGoogleAuth.js';
import { GOOGLE_CLIENT_ID } from '../src/google-config.js';

const { act } = Renderer;
const globals = ['fetch', 'google', 'document', 'window', 'location', 'history', 'addEventListener', 'removeEventListener', 'IS_REACT_ACT_ENVIRONMENT', 'localStorage', 'sessionStorage'];
const originals = new Map(globals.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
const originalConsoleError = console.error;
const originalNow = Date.now;
const roots = [];
const profile = (access = { status: 'approved', isAdmin: false }) => ({ user: { id: 'google-user', name: 'Ana', email: 'ana@gmail.com' }, expiresAt: Date.now() + 3600000, access });

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  console.error = (...args) => { if (!String(args[0]).includes('react-test-renderer is deprecated')) originalConsoleError(...args); };
  const events = new EventTarget();
  globalThis.addEventListener = events.addEventListener.bind(events);
  globalThis.removeEventListener = events.removeEventListener.bind(events);
});

afterEach(async () => {
  await act(async () => { for (const root of roots.splice(0)) root.unmount(); });
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
  console.error = originalConsoleError;
  Date.now = originalNow;
});

function pairingTab() {
  const hash = `#grupo=${crypto.randomUUID()}.${'x'.repeat(43)}`;
  globalThis.location = new URL(`https://splitcount.example/app/?i=preview${hash}`);
  globalThis.history = { replaceState(state, _, path) { this.state = state; globalThis.location = new URL(path, location); } };
  const tab = new Map();
  globalThis.sessionStorage = { getItem: key => tab.get(key) ?? null, setItem: (k, v) => tab.set(k, v), removeItem: key => tab.delete(key) };
  return { verifier: crypto.randomUUID(), until: Date.now() + 600000, hash, saveInvite: true, route: { screen: 'groups', depth: 0 } };
}

test('iOS hands off only the public challenge to Safari or Chrome, not a same-scope new tab', async () => {
  const { verifier } = pairingTab();
  const url = await browserSignInUrl(verifier);
  assert.match(url, /^https:\/\/splitcount\.example\/app\/\?conectar=1#[0-9a-f]{64}$/);
  const links = browserLinks(url, 'ios');
  assert.equal(links.target, undefined);
  assert.equal(links.primary, 'x-safari-' + url);
  assert.equal(links.chrome, 'googlechromes:' + url.slice(6));
  assert.deepEqual(browserLinks(url, 'android'), { primary: url, target: '_blank' });
});

test('the Pages pairing button redirects in the same tab and returns the public challenge as state', async t => {
  const server = await createServer({
    configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false },
    optimizeDeps: { noDiscovery: true }, define: { 'import.meta.env.VITE_SYNC_API': JSON.stringify('/api') },
  });
  t.after(() => server.close());
  const { BrowserPairing } = await server.ssrLoadModule('/src/GoogleSignIn.jsx');
  const { verifier } = pairingTab();
  globalThis.location = new URL(await browserSignInUrl(verifier));
  const challenge = location.hash.slice(1);
  let config, button;
  globalThis.google = { accounts: { id: {
    initialize(options) { config = options; },
    renderButton(_, options) { button = options; },
  } } };
  globalThis.document = { createElement: () => ({}), head: { appendChild: script => script.onload() } };
  await act(async () => {
    roots.push(Renderer.create(React.createElement(BrowserPairing, { challenge }), {
      createNodeMock: () => ({ parentElement: { clientWidth: 340 }, replaceChildren() {} }),
    }));
  });
  assert.equal(config.ux_mode, 'redirect');
  assert.equal(config.login_uri, 'https://splitcount.example/auth/google');
  assert.equal(config.callback, undefined);
  assert.equal(button.state, challenge);
});

test('a handoff captured in the original tab restores the invitation for direct sign-in, never a code', async () => {
  for (const installed of [true, false]) {
    const pair = pairingTab();
    rememberPairing(pair);
    globalThis.location = new URL(await browserSignInUrl(pair.verifier));
    assert.deepEqual(await signInRoute(installed), { resume: { direct: true, saveInvite: true } });
    assert.equal(location.href, 'https://splitcount.example/app/' + pair.hash);
    assert.deepEqual(history.state.buenpar, pair.route);
    assert.deepEqual(await signInRoute(true), {}, 'the same request is not replayed on the next load');
  }
});

test('only a separate browser issues a code; a foreign or expired challenge never restores a private invitation', async () => {
  for (const expired of [true, false]) {
    const pair = pairingTab();
    if (expired) pair.until = Date.now() - 1;
    rememberPairing(pair);
    globalThis.location = new URL(await browserSignInUrl(expired ? pair.verifier : crypto.randomUUID()));
    assert.deepEqual(await signInRoute(false), { challenge: location.hash.slice(1) });
    rememberPairing(pair);
    assert.deepEqual(await signInRoute(true), {});
    assert.equal(location.href, 'https://splitcount.example/app/');
  }
});

test('app reload can resume code entry only for the original link and until dismissal', async () => {
  const pair = pairingTab();
  rememberPairing(pair);
  assert.deepEqual(await signInRoute(true), { resume: pair });
  rememberPairing(pair);
  forgetPairing();
  assert.deepEqual(await signInRoute(true), {});
  rememberPairing(pair);
  location.hash = pair.hash.replace(/x$/, 'y');
  assert.deepEqual(await signInRoute(true), {});
  location.hash = pair.hash;
  assert.deepEqual(await signInRoute(true), {});
});

test('sends credentials only in Authorization and trusts only the server profile', async () => {
  const expected = profile();
  const received = await verifyGoogleCredential('test-credential', {
    base: 'https://api.example/',
    fetcher: async (url, options) => {
      assert.equal(url, 'https://api.example/auth/me');
      assert.equal(url.includes('test-credential'), false);
      assert.equal(options.headers.Authorization, 'Bearer test-credential');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.referrerPolicy, 'no-referrer');
      return Response.json({ ...expected, unwanted: 'not returned' });
    },
  });
  assert.deepEqual(received, expected);
});

test('handles invalid credentials, rejected tokens, unavailable backend and network errors', async () => {
  for (const credential of [null, '', 'a'.repeat(8193)]) {
    await assert.rejects(verifyGoogleCredential(credential, { fetcher: () => assert.fail('must not send invalid input') }), /credencial válida/);
  }
  for (const [status, message] of [[401, /venció/], [403, /servidor/], [503, /servidor/]]) {
    await assert.rejects(verifyGoogleCredential('test', { fetcher: async () => new Response('', { status }) }), message);
  }
  await assert.rejects(verifyGoogleCredential('test', { fetcher: async () => { throw new Error('network'); } }), /conexión/);
  await assert.rejects(verifyGoogleCredential('test', { fetcher: async () => new Response('{') }), /respuesta inválida/);
  for (const data of [{}, { ...profile(), expiresAt: Date.now() - 1 }, { ...profile(), expiresAt: Date.now() + 86400000 }, { ...profile(), user: { name: 'Ana' } }]) {
    await assert.rejects(verifyGoogleCredential('test', { fetcher: async () => Response.json(data) }), /cuenta inválida/);
  }
});

test('verification fails closed when the server omits or malforms account approval', async () => {
  for (const access of [undefined, null, {}, { status: 'approved' }, { status: 'pending', isAdmin: 'false' }, { status: 'other', isAdmin: false }]) {
    await assert.rejects(verifyGoogleCredential('test', { fetcher: async () => Response.json({ ...profile(), access }) }), /cuenta inválida/);
  }
  for (const status of ['pending', 'rejected']) {
    const expected = profile({ status, isAdmin: false });
    assert.deepEqual(await verifyGoogleCredential('test', { fetcher: async () => Response.json(expected) }), expected);
  }
});

async function mount() {
  let auth, callback, initialized = 0, disabled = 0;
  const sdk = {
    initialize(options) {
      assert.equal(options.client_id, GOOGLE_CLIENT_ID);
      assert.equal(options.auto_select, false);
      assert.equal(options.use_fedcm_for_button, true);
      assert.equal(options.button_auto_select, false);
      initialized++; callback = options.callback;
    },
    disableAutoSelect() { disabled++; },
  };
  globalThis.google = { accounts: { id: sdk } };
  function Harness() { auth = useGoogleAuth(); return null; }
  await act(async () => { roots.push(Renderer.create(React.createElement(React.StrictMode, null, React.createElement(Harness)))); });
  auth.initialize(sdk);
  auth.initialize(sdk);
  assert.equal(initialized, 1);
  return { get auth() { return auth; }, signIn: () => callback({ credential: 'test-credential' }), get disabled() { return disabled; } };
}

function browserStorage(id) {
  const saved = new Map(id ? [[SESSION_KEY, id]] : []);
  globalThis.localStorage = {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
    removeItem: key => saved.delete(key),
  };
  return saved;
}

test('sign-in remembers only a selector after confirming the cookie; reload restores and logout revokes it', async () => {
  const saved = browserStorage();
  const sessionId = crypto.randomUUID();
  const google = profile();
  const device = { ...google, expiresAt: Date.now() + 30 * 86400000 };
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push([options.method, new URL(url).pathname, options.headers.Authorization, options.credentials]);
    if (options.method === 'POST') return Response.json({ ...google, sessionId });
    if (url.endsWith('/account/groups')) return Response.json({ revision: 0, groups: [] });
    return Response.json(device);
  };
  const app = await mount();
  assert.equal(calls.length, 0);
  await act(async () => app.signIn());
  assert.deepEqual(app.auth.session, device);
  assert.equal(app.auth.remembered, true);
  assert.deepEqual([...saved], [[SESSION_KEY, sessionId]]);
  assert.deepEqual(calls, [['POST', '/auth/session', 'Bearer test-credential', 'include'], ['GET', '/auth/me', `Session ${sessionId}`, 'include']]);
  await act(async () => roots.pop().unmount());
  Date.now = () => google.expiresAt + 1;
  const next = await mount();
  assert.deepEqual(next.auth.session, device);
  await next.auth.request('/account/groups');
  await act(async () => next.auth.signOut());
  assert.equal(saved.size, 0);
  assert.deepEqual(calls.slice(-2), [['GET', '/account/groups', `Session ${sessionId}`, 'include'], ['DELETE', '/auth/session', `Session ${sessionId}`, 'include']]);
  assert.equal(calls.filter(([method]) => method === 'POST').length, 1);
  const guest = await mount();
  assert.equal(guest.auth.account, null);
  assert.equal(calls.at(-1)[0], 'DELETE');
});

test('an installed app with separate storage verifies the inherited selector before remembering the account', async () => {
  globalThis.location = { protocol: 'https:' };
  globalThis.window = { navigator: { standalone: false } };
  globalThis.document = { cookie: '', documentElement: {}, addEventListener() {}, removeEventListener() {} };
  const sessionId = crypto.randomUUID();
  browserStorage(sessionId);
  const device = profile();
  globalThis.fetch = async (_, options) => {
    assert.equal(options.headers.Authorization, `Session ${sessionId}`);
    assert.equal(options.credentials, 'include');
    return Response.json(device);
  };
  await mount();
  const cookie = document.cookie;
  assert.match(cookie, new RegExp(`^__Host-splitcount-install=${sessionId}; Max-Age=3[56]\\d\\d; Secure; SameSite=Strict; Path=/$`));
  await act(async () => roots.pop().unmount());

  const installed = browserStorage();
  assert.equal((await mount()).auth.session, null, 'ordinary tabs cannot restore from this cookie alone');
  await act(async () => roots.pop().unmount());
  window.navigator.standalone = true;
  const check = Promise.withResolvers();
  globalThis.fetch = async (_, options) => {
    assert.equal(options.headers.Authorization, `Session ${sessionId}`);
    await check.promise;
    return Response.json(device);
  };
  const app = await mount();
  assert.equal(app.auth.restore, 'checking');
  assert.equal(app.auth.account, null);
  assert.equal(installed.size, 0);
  await act(async () => check.resolve());
  assert.deepEqual(app.auth.session, device);
  assert.equal(installed.get(SESSION_KEY), sessionId);
  assert.match(document.cookie, /Max-Age=0;/);
  await act(async () => roots.pop().unmount());

  document.cookie = cookie;
  const isolated = browserStorage();
  globalThis.fetch = async () => new Response(null, { status: 401 });
  const guest = await mount();
  assert.equal(guest.auth.account, null);
  assert.equal(guest.auth.restore, null);
  assert.equal(isolated.size, 0);
  assert.match(document.cookie, /Max-Age=0;/);
});

test('a blocked cookie keeps the short Google session without promising persistence', async () => {
  const saved = browserStorage();
  const google = profile();
  globalThis.fetch = async (_, options) => options.method === 'POST'
    ? Response.json({ ...google, sessionId: crypto.randomUUID() }) : new Response(null, { status: 401 });
  const app = await mount();
  await act(async () => app.signIn());
  assert.deepEqual(app.auth.session, google);
  assert.equal(app.auth.remembered, false);
  assert.equal(saved.size, 0);
});

test('connection failures allow retry without dropping a session; a confirmed rejection expires it', async () => {
  const id = crypto.randomUUID(), saved = browserStorage(id);
  globalThis.fetch = async () => { throw new Error('offline'); };
  const app = await mount();
  assert.equal(app.auth.restore, 'unavailable');
  assert.equal(app.auth.account, null);
  assert.equal(saved.get(SESSION_KEY), id);
  const pending = profile({ status: 'pending', isAdmin: false });
  globalThis.fetch = async () => Response.json(pending);
  await act(async () => app.auth.retryRestore());
  assert.deepEqual(app.auth.session, pending);
  globalThis.fetch = async () => new Response(null, { status: 503 });
  await act(async () => assert.rejects(app.auth.refreshAccess()));
  assert.deepEqual(app.auth.session, pending);
  globalThis.fetch = async () => new Response(null, { status: 401 });
  await act(async () => assert.rejects(app.auth.refreshAccess(), { code: 'auth_required' }));
  assert.equal(app.auth.session, null);
  assert.deepEqual(app.auth.account, pending.user);
  assert.equal(saved.size, 0);
});

test('an expired session on startup opens the guest workspace without retrying the saved session', async () => {
  const saved = browserStorage(crypto.randomUUID());
  globalThis.fetch = async () => new Response(null, { status: 401 });
  const app = await mount();
  assert.equal(app.auth.restore, null);
  assert.equal(app.auth.session, null);
  assert.equal(app.auth.account, null);
  assert.equal(saved.has(SESSION_KEY), false);
});

test('sign-out during startup cannot be undone by a delayed session response', async () => {
  const saved = browserStorage(crypto.randomUUID());
  const { promise, resolve } = Promise.withResolvers();
  globalThis.fetch = async (_, options) => options.method === 'GET' ? promise : Response.json({ ok: true });
  const app = await mount();
  assert.equal(app.auth.restore, 'checking');
  assert.equal(app.auth.account, null);
  await act(async () => app.auth.signOut());
  await act(async () => resolve(Response.json(profile())));
  assert.equal(saved.size, 0);
  assert.equal(app.auth.session, null);
  assert.equal(app.auth.account, null);
});

test('stores the verified profile only in memory and signs out without touching groups', async () => {
  const expected = profile();
  globalThis.localStorage = globalThis.sessionStorage = { setItem() { assert.fail('auth must not persist credentials or profiles'); } };
  globalThis.fetch = async () => Response.json(expected);
  const app = await mount();
  await act(async () => { app.signIn(); });
  assert.deepEqual(app.auth.session, expected);
  assert.equal(app.auth.busy, false);
  await act(async () => app.auth.signOut());
  assert.equal(app.auth.session, null);
  assert.equal(app.auth.account, null);
  assert.equal(app.disabled, 1);
});

test('sign-out aborts verification and ignores a late successful response', async () => {
  let resolve, signal;
  globalThis.fetch = (_, options) => { signal = options.signal; return new Promise(done => { resolve = done; }); };
  const app = await mount();
  await act(async () => { app.signIn(); });
  assert.equal(app.auth.busy, true);
  await act(async () => app.auth.signOut());
  assert.equal(signal.aborted, true);
  await act(async () => resolve(Response.json(profile())));
  assert.equal(app.auth.session, null);
  assert.equal(app.auth.busy, false);
  assert.equal(app.auth.error, '');
});

test('failed validation never shows a signed-in user', async () => {
  globalThis.fetch = async () => new Response('', { status: 401 });
  const app = await mount();
  await act(async () => { app.signIn(); });
  assert.equal(app.auth.session, null);
  assert.match(app.auth.error, /venció/);
  assert.equal(app.auth.busy, false);
});

test('focus after expiry retains account scope for drafts and asks for another sign-in', async () => {
  const events = new EventTarget();
  globalThis.addEventListener = events.addEventListener.bind(events);
  globalThis.removeEventListener = events.removeEventListener.bind(events);
  const expected = profile();
  globalThis.fetch = async () => Response.json(expected);
  const app = await mount();
  await act(async () => { app.signIn(); });
  Date.now = () => expected.expiresAt + 1;
  await act(async () => events.dispatchEvent(new Event('focus')));
  assert.equal(app.auth.session, null);
  assert.equal(app.auth.account.id, expected.user.id);
  assert.deepEqual(app.auth.access, expected.access);
  assert.match(app.auth.error, /sesión venció/);
});

test('pending and rejected sessions stay signed in but block account requests before any credential is sent', async () => {
  for (const status of ['pending', 'rejected']) {
    const expected = profile({ status, isAdmin: false });
    globalThis.fetch = async () => Response.json(expected);
    const app = await mount();
    await act(async () => { app.signIn(); });
    assert.deepEqual(app.auth.session, expected);
    assert.deepEqual(app.auth.access, expected.access);
    globalThis.fetch = () => assert.fail('unapproved accounts must not send requests');
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
      await assert.rejects(app.auth.request('/account/groups', { method }), { code: `account_${status}` });
    }
    await assert.rejects(app.auth.request('/admin/accounts'), { code: 'forbidden' });
    await act(async () => app.auth.signOut());
    assert.equal(app.auth.access, null);
  }
});

test('refreshing approval updates the same account and session signal without clearing local storage', async () => {
  let expected = profile({ status: 'pending', isAdmin: false });
  globalThis.localStorage = { removeItem() { assert.fail('approval refresh must keep the workspace'); }, setItem() { assert.fail('auth must not persist tokens'); } };
  globalThis.fetch = async url => {
    assert.ok(String(url).endsWith('/auth/me'));
    return Response.json(expected);
  };
  const app = await mount();
  await act(async () => { app.signIn(); });
  const signal = app.auth.signal;
  expected = profile();
  await act(async () => { assert.deepEqual(await app.auth.refreshAccess(), expected); });
  assert.equal(app.auth.account.id, 'google-user');
  assert.equal(app.auth.signal, signal);
  assert.equal(signal.aborted, false);
  assert.deepEqual(app.auth.access, { status: 'approved', isAdmin: false });
  globalThis.fetch = async () => Response.json({ revision: 0, groups: [] });
  assert.deepEqual(await app.auth.request('/account/groups'), { revision: 0, groups: [] });
});

test('a server approval rejection disables later requests while retaining the signed-in local workspace', async () => {
  globalThis.fetch = async () => Response.json(profile());
  const app = await mount();
  await act(async () => { app.signIn(); });
  const signal = app.auth.signal;
  let resolve;
  globalThis.fetch = async () => new Promise(done => { resolve = done; });
  const earlier = app.auth.request('/account/groups');
  const discarded = assert.rejects(earlier, { code: 'account_rejected' });
  globalThis.fetch = async () => Response.json({ error: 'account_rejected', message: 'Acceso rechazado.' }, { status: 403 });
  await act(async () => assert.rejects(app.auth.request('/account/groups'), { code: 'account_rejected' }));
  assert.equal(app.auth.account.id, 'google-user');
  assert.ok(app.auth.session);
  assert.equal(app.auth.signal, signal);
  assert.equal(app.auth.access.status, 'rejected');
  assert.equal(app.auth.session.access.status, 'rejected');
  await act(async () => { resolve(Response.json({ revision: 0, groups: [] })); await discarded; });
  globalThis.fetch = () => assert.fail('rejected account must stop cloud requests');
  await assert.rejects(app.auth.request('/account/groups'), { code: 'account_rejected' });
});

test('authenticated requests cannot override the API destination or credential transport', async () => {
  globalThis.fetch = async () => Response.json(profile({ status: 'approved', isAdmin: true }));
  const app = await mount();
  await act(async () => { app.signIn(); });
  globalThis.fetch = async (url, options) => {
    assert.ok(String(url).endsWith('/admin/push'));
    assert.equal(String(url).includes('evil.example'), false);
    assert.equal(options.headers.Authorization, 'Bearer test-credential');
    return Response.json({ ok: true });
  };
  assert.deepEqual(await app.auth.request('/admin/push', {
    base: 'https://evil.example', fetcher: () => assert.fail('untrusted transport'),
  }), { ok: true });
});

test('admin access comes only from approved server roles and expires before all account or admin requests', async () => {
  for (const access of [{ status: 'approved', isAdmin: false }, { status: 'approved', isAdmin: true }]) {
    const expected = { ...profile(access), user: { ...profile().user, email: 'raulhdz40@gmail.com' } };
    globalThis.fetch = async () => Response.json(expected);
    const app = await mount();
    await act(async () => { app.signIn(); });
    if (!access.isAdmin) {
      globalThis.fetch = () => assert.fail('an email address cannot authorize admin requests');
      await assert.rejects(app.auth.request('/admin/accounts'), { code: 'forbidden' });
    } else {
      globalThis.fetch = async () => Response.json({ accounts: [] });
      assert.deepEqual(await app.auth.request('/admin/accounts'), { accounts: [] });
    }
    Date.now = () => expected.expiresAt + 1;
    await act(async () => assert.rejects(app.auth.request('/account/groups'), { code: 'auth_required' }));
    await act(async () => assert.rejects(app.auth.request('/admin/accounts'), { code: 'auth_required' }));
    await act(async () => assert.rejects(app.auth.refreshAccess(), { code: 'auth_required' }));
    Date.now = originalNow;
    await act(async () => app.auth.signOut());
  }
});

test('authenticated requests are cancelled on logout and delayed data cannot cross sessions', async () => {
  globalThis.fetch = async () => Response.json(profile());
  const app = await mount();
  await act(async () => { app.signIn(); });
  let resolve, signal;
  globalThis.fetch = (_url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer test-credential');
    assert.equal(options.credentials, 'omit');
    signal = options.signal;
    return new Promise(done => { resolve = done; });
  };
  let request;
  await act(async () => { request = app.auth.request('/account/groups'); });
  const rejected = assert.rejects(request, { code: 'auth_required' });
  await act(async () => app.auth.signOut());
  assert.equal(signal.aborted, true);
  await act(async () => { resolve(Response.json({ revision: 0, groups: [] })); await rejected; });
  assert.equal(app.auth.account, null);
  assert.equal(app.auth.session, null);
});

test('reauthentication with another Google account cannot replace an open workspace', async () => {
  const expected = profile();
  globalThis.fetch = async () => Response.json(expected);
  const app = await mount();
  await act(async () => { app.signIn(); });
  globalThis.fetch = async () => Response.json({ ...expected, user: { ...expected.user, id: 'another-account' } });
  await act(async () => { app.signIn(); });
  assert.equal(app.auth.account.id, expected.user.id);
  assert.equal(app.auth.session, null);
  assert.match(app.auth.error, /misma cuenta/);
});

test('SDK loading is shared, handles errors/timeouts, and can retry without duplicate scripts', async t => {
  delete globalThis.google;
  const scripts = [];
  globalThis.document = {
    createElement(tag) { assert.equal(tag, 'script'); return { remove() { this.removed = true; } }; },
    head: { appendChild(script) { scripts.push(script); } },
  };
  const first = loadGoogleIdentity();
  assert.equal(loadGoogleIdentity(), first);
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, 'https://accounts.google.com/gsi/client?hl=es');
  scripts[0].onerror();
  await assert.rejects(first, /conectar con Google/);
  assert.equal(scripts[0].removed, true);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const timedOut = loadGoogleIdentity();
  t.mock.timers.tick(12001);
  assert.ok(!scripts[1].removed, 'slow connections get more than the original 12 seconds');
  t.mock.timers.tick(13000);
  await assert.rejects(timedOut, /tardando en responder/);
  assert.equal(scripts[1].removed, true);
  t.mock.timers.reset();
  const retry = loadGoogleIdentity();
  assert.equal(scripts.length, 3);
  const sdk = {};
  globalThis.google = { accounts: { id: sdk } };
  scripts[2].onload();
  assert.equal(await retry, sdk);
  assert.equal(await loadGoogleIdentity(), sdk);
});

test('SDK loading requests the selected language and reuses only a matching loaded locale', async () => {
  const { loadGoogleIdentity: load } = await import('../src/google-auth.js?locale-cache-test');
  delete globalThis.google;
  const scripts = [];
  globalThis.document = {
    createElement() { return { remove() { this.removed = true; } }; },
    head: { appendChild(script) { scripts.push(script); } },
  };
  const first = load('en');
  assert.equal(load('en'), first);
  assert.equal(scripts[0].src, 'https://accounts.google.com/gsi/client?hl=en');
  const englishSdk = { language: 'en' };
  globalThis.google = { accounts: { id: englishSdk } };
  scripts[0].onload();
  assert.equal(await first, englishSdk);
  assert.equal(await load('en'), englishSdk);
  assert.equal(scripts.length, 1);
  const french = load('fr');
  assert.equal(scripts.length, 2);
  assert.equal(scripts[0].removed, true);
  assert.equal(scripts[1].src, 'https://accounts.google.com/gsi/client?hl=fr');
  const frenchSdk = { language: 'fr' };
  globalThis.google.accounts.id = frenchSdk;
  scripts[1].onload();
  assert.equal(await french, frenchSdk);
});

test('rapid locale changes serialize SDK execution and a stale failure cannot discard the latest request', async () => {
  const { loadGoogleIdentity: load } = await import('../src/google-auth.js?locale-race-test');
  delete globalThis.google;
  const scripts = [];
  globalThis.document = {
    createElement() { return { remove() { this.removed = true; } }; },
    head: { appendChild(script) { scripts.push(script); } },
  };
  const french = load('fr');
  const italian = load('it');
  assert.equal(load('it'), italian);
  assert.equal(scripts.length, 1);
  scripts[0].onerror();
  await assert.rejects(french, /conectar con Google/);
  await Promise.resolve();
  assert.equal(scripts.length, 2);
  assert.equal(scripts[1].src, 'https://accounts.google.com/gsi/client?hl=it');
  assert.equal(load('it'), italian);
  const sdk = { language: 'it' };
  globalThis.google = { accounts: { id: sdk } };
  scripts[1].onload();
  assert.equal(await italian, sdk);
  assert.equal(await load('it'), sdk);
  assert.equal(scripts.filter(script => !script.removed).length, 1);
});
