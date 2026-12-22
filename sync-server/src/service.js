import { applyChanges, canonicalizeGroup, MAX_GROUP_BYTES, SyncConflictError, SyncValidationError } from '../../src/sync-protocol.js';
import { SESSION_ID, SESSION_LIFETIME } from '../../src/session.js';
import { authenticateGoogleRequest, GoogleAuthError } from './google-auth.js';
import { isAdminUser } from './access-store.js';
import { decodeCard, inviteResponse } from './invite.js';

const VERSION = '1.0.0';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const GROUP_PATH = new RegExp(`^/groups/(${UUID})(/preview)?$`);
const INVITE_PATH = new RegExp(`^/i/(${UUID})/(${UUID})(\\.jpg)?$`);
const HASH = /^[0-9a-f]{64}$/;

export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function errorResponse(error) {
  if (error instanceof HttpError || error instanceof GoogleAuthError) return json({ error: error.code, message: error.message }, error.status);
  if (error instanceof SyncValidationError) return json({ error: error.code, message: error.message }, 400);
  return json({ error: 'internal_error', message: 'No se pudo completar la solicitud.' }, 500);
}

function allowedOrigin(origin) {
  return origin === 'https://raulmar0.github.io' || origin === 'https://splitcount.raulmar.com' || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin);
}

