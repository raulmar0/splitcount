import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SyncError, attachRemoteGroup, commitSharedGroup, createSharedGroup,
  fetchSharedGroup, isSharedMetadata, parseInvite, pollWhileVisible,
} from './sync.js';
import { applyChanges, canonicalizeGroup, diffGroups } from './sync-protocol.js';
import { validateState } from './domain.js';
import { assertSharedGroupCapacity } from './group-limits.js';
import { selfMemberId } from './groups.js';

const INVALID_SHARING = 'Este grupo tiene datos de sincronización inválidos. Conservamos tu copia local.';
const OFFLINE = 'Sin conexión. Conservamos la última copia del grupo.';
const isOffline = () => globalThis.navigator?.onLine === false;
const hasSharing = group => !!group && Object.hasOwn(group, '_shared');
const validSharing = group => isSharedMetadata(group?._shared) && group._shared.id === group.id;
const messageOf = error => error instanceof Error && error.message
  ? error.message : 'No se pudo sincronizar el grupo. Vuelve a intentarlo.';
const failureStatus = error => isOffline() || error?.code === 'network' ? 'offline' : 'error';

export default function useGroupSync({ state, setState, onJoined, onPreview, enabled = true, signal, registerShared, disabledReason }) {
  const access = useRef({ enabled, signal, registerShared, disabledReason });
  access.current = { enabled, signal, registerShared, disabledReason };
  const sameAccess = scope => access.current.enabled && access.current.signal === scope.signal && !scope.signal?.aborted;
  const requireAccess = (scope = access.current) => { if (!sameAccess(scope)) throw new SyncError(scope.disabledReason?.message || 'Vuelve a iniciar sesión para guardar en tu cuenta. Tu borrador se conserva.', scope.disabledReason?.code || 'auth_required'); };
  const stateRef = useRef(state);
  stateRef.current = state;
  // An open link is a live ledger, but never part of storage, backups or the account directory.
  const [preview, setPreview] = useState(null);
  const active = preview ?? state.groups.find(group => group.id === state.activeGroupId);
  const activeRef = useRef(active);
  activeRef.current = active;
  const callbacks = useRef(null);
  callbacks.current = { onJoined, onPreview };
  const pendingSet = useRef(new Set());
  const pendingAdmissions = useRef(new Map());
  const pollingSet = useRef(new Set());
  const mounted = useRef(true);
  const initialInviteHandled = useRef(false);
  const lastInvite = useRef(null);
  const joinAttempt = useRef(0);
  const [groupResults, setGroupResults] = useState({});
  const [joinState, setJoinState] = useState(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const report = useCallback((id, status, error = '') => {
    if (mounted.current) setGroupResults(previous => {
      const last = previous[id];
      if (last?.status === status && last.error === error) return previous;
      return { ...previous, [id]: { status, error } };
    });
  }, []);

  // Validate every response, and preserve the viewer chosen on this device.
  // The checks inside the updater also cover edits queued since the request began.
  const cacheEnvelope = useCallback((id, envelope, capability, scope = access.current, lastPaidBy) => {
    const stored = stateRef.current.groups.find(group => group.id === id);
    const cached = stored ?? (activeRef.current?.id === id ? activeRef.current : null);
    const remote = attachRemoteGroup(cached, envelope, capability);
    if (!mounted.current || !sameAccess(scope)) return remote;
    const update = current => {
      if (!sameAccess(scope) || current?.id !== id || !validSharing(current)
        || current._shared.token !== capability.token
        || current._shared.revision >= remote._shared.revision) return current;
      return attachRemoteGroup(lastPaidBy ? { ...current, _lastPaidBy: lastPaidBy } : current, envelope, capability);
    };
    if (stored) setState(previous => ({ ...previous, groups: previous.groups.map(update) }));
    else setPreview(update);
    return validSharing(cached) && cached._shared.token === capability.token
      && cached._shared.revision > remote._shared.revision ? cached : remote;
  }, [setState]);

  const poll = useCallback(async (id = activeRef.current?.id) => {
    const group = activeRef.current;
    if (group?.id !== id) return;
    if (!access.current.enabled || !hasSharing(group) || pendingSet.current.has(id) || pollingSet.current.has(id)) return;
    if (!validSharing(group)) { report(id, 'error', INVALID_SHARING); return; }
    if (isOffline()) { report(id, 'offline', OFFLINE); return; }
    const capability = group._shared;
    const scope = access.current;
    pollingSet.current.add(id);
    try {
      const envelope = await fetchSharedGroup(capability, { signal: scope.signal, known: capability.revision });
      if (!mounted.current || !sameAccess(scope) || pendingSet.current.has(id)) return;
      const current = activeRef.current;
      if (current?.id !== id || !validSharing(current) || current._shared.token !== capability.token) return;
      // A response that began before a save must never rewind the cache.
      if (envelope?.revision > current._shared.revision) cacheEnvelope(id, envelope, capability, scope);
      report(id, 'synced');
    } catch (error) {
      const current = activeRef.current;
      if (sameAccess(scope) && current?.id === id && !pendingSet.current.has(id) && validSharing(current)
        && current._shared.token === capability.token) report(id, failureStatus(error), messageOf(error));
    } finally {
      pollingSet.current.delete(id);
    }
  }, [cacheEnvelope, report]);

  const finishInvite = useCallback(remote => {
    setPreview(null);
    const invitation = parseInvite(globalThis.location?.hash);
    if (invitation?.id === remote.id && invitation.token === remote._shared.token) {
      globalThis.history?.replaceState(globalThis.history.state, '', `${globalThis.location.pathname}${globalThis.location.search}`);
    }
    setState(previous => ({ ...previous, activeGroupId: remote.id }));
    callbacks.current.onJoined?.(remote);
  }, [setState]);

  const openInvite = useCallback(async (capability = lastInvite.current) => {
    const attempt = ++joinAttempt.current;
    lastInvite.current = capability;
    const scope = access.current;
    setPreview(null);
    setJoinState({ loading: true, error: '' });
    try {
      requireAccess(scope);
      const envelope = await fetchSharedGroup(capability, { signal: scope.signal });
      if (!mounted.current || attempt !== joinAttempt.current) return;
      requireAccess(scope);
      const existing = stateRef.current.groups.find(group => group.id === capability.id);
      if (existing) {
        if (existing._shared?.token !== capability.token) throw new SyncError(INVALID_SHARING);
        finishInvite(cacheEnvelope(capability.id, envelope, capability, scope));
      } else {
        setPreview(attachRemoteGroup(null, envelope, capability));
        callbacks.current.onPreview?.();
      }
      report(capability.id, 'synced');
      setJoinState(null);
    } catch (error) {
      if (mounted.current && attempt === joinAttempt.current) {
        setJoinState({ loading: false, error: messageOf(error) });
      }
    }
  }, [cacheEnvelope, finishInvite, report]);

  // The account directory can finish loading after the invitation itself.
  useEffect(() => {
    if (!preview) return;
    const stored = state.groups.find(group => group.id === preview.id && group._shared?.token === preview._shared.token);
    if (stored) {
      if (preview._shared.revision > stored._shared.revision) {
        cacheEnvelope(preview.id, { group: preview, revision: preview._shared.revision }, preview._shared);
      }
      finishInvite(stored);
    }
  }, [preview, state.groups, cacheEnvelope, finishInvite]);

  async function joinGroup() {
    const scope = access.current;
    requireAccess(scope);
    if (scope.registerShared) {
      await scope.registerShared(preview);
    } else {
      assertSharedGroupCapacity(stateRef.current.groups, [...pendingAdmissions.current.values(), preview.id]);
      setState(previous => previous.groups.some(group => group.id === preview.id) ? previous
        : { ...previous, activeGroupId: preview.id, groups: [...previous.groups, preview] });
    }
  }

  useEffect(() => {
    const handleInvite = () => {
      const hash = globalThis.location?.hash ?? '';
      const capability = parseInvite(hash);
      if (capability) void openInvite(capability);
      else {
        joinAttempt.current += 1;
        lastInvite.current = null;
        setPreview(null);
        setJoinState(hash.startsWith('#grupo=') ? { loading: false, error: 'El enlace del grupo no es válido. Pide que te lo compartan de nuevo.' } : null);
      }
    };
    if (!initialInviteHandled.current) {
      initialInviteHandled.current = true;
      handleInvite();
    }
    globalThis.addEventListener?.('hashchange', handleInvite);
    return () => globalThis.removeEventListener?.('hashchange', handleInvite);
  }, [openInvite]);

  const activeId = active?.id;
  const activeToken = validSharing(active) ? active._shared.token : null;
  useEffect(() => {
    if (!activeToken || !enabled) return undefined;
    const stopPolling = pollWhileVisible(() => poll(activeId), 3000);
    const offline = () => { if (!pendingSet.current.has(activeId)) report(activeId, 'offline', OFFLINE); };
    globalThis.addEventListener?.('offline', offline);
    return () => {
      stopPolling();
      globalThis.removeEventListener?.('offline', offline);
    };
  }, [activeId, activeToken, enabled, poll, report]);

  const saveGroup = useCallback(async (after, before) => {
    const scope = access.current;
    const baseline = before ?? stateRef.current.groups.find(group => group.id === after.id);
    if (!baseline) throw new SyncError('Este grupo ya no está disponible.');
    if (pendingSet.current.has(baseline.id)) throw new SyncError('Espera a que termine de guardarse el cambio anterior.');
    if (!hasSharing(baseline)) {
      const current = stateRef.current.groups.find(group => group.id === baseline.id);
      if (!current) throw new SyncError('Este grupo ya no está disponible.');
      // Another tab may have saved this group while the form was open.
      if (current !== baseline && after.id === baseline.id) after = {
        ...current, ...applyChanges(current, diffGroups(baseline, after)),
        ...(after._lastPaidBy && { _lastPaidBy: after._lastPaidBy }),
      };
      if (after.id !== baseline.id || !validateState({ version: 1, activeGroupId: after.id, groups: [after] })) {
        throw new SyncError('El cambio no es válido para este grupo. Comprueba los integrantes y vuelve a intentarlo.', 'invalid_group');
      }
      setState(previous => ({ ...previous, groups: previous.groups.map(group => group.id === baseline.id ? after : group) }));
      return after;
    }
    requireAccess(scope);
    if (!validSharing(baseline)) throw new SyncError(INVALID_SHARING, 'access');
    pendingSet.current.add(baseline.id);
    report(baseline.id, 'pending');
    try {
      const saved = await commitSharedGroup(baseline, after, { signal: scope.signal });
      requireAccess(scope);
      const remote = cacheEnvelope(baseline.id, { group: saved, revision: saved._shared.revision }, baseline._shared, scope, after._lastPaidBy);
      report(baseline.id, 'synced');
      return remote;
    } catch (error) {
      if (sameAccess(scope) && error instanceof SyncError && error.code === 'conflict' && error.latest) {
        // Keep the form's draft open while the rest of the app gets the latest data.
        try { cacheEnvelope(baseline.id, error.latest, baseline._shared, scope); } catch { /* Retain the valid cache. */ }
      }
      report(baseline.id, failureStatus(error), messageOf(error));
      throw error;
    } finally {
      pendingSet.current.delete(baseline.id);
    }
  }, [cacheEnvelope, report, setState]);

  const shareGroup = useCallback(async before => {
    const scope = access.current;
    requireAccess(scope);
    if (hasSharing(before)) {
      if (!validSharing(before)) throw new SyncError(INVALID_SHARING, 'access');
      return before;
    }
    if (pendingSet.current.has(before.id)) throw new SyncError('El grupo ya se está compartiendo.');
    if (!scope.registerShared) assertSharedGroupCapacity(stateRef.current.groups, [...pendingAdmissions.current.values(), before.id]);
    const snapshot = JSON.stringify(canonicalizeGroup(before));
    const unchanged = current => {
      if (!current || hasSharing(current)) return false;
      try { return JSON.stringify(canonicalizeGroup(current)) === snapshot; } catch { return false; }
    };
    const changedError = () => new SyncError('El grupo cambió mientras se preparaba el enlace. Conservamos tu versión local; vuelve a compartirla.', 'local_changed');
    if (!unchanged(stateRef.current.groups.find(group => group.id === before.id))) throw changedError();
    pendingSet.current.add(before.id);
    const admission = Symbol('share');
    if (!scope.registerShared) pendingAdmissions.current.set(admission, before.id);
    report(before.id, 'pending');
    try {
      const remote = await createSharedGroup({ ...before, _selfId: selfMemberId(before) }, { signal: scope.signal });
      requireAccess(scope);
      if (!unchanged(stateRef.current.groups.find(group => group.id === before.id))) throw changedError();
      if (mounted.current) setState(previous => {
        // An import queued after the response check must also retain its data.
        if (!sameAccess(scope) || !unchanged(previous.groups.find(group => group.id === before.id))) return previous;
        return {
          ...previous,
          activeGroupId: remote.id,
          groups: previous.groups.map(group => group.id === before.id ? remote : group),
        };
      });
      report(remote.id, 'synced');
      report(before.id, 'local');
      return remote;
    } catch (error) {
      report(before.id, failureStatus(error), messageOf(error));
      throw error;
    } finally {
      pendingSet.current.delete(before.id);
      pendingAdmissions.current.delete(admission);
    }
  }, [report, setState]);

  const retrySync = useCallback(() => poll(), [poll]);
  const dismissJoin = useCallback(() => {
    joinAttempt.current += 1;
    setPreview(null);
    setJoinState(null);
  }, []);
  const result = groupResults[activeId];
  const invalid = hasSharing(active) && !validSharing(active);
  const status = !enabled ? 'error' : invalid ? 'error' : pendingSet.current.has(activeId) ? 'pending'
    : !hasSharing(active) ? (result?.status === 'error' || result?.status === 'offline' ? result.status : 'local')
      : isOffline() ? 'offline' : result?.status ?? 'pending';
  const error = !enabled ? disabledReason?.message || 'Vuelve a iniciar sesión para sincronizar. Tu copia se conserva.' : invalid ? INVALID_SHARING : status === 'offline' ? result?.error || OFFLINE : result?.error || '';

  return { status, error, joinState, openInvite, preview, joinGroup, retrySync, saveGroup, shareGroup, dismissJoin };
}
