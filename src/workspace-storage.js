import { loadState, saveState, STORAGE_KEY, validateState } from './domain.js';
import { isAccountMetadata } from './account-sync.js';
import { attachRemoteGroup } from './sync.js';

export const accountStorageKey = id => `splitcount-account-v1:${id}`;
export const emptyState = () => ({ version: 1, activeGroupId: null, groups: [] });
const isLocal = group => group._shared === undefined && group._account === undefined;
const validAccountWorkspace = state => validateState(state)
  && (state.accountRevision === undefined || Number.isSafeInteger(state.accountRevision) && state.accountRevision >= 0)
  && state.groups.every(group => isLocal(group) || group._shared && isAccountMetadata(group._account));
export function asGuestWorkspace(state) {
  const { accountRevision, ...guest } = state;
  return { ...guest, groups: guest.groups.map(({ _account, ...group }) => group) };
}

function readWorkspace(accountId, storage) {
  if (!accountId) {
    const state = loadState(storage);
    return state && asGuestWorkspace(state);
  }
  try {
    const data = JSON.parse((storage ?? globalThis.localStorage).getItem(accountStorageKey(accountId)));
    if (validAccountWorkspace(data)) return data;
  } catch { /* An unavailable cache never replaces the remote account. */ }
  return null;
}

export const loadWorkspace = (accountId, storage) => readWorkspace(accountId, storage) ?? emptyState();

/** Take what another tab saved, or its next save would be lost under this tab's older copy. */
export function adoptWorkspace(current, saved) {
  const groups = saved.groups.map(group => {
    const mine = current.groups.find(item => item.id === group.id);
    return mine?._shared && mine._shared.token === group._shared?.token && mine._shared.revision > group._shared.revision
      ? attachRemoteGroup(group, { group: mine, revision: mine._shared.revision }, mine._shared) : group;
  });
  // Returning the same state skips a save, so two tabs never echo each other.
  if (JSON.stringify(groups) === JSON.stringify(current.groups)) return current;
  const activeGroupId = groups.some(group => group.id === current.activeGroupId) ? current.activeGroupId : saved.activeGroupId;
  return { ...saved, groups, activeGroupId };
}

export function watchWorkspace(accountId, onSaved) {
  const key = accountId ? accountStorageKey(accountId) : STORAGE_KEY;
  const changed = event => {
    // A cleared cache or data this version cannot read never replaces the open workspace.
    const saved = event.key === key && event.newValue !== null && readWorkspace(accountId);
    if (saved) onSaved(saved);
  };
  globalThis.addEventListener('storage', changed);
  return () => globalThis.removeEventListener('storage', changed);
}

export function saveWorkspace(state, accountId, storage) {
  if (!accountId) return saveState(state, storage);
  try {
    if (!validAccountWorkspace(state)) return false;
    (storage ?? globalThis.localStorage).setItem(accountStorageKey(accountId), JSON.stringify(state));
    return true;
  } catch { return false; }
}

export function missingGuestGroups(guestGroups, accountGroups) {
  const ids = new Set(accountGroups.map(group => group.id));
  // A local group gets a new ID when it goes online. Its original ID stays in sourceId.
  const sources = new Set(accountGroups.map(group => group._account?.sourceId));
  return guestGroups.filter(({ id }) => !ids.has(id) && !sources.has(`import:${id}`) && !sources.has(`create:${id}`));
}

const offerKey = accountId => `splitcount-guest-offer-v1:${accountId}`;

function offeredIds(accountId, storage) {
  try {
    const ids = JSON.parse((storage ?? globalThis.localStorage).getItem(offerKey(accountId)));
    return new Set(Array.isArray(ids) ? ids : []);
  } catch { return new Set(); }
}

export function guestImportOffer(accountId, accountGroups, storage) {
  const guests = loadWorkspace(null, storage).groups.filter(group => !group.isDemo);
  const seen = offeredIds(accountId, storage);
  return missingGuestGroups(guests, accountGroups).filter(group => !seen.has(group.id));
}

export function rememberGuestOffer(accountId, groups, storage) {
  try {
    const target = storage ?? globalThis.localStorage;
    const seen = offeredIds(accountId, target);
    for (const group of groups) seen.add(group.id);
    target.setItem(offerKey(accountId), JSON.stringify([...seen]));
  } catch { /* The groups are still available even if the prompt returns next time. */ }
}

export function clearAccountCache(accountId, storage) {
  try {
    const target = storage ?? globalThis.localStorage;
    const previous = loadWorkspace(accountId, target);
    const groups = previous.groups.filter(isLocal);
    if (!groups.length) target?.removeItem(accountStorageKey(accountId));
    else {
      const activeGroupId = groups.some(group => group.id === previous.activeGroupId) ? previous.activeGroupId : groups[0].id;
      target.setItem(accountStorageKey(accountId), JSON.stringify({ version: 1, activeGroupId, groups }));
    }
  } catch { /* Sign-out must still clear the in-memory workspace. */ }
}