function withCors(response, origin) {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store');
  headers.append('Vary', 'Origin');
  if (origin && allowedOrigin(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    headers.set('Access-Control-Max-Age', '86400');
  }
  return new Response(response.body, { status: response.status, headers });
}

function tokenFromRequest(request) {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') ?? '');
  if (!match) throw new HttpError(401, 'unauthorized', 'El enlace compartido no es válido.');
  return match[1];
}

function randomToken() {
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  if (!TOKEN.test(token)) throw new Error('Invalid generated token');
  return token;
}

export async function hashToken(token) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

export function sameHash(left, right) {
  if (typeof left !== 'string' || !HASH.test(left) || typeof right !== 'string' || !HASH.test(right)) return false;
  let difference = 0;
  for (let index = 0; index < 64; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

export async function readJson(request, maximumBytes = MAX_GROUP_BYTES) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) throw new HttpError(415, 'unsupported_media_type', 'Envía los datos como JSON.');
  const declaredLength = request.headers.get('Content-Length');
  if (declaredLength !== null && Number(declaredLength) > maximumBytes) throw new HttpError(413, 'payload_too_large', 'La solicitud supera el tamaño permitido.');
  if (!request.body) throw new HttpError(400, 'invalid_json', 'Faltan los datos de la solicitud.');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumBytes) {
        await reader.cancel();
        throw new HttpError(413, 'payload_too_large', 'La solicitud supera el tamaño permitido.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new HttpError(400, 'invalid_json', 'Los datos JSON no son válidos.'); }
}

/** Durable storage operations are serialized across every await, including auth. */
export class GroupStore {
  #tail = Promise.resolve();

  constructor(storage) { this.storage = storage; }

  fetch(request) {
    const result = this.#tail.then(() => this.#respond(request));
    // Keep serving the group even after an unexpected storage/request failure.
    this.#tail = result.then(() => undefined, () => undefined);
    return result;
  }

  async #respond(request) {
    try { return await this.#handle(request); }
    catch (error) { return errorResponse(error); }
  }

  async #handle(request) {
    const { pathname: path, searchParams } = new URL(request.url);
    if (request.method === 'POST' && path === '/initialize') {
      // This internal route is never exposed by the public Worker router.
      if (await this.storage.get('record')) throw new HttpError(409, 'already_exists', 'El grupo ya existe.');
      // The public request has already passed the strict 256 KiB cap. Allow
      // the small internal wrapper containing the token hash on top of it.
      const payload = await readJson(request, MAX_GROUP_BYTES + 256);
      const group = canonicalizeGroup(payload?.group);
      if (typeof payload?.tokenHash !== 'string' || !HASH.test(payload.tokenHash)) throw new HttpError(400, 'invalid_token', 'El enlace compartido no es válido.');
      await this.storage.put('record', { group, tokenHash: payload.tokenHash, revision: 1 });
      return json({ group, revision: 1 }, 201);
    }
    const invite = INVITE_PATH.exec(path);
    if (invite) {
      const card = await this.storage.get('preview');
      return inviteResponse(request, card?.key === invite[2] ? card : null, invite[3]);
    }
    const token = tokenFromRequest(request);
    const record = await this.storage.get('record');
    if (!record) throw new HttpError(404, 'not_found', 'No se encontró este grupo.');
    if (!sameHash(record.tokenHash, await hashToken(token))) throw new HttpError(401, 'unauthorized', 'El enlace compartido no es válido.');
    if (path.endsWith('/preview')) {
      const existing = await this.storage.get('preview');
      if (request.method === 'GET') return json({ key: existing?.key ?? null });
      const payload = await readJson(request);
      if (payload?.revision !== record.revision) throw new HttpError(409, 'stale_preview', 'El grupo ha cambiado.');
      const image = decodeCard(payload.image);
      if (!image) throw new HttpError(400, 'invalid_preview', 'La imagen no es válida.');
      if (existing) return json({ key: existing.key });
      const key = crypto.randomUUID();
      const { name, members } = record.group;
      await this.storage.put('preview', { key, image, name, names: members.map(member => member.name) });
      return json({ key });
    }
    if (request.method === 'GET') {
      // Clients poll every few seconds. Skip the ledger when they already have this revision.
      const current = searchParams.get('revision') === String(record.revision);
      return json({ ...(!current && { group: record.group }), revision: record.revision });
    }
    if (request.method !== 'PATCH') throw new HttpError(404, 'not_found', 'No se encontró esta ruta.');
    const payload = await readJson(request);
    let group;
    try { group = applyChanges(record.group, payload?.changes); }
    catch (error) {
      if (error instanceof SyncConflictError) return json({ error: 'conflict', message: error.message, group: record.group, revision: record.revision }, 409);
      throw error;
    }
    // Retire the old card before publishing changed names. Financial edits leave it intact.
    if (group.name !== record.group.name || group.members.length !== record.group.members.length
      || group.members.some((member, i) => member.name !== record.group.members[i].name)) {
      await this.storage.delete('preview');
    }
    const revision = record.revision + 1;
    await this.storage.put('record', { group, tokenHash: record.tokenHash, revision });
    return json({ group, revision });
  }
}

function accessRegistry(env) {
  if (!env.ACCESS?.idFromName || !env.ACCESS?.get) throw new HttpError(503, 'access_unavailable', 'No pudimos consultar el acceso de la cuenta. Vuelve a intentarlo.');
  return env.ACCESS.get(env.ACCESS.idFromName('access-registry'));
}

async function accountAccess(user, env, deviceHash) {
  const stub = accessRegistry(env);
  let response;
  try {
    response = await stub.fetch(new Request('https://internal/session', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user, deviceHash }),
    }));
  } catch { throw new HttpError(503, 'access_unavailable', 'No pudimos consultar el acceso de la cuenta. Vuelve a intentarlo.'); }
  if (!response.ok) throw new HttpError(503, 'access_unavailable', 'No pudimos consultar el acceso de la cuenta. Vuelve a intentarlo.');
  const access = await response.json();
  if (!['pending', 'approved', 'rejected'].includes(access?.status) || typeof access.isAdmin !== 'boolean') throw new HttpError(503, 'access_unavailable', 'No pudimos consultar el acceso de la cuenta. Vuelve a intentarlo.');
  return access;
}

const deviceCookie = (sessionId, value = '') => `__Host-splitcount-${sessionId}=${value}; Path=/; Max-Age=${value ? SESSION_LIFETIME / 1000 : 0}; Secure; HttpOnly; SameSite=None; Partitioned`;
const sessionExpired = () => new HttpError(401, 'auth_required', 'Tu sesión venció. Vuelve a iniciar sesión con Google.');

