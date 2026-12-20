import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer from 'react-test-renderer';
import { createServer } from 'vite';

const { act } = Renderer;
let server, ExpenseForm;
const roots = [];
const group = { id: 'dinner', name: 'Dinner', currency: 'USD', members: [{ id: 'ana', name: 'Ana' }, { id: 'beto', name: 'Beto' }] };
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const originalError = console.error;
console.error = (...args) => { if (!String(args[0]).includes('react-test-renderer is deprecated')) originalError(...args); };
before(async () => {
  server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true } });
  ({ default: ExpenseForm } = await server.ssrLoadModule('/src/ExpenseForm.jsx'));
});
afterEach(async () => { await act(async () => { for (const root of roots.splice(0)) root.unmount(); }); });
after(async () => { await server?.close(); console.error = originalError; });

async function mount(expense, source = group) {
  let root;
  const saved = [];
  await act(async () => {
    root = Renderer.create(React.createElement(ExpenseForm, { group: source, expense, onSave: expense => saved.push(expense), onClose() {} }), {
      createNodeMock: () => ({ showModal() {}, close() {}, querySelector() { return null; }, focus() {}, addEventListener() {}, removeEventListener() {}, closest() { return null; } }),
    });
    roots.push(root);
  });
  const input = id => root.root.findAllByType('input').find(node => node.props.id === id);
  return { root, saved, text: () => JSON.stringify(root.toJSON()), change: async (id, value) => act(async () => input(id).props.onChange({ target: { value } })),
    exact: async () => act(async () => root.root.findAllByType('button').find(button => button.props.children === 'Importes exactos').props.onClick()),
    share: async (name, value) => act(async () => root.root.findByProps({ 'aria-label': `Parte de ${name} en USD` }).props.onChange({ target: { value } })),
    submit: async () => act(async () => root.root.findByType('form').props.onSubmit({ preventDefault() {} })),
  };
}

test('new expenses prefer the last payer on this device, then the most recent entry in the group', async () => {
  const expenses = [{ paidBy: 'ana' }, { paidBy: 'beto' }];
  for (const [fields, expected] of [
    [{ _shared: {}, expenses }, 'beto'],
    [{ expenses }, 'ana'],
    [{ expenses, _selfId: 'ana', _lastPaidBy: 'beto' }, 'beto'],
    [{ expenses, _lastPaidBy: 'removed' }, 'ana'],
  ]) {
    const app = await mount(undefined, { ...group, ...fields });
    await app.change('expense-title', 'Dinner');
    await app.change('expense-amount', '10');
    await app.submit();
    assert.equal(app.saved[0].paidBy, expected);
  }
});

test('blank, invalid and zero expense amounts render finite equal-share previews', async () => {
  const app = await mount();
  for (const amount of ['', 'nonsense', '0', '-1']) {
    await app.change('expense-amount', amount);
    assert.ok(!app.text().includes('NaN'), `preview for ${JSON.stringify(amount)}`);
    const previews = app.root.root.findAllByProps({ className: 'split-member ' }).map(member => member.children.at(-1).children.join(''));
    assert.equal(previews.length, group.members.length);
    assert.ok(previews.every(value => /0[.,]00$/.test(value)));
  }
});

test('an empty exact split does not claim that the total matches', async () => {
  const app = await mount();
  await app.exact();
  assert.equal(app.root.root.findAll(node => node.props.role === 'status').length, 0);
  await app.change('expense-amount', '10');
  const status = app.root.root.findByProps({ role: 'status' });
  assert.ok(!status.props.className.includes('positive'));
  assert.match(status.props.children, /Faltan por repartir/);
});

test('an exact split distinguishes missing and invalid shares from an explicit zero', async () => {
  const app = await mount();
  await app.change('expense-title', 'Dinner');
  await app.change('expense-amount', '10');
  await app.exact();
  await app.share('Ana', '10');
  for (const value of ['', 'abc', '0.001']) {
    await app.share('Beto', value);
    assert.doesNotMatch(app.text(), /El reparto suma el total/);
    await app.submit();
    assert.equal(app.saved.length, 0);
    assert.match(app.root.root.findByProps({ role: 'alert' }).props.children, /Beto/);
  }
  await app.share('Beto', '0');
  assert.match(app.text(), /El reparto suma el total/);
  await app.submit();
  assert.deepEqual(app.saved[0].shares, { ana: 1000, beto: 0 });
});

test('editing an equal split starts exact amounts from the new total and keeps manual changes', async () => {
  const app = await mount({ id: 'meal', title: 'Dinner', amount: 800, paidBy: 'ana', participants: ['ana', 'beto'],
    splitMode: 'equal', shares: { ana: 400, beto: 400 }, date: '2026-12-01', category: 'food', note: '' });
  await app.change('expense-amount', '10.01');
  await app.exact();
  assert.equal(app.root.root.findByProps({ 'aria-label': 'Parte de Ana en USD' }).props.value, '5.01');
  assert.equal(app.root.root.findByProps({ 'aria-label': 'Parte de Beto en USD' }).props.value, '5.00');
  await app.share('Ana', '6');
  await app.share('Beto', '4.01');
  await act(async () => app.root.root.findAllByType('button').find(button => button.props.children === 'Por igual').props.onClick());
  await app.exact();
  await app.submit();
  assert.deepEqual(app.saved[0].shares, { ana: 600, beto: 401 });
});

test('one submit saves the complete equal split without a second step', async () => {
  const app = await mount();
  await app.change('expense-amount', '10.01');
  await app.change('expense-title', 'Dinner');
  await app.submit();
  assert.equal(app.saved.length, 1);
  assert.equal(app.saved[0].amount, 1001);
  assert.deepEqual(app.saved[0].shares, { ana: 501, beto: 500 });
});
