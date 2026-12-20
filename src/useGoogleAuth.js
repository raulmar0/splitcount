import { useCallback, useEffect, useRef, useState } from 'react';
import { GOOGLE_CLIENT_ID } from './google-config.js';
import { forgetSession, revokeSession, savedSessionId, SESSION_KEY, startSession, verifySession } from './google-auth.js';
import { accountRequest, isAccountApiPath } from './account-sync.js';
import { clearAccountCache } from './workspace-storage.js';
import { SyncError } from './sync.js';

function requireAccess(access, path) {
  if (path.startsWith('/admin/')) {
    if (access.status !== 'approved' || !access.isAdmin) throw new SyncError('Esta acción requiere una cuenta administradora aprobada.', 'forbidden');
  } else if (access.status !== 'approved') {
    throw new SyncError(access.status === 'rejected'
      ? 'Tu acceso para compartir grupos fue rechazado. Tus grupos locales se conservan.'
      : 'Tu cuenta espera aprobación para recuperar grupos con Google. Puedes seguir en modo invitado con 1 grupo compartido y grupos locales ilimitados.', `account_${access.status}`);
  }
}

export default function useGoogleAuth() {
  const [restore, setRestore] = useState(() => savedSessionId() ? 'checking' : null);
  const [session, setSession] = useState(null);
  const [account, setAccount] = useState(null);
  const [access, setAccess] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const pending = useRef(null);
  const initialized = useRef(null);
  const identity = useRef(null);
  const currentAccount = useRef(null);

  useEffect(() => () => { sequence.current++; pending.current?.abort(); identity.current?.controller.abort(); identity.current = null; }, []);

  const expire = useCallback((message = 'Tu sesión venció. Vuelve a iniciar sesión con Google.') => {
    forgetSession(identity.current?.credential.sessionId);
    identity.current?.controller.abort();
    identity.current = null;
    setRestore(null);
    setSession(null); setBusy(false); setError(message);
  }, []);

  const clearAccount = useCallback(() => {
    sequence.current++;
    pending.current?.abort();
    expire('');
    if (currentAccount.current) clearAccountCache(currentAccount.current.id);
    currentAccount.current = null;
    setAccount(null);
    setAccess(null);
    globalThis.google?.accounts?.id?.disableAutoSelect();
  }, [expire]);

  const signOut = useCallback(() => {
    const id = identity.current?.credential.sessionId ?? (restore ? savedSessionId() : null);
    if (id) {
      forgetSession(id);
      void revokeSession(id);
    }
    clearAccount();
  }, [clearAccount, restore]);

  const signIn = useCallback(async (input, restoring = false) => {
    const attempt = ++sequence.current;
    pending.current?.abort();
    identity.current?.controller.abort();
    identity.current = null;
    const controller = new AbortController();
    pending.current = controller;
    setSession(null); setBusy(true); setError('');
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]);
    const previous = savedSessionId();
    try {
      const { credential, verified } = restoring
        ? { credential: input, verified: await verifySession(input, { signal }) }
        : await startSession(input, signal);
      const wrongAccount = currentAccount.current && currentAccount.current.id !== verified.user.id;
      if (sequence.current !== attempt || wrongAccount) {
        if (!restoring && credential.sessionId) void revokeSession(credential.sessionId);
        if (wrongAccount) throw new Error('Entra con la misma cuenta para conservar este espacio. Para cambiar de cuenta, cierra sesión primero.');
        return;
      }
      if (restoring && savedSessionId() !== credential.sessionId) { setRestore(null); return; }
      if (!restoring) {
        if (previous && previous === savedSessionId()) {
          forgetSession(previous);
          void revokeSession(previous);
        }
        if (credential.sessionId) {
          try { globalThis.localStorage.setItem(SESSION_KEY, credential.sessionId); } catch { /* Session stays in this tab. */ }
        }
      }
      identity.current = { credential, expiresAt: verified.expiresAt, access: verified.access, controller: new AbortController() };
      currentAccount.current = verified.user;
      setRestore(null);
      setAccount(verified.user);
      setAccess(verified.access);
      setSession(verified);
    } catch (error) {
      if (sequence.current !== attempt) return;
      if (restoring) {
        if (error.code === 'auth_required') forgetSession(input.sessionId);
        setRestore(error.code === 'auth_required' ? null : 'unavailable');
      } else setError(error.message);
    } finally {
      if (sequence.current === attempt) { setBusy(false); pending.current = null; }
    }
  }, []);

  useEffect(() => {
    if (restore === 'checking') {
      const sessionId = savedSessionId();
      if (sessionId) void signIn({ sessionId }, true);
      else setRestore(null);
    }
    if (restore !== 'unavailable') return;
    const retry = () => setRestore('checking');
    globalThis.addEventListener('online', retry);
    return () => globalThis.removeEventListener('online', retry);
  }, [restore, signIn]);

  useEffect(() => {
    const changed = event => {
      if (event.key !== SESSION_KEY && event.key !== null) return;
      const id = identity.current?.credential.sessionId;
      if (id && savedSessionId() !== id) clearAccount();
      else if (restore === 'checking' || restore === 'unavailable') {
        sequence.current++;
        pending.current?.abort();
        setBusy(false);
        setRestore(null);
      }
    };
    globalThis.addEventListener('storage', changed);
    return () => globalThis.removeEventListener('storage', changed);
  }, [restore, clearAccount]);

  const cancelSignIn = useCallback(() => {
    sequence.current++;
    pending.current?.abort();
    expire('');
  }, [expire]);

  const refreshAccess = useCallback(async () => {
    const active = identity.current;
    if (!active || Date.now() >= active.expiresAt) {
      expire();
      throw new SyncError('Vuelve a iniciar sesión para comprobar tu acceso.', 'auth_required');
    }
    const attempt = ++sequence.current;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError('');
    try {
      const verified = await verifySession(active.credential, { signal: AbortSignal.any([controller.signal, active.controller.signal, AbortSignal.timeout(12000)]) });
      if (sequence.current !== attempt || identity.current !== active) throw new SyncError('La sesión cambió. La solicitud se descartó.', 'auth_required');
      if (verified.user.id !== currentAccount.current?.id) throw new Error('Entra con la misma cuenta para conservar este espacio. Para cambiar de cuenta, cierra sesión primero.');
      active.expiresAt = verified.expiresAt;
      active.access = verified.access;
      setAccount(verified.user);
      setAccess(verified.access);
      setSession(verified);
      return verified;
    } catch (error) {
      if (sequence.current === attempt && identity.current === active && error.code === 'auth_required') expire(error.message);
      throw error;
    } finally {
      if (sequence.current === attempt) { setBusy(false); pending.current = null; }
    }
  }, [expire]);

  const request = useCallback(async (path, options = {}) => {
    const active = identity.current;
    if (!active || Date.now() >= active.expiresAt) {
      expire();
      throw new SyncError('Vuelve a iniciar sesión para sincronizar tus grupos.', 'auth_required');
    }
    if (!isAccountApiPath(path)) throw new SyncError('La ruta de tu cuenta no es válida.', 'invalid_request');
    requireAccess(active.access, path);
    const requestedAccess = active.access;
    try {
      const result = await accountRequest(active.credential, path, {
        method: options.method, body: options.body,
        signal: options.signal ? AbortSignal.any([options.signal, active.controller.signal]) : active.controller.signal,
      });
      if (identity.current !== active) throw new SyncError('La sesión cambió. La solicitud se descartó.', 'auth_required');
      if (Date.now() >= active.expiresAt) throw new SyncError('Tu sesión venció. Vuelve a iniciar sesión para sincronizar.', 'auth_required');
      requireAccess(active.access, path);
      return result;
    } catch (error) {
      if (identity.current === active && error.code === 'auth_required') expire(error.message);
      if (identity.current === active && active.access === requestedAccess && ['account_pending', 'account_rejected'].includes(error.code)) {
        const access = { status: error.code === 'account_pending' ? 'pending' : 'rejected', isAdmin: false };
        active.access = access;
        setAccess(access);
        setSession(previous => previous ? { ...previous, access } : previous);
      }
      throw error;
    }
  }, [expire]);

  const initialize = useCallback(sdk => {
    if (initialized.current === sdk) return;
    sdk.initialize({ client_id: GOOGLE_CLIENT_ID, ux_mode: 'popup', auto_select: false, callback: response => { void signIn(response?.credential); } });
    initialized.current = sdk;
  }, [signIn]);

  useEffect(() => {
    if (!session) return;
    let timer;
    const check = () => {
      clearTimeout(timer);
      const remaining = session.expiresAt - Date.now();
      if (remaining <= 0) expire();
      // Browser timers overflow above 2^31-1 ms, before a 30-day session ends.
      else timer = setTimeout(check, Math.min(remaining, 2147483647));
    };
    check();
    globalThis.addEventListener('focus', check);
    globalThis.document?.addEventListener('visibilitychange', check);
    return () => { clearTimeout(timer); globalThis.removeEventListener('focus', check); globalThis.document?.removeEventListener('visibilitychange', check); };
  }, [session, expire]);

  return { session, account, access, busy, error, initialize, signOut, cancelSignIn, refreshAccess, request, signal: identity.current?.controller.signal,
    restore, retryRestore: () => setRestore('checking'), useGuest: () => setRestore('guest'),
    remembered: !!identity.current?.credential.sessionId && savedSessionId() === identity.current.credential.sessionId };
}