async function deviceSession(request, env, revoke = false) {
  const origin = request.headers.get('Origin');
  const sessionId = request.headers.get('Authorization')?.match(/^Session (.+)$/)?.[1];
  if (!origin || !SESSION_ID.test(sessionId)) throw sessionExpired();
  const prefix = `__Host-splitcount-${sessionId}=`;
  const value = request.headers.get('Cookie')?.split(/;\s*/).find(c => c.startsWith(prefix))?.slice(prefix.length);
  const match = /^([^:]{1,3072}):([A-Za-z0-9_-]{43})$/.exec(value);
  if (!match) throw sessionExpired();
  let id;
  try { id = decodeURIComponent(match[1]); } catch { throw sessionExpired(); }
  const hash = await hashToken(`${origin}:${sessionId}:${value}`);
  const result = await accessRegistry(env).fetch(new Request('https://internal/device', {
    method: revoke ? 'DELETE' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, hash }),
  }));
  if (result.status === 401) throw sessionExpired();
  if (!result.ok) throw new HttpError(503, 'access_unavailable', 'No pudimos consultar el acceso de la cuenta. Vuelve a intentarlo.');
  if (revoke) {
    const response = json({ ok: true });
    response.headers.set('Set-Cookie', deviceCookie(sessionId));
    return response;
  }
  return result.json();
}

async function authenticate(request, env) {
  if (request.headers.get('Authorization')?.startsWith('Session ')) return deviceSession(request, env);
  return authenticateGoogleRequest(request, env.GOOGLE_CLIENT_ID);
}

async function pairing(env, payload) {
  const result = await accessRegistry(env).fetch(new Request('https://internal/pair', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }));
  if (result.status === 401) throw sessionExpired();
  if (!result.ok) throw new HttpError(503, 'access_unavailable', 'No pudimos comprobar tu sesión. Revisa tu conexión.');
  return result.json();
}

async function sessionIdentity(request, env, origin) {
  const authorization = request.headers.get('Authorization') ?? '';
  if (!authorization.startsWith('Pair ')) return authenticateGoogleRequest(request, env.GOOGLE_CLIENT_ID);
  const proof = /^Pair ([0-9a-f-]{36})\.(\d{6})$/.exec(authorization);
  if (!proof || !SESSION_ID.test(proof[1])) throw sessionExpired();
  const challenge = await hashToken(proof[1]);
  return pairing(env, { origin, challenge, codeHash: await hashToken(`${challenge}:${proof[2]}`) });
}

function withoutCredentials(request) {
  const forwarded = new Request(request);
  forwarded.headers.delete('Authorization');
  forwarded.headers.delete('Cookie');
  return forwarded;
}

