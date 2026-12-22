import test from 'node:test';
import assert from 'node:assert/strict';
import { adoptWorkspace, emptyState, loadWorkspace, saveWorkspace } from '../src/workspace-storage.js';
import { STORAGE_KEY } from '../src/domain.js';

const memory = initial => {
  const values = new Map(initial);
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};

test('a first-time guest starts with no mock groups or transactions', () => {
  assert.deepEqual(loadWorkspace(null, memory()), emptyState());
});

test('invalid or inaccessible guest storage starts empty', () => {
  assert.deepEqual(loadWorkspace(null, memory([[STORAGE_KEY, 'invalid json']])), emptyState());
  assert.deepEqual(loadWorkspace(null, { getItem() { throw new Error('blocked'); } }), emptyState());
});

test('existing guest groups and an intentionally empty workspace survive reload', () => {
  const storage = memory();
  const group = { id: 'real-trip', name: 'Nuestro viaje', emoji: 'grupo', currency: 'MXN', description: '', members: [{ id: 'you', name: 'Raúl' }, { id: 'ana', name: 'Ana' }], expenses: [], settlements: [] };
  const saved = { ...emptyState(), activeGroupId: group.id, groups: [group] };
  assert.equal(saveWorkspace(saved, null, storage), true);
  assert.deepEqual(loadWorkspace(null, storage), saved);
  assert.equal(saveWorkspace(emptyState(), null, storage), true);
  assert.deepEqual(loadWorkspace(null, storage), emptyState());
});

test('a tab adopts what another tab saved without changing its open group or rewinding a shared one', () => {
  const token = 'a'.repeat(43), sharedId = '11111111-1111-4111-8111-111111111111';
  const group = (id, name, extra) => ({ id, name, emoji: 'grupo', currency: 'MXN', description: '', members: [{ id: 'you', name: 'Raúl' }, { id: 'ana', name: 'Ana' }], expenses: [], settlements: [], ...extra });
  const shared = (name, revision, extra) => group(sharedId, name, { _shared: { id: sharedId, token, revision }, ...extra });
  const current = { ...emptyState(), activeGroupId: 'home', groups: [group('trip', 'Viaje'), group('home', 'Casa'), shared('Nuevo', 5)] };
  const saved = { ...emptyState(), activeGroupId: 'trip', groups: [group('trip', 'Viaje a Oaxaca'), group('home', 'Casa'), shared('Viejo', 4, { _archived: true })] };

  const adopted = adoptWorkspace(current, saved);
  assert.deepEqual(adopted.groups.map(item => item.name), ['Viaje a Oaxaca', 'Casa', 'Nuevo']);
  assert.equal(adopted.activeGroupId, 'home');
  assert.equal(adopted.groups[2]._shared.revision, 5);
  assert.equal(adopted.groups[2]._archived, true);

  // The same state means no save, so two tabs cannot keep answering each other.
  assert.equal(adoptWorkspace(adopted, { ...structuredClone(adopted), activeGroupId: 'trip' }), adopted);
  assert.equal(adoptWorkspace(current, { ...saved, groups: [saved.groups[0]] }).activeGroupId, 'trip');
});