export async function handleRequest(request, env) {
  const origin = request.headers.get('Origin');
  try {
    if (origin !== null && !allowedOrigin(origin)) throw new HttpError(403, 'origin_forbidden', 'Este origen no está permitido.');
    if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }), origin);
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/health') return withCors(json({ service: 'entre-sync', version: VERSION }), origin);
    if (path === '/auth/pair' && request.method === 'POST') {
      if (!origin) throw new HttpError(403, 'origin_forbidden', 'Este origen no está permitido.');
      const challenge = (await readJson(request, 256))?.challenge;
      if (typeof challenge !== 'string' || !HASH.test(challenge)) throw sessionExpired();
      const google = await authenticateGoogleRequest(request, env.GOOGLE_CLIENT_ID);
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
      const expiresAt = Math.min(google.expiresAt, Date.now() + 5 * 60000);
      await pairing(env, { origin, challenge, codeHash: await hashToken(`${challenge}:${code}`), user: google.user, expiresAt });
      return withCors(json({ code, expiresAt, email: google.user.email }), origin);
    }
    if (path === '/auth/session' && request.method === 'POST') {
      if (!origin) throw new HttpError(403, 'origin_forbidden', 'Este origen no está permitido.');
      const google = await sessionIdentity(request, env, origin);
      const sessionId = crypto.randomUUID();
      const value = `${encodeURIComponent(google.user.id)}:${randomToken()}`;
      const access = await accountAccess(google.user, env, await hashToken(`${origin}:${sessionId}:${value}`));
      // Until the browser proves it accepted the cookie, only the Google lifetime applies.
      const response = json({ ...google, access, sessionId });
      response.headers.set('Set-Cookie', deviceCookie(sessionId, value));
      return withCors(response, origin);
    }
    if (path === '/auth/session' && request.method === 'DELETE') return withCors(await deviceSession(request, env, true), origin);
    if (request.method === 'GET' && path === '/auth/me') {
      const session = await authenticate(request, env);
      return withCors(json({ ...session, access: session.access ?? await accountAccess(session.user, env) }), origin);
    }
    if (path === '/admin' || path.startsWith('/admin/')) {
      const { user, access } = await authenticate(request, env);
      if (!isAdminUser(user) || (access && !access.isAdmin)) throw new HttpError(403, 'admin_forbidden', 'Solo la cuenta administradora puede abrir este panel.');
      const stub = accessRegistry(env);
      if (request.method === 'PATCH' && path.startsWith('/admin/accounts/')) {
        let target;
        try { target = decodeURIComponent(path.slice('/admin/accounts/'.length)); }
        catch { throw new HttpError(400, 'invalid_access_request', 'Los datos de acceso no son válidos.'); }
        if (target === user.id) throw new HttpError(403, 'owner_protected', 'La cuenta administradora conserva su acceso.');
      }
      try { return withCors(await stub.fetch(withoutCredentials(request)), origin); }
      catch { throw new HttpError(503, 'access_unavailable', 'No pudimos consultar el panel de acceso. Vuelve a intentarlo.'); }
    }
    if (path === '/account/groups' || path.startsWith('/account/groups/')) {
      const { user, access: verified } = await authenticate(request, env);
      const access = verified ?? await accountAccess(user, env);
      if (access.status !== 'approved') throw new HttpError(403, `account_${access.status}`, access.status === 'pending' ? 'Tu cuenta está pendiente de aprobación.' : 'El acceso de esta cuenta fue rechazado.');
      const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName(user.id));
      return withCors(await stub.fetch(withoutCredentials(request)), origin);
    }
    if (request.method === 'POST' && path === '/groups') {
      const payload = await readJson(request);
      if (!payload?.group || typeof payload.group !== 'object' || Array.isArray(payload.group)) throw new SyncValidationError();
      const group = canonicalizeGroup({ ...payload.group, id: crypto.randomUUID() });
      const token = randomToken();
      const tokenHash = await hashToken(token);
      const stub = env.GROUPS.get(env.GROUPS.idFromName(group.id));
      const response = await stub.fetch(new Request('https://internal/initialize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ group, tokenHash }) }));
      if (response.status !== 201) return withCors(response, origin);
      const created = await response.json();
      return withCors(json({ ...created, token }, 201), origin);
    }
    const invite = INVITE_PATH.exec(path);
    if (invite && ['GET', 'HEAD'].includes(request.method)) {
      const stub = env.GROUPS.get(env.GROUPS.idFromName(invite[1]));
      return withCors(await stub.fetch(withoutCredentials(request)), origin);
    }
    const match = GROUP_PATH.exec(path);
    if (match && (request.method === 'GET' || request.method === (match[2] ? 'POST' : 'PATCH'))) {
      tokenFromRequest(request); // Reject malformed authorization before allocating an object.
      const stub = env.GROUPS.get(env.GROUPS.idFromName(match[1]));
      const forwarded = new Request(request);
      forwarded.headers.delete('Cookie');
      return withCors(await stub.fetch(forwarded), origin);
    }
    throw new HttpError(404, 'not_found', 'No se encontró esta ruta.');
  } catch (error) { return withCors(errorResponse(error), origin); }
}
