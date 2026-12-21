import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer from 'react-test-renderer';
import { createServer } from 'vite';
import { createInitialState } from '../src/seed.js';

const { act } = Renderer;
const { groups } = createInitialState();
let server, HomeScreen, GroupForm, ShareDialog, PasteInviteDialog, InvitationBar, root;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
before(async () => {
  server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true } });
  ({ HomeScreen } = await server.ssrLoadModule('/src/Screens.jsx'));
  ({ default: GroupForm } = await server.ssrLoadModule('/src/GroupForm.jsx'));
  ({ ShareDialog, PasteInviteDialog, InvitationBar } = await server.ssrLoadModule('/src/Sharing.jsx'));
});
afterEach(async () => { await act(async () => root?.unmount()); });
after(async () => { await server?.close(); });

test('group creation shows remaining cloud slots and keeps the default currency without asking for a description', async () => {
  const saved = [];
  const form = sharedCount => React.createElement(GroupForm, {
    signedIn: true, sharedCount, defaultCurrency: 'EUR', selfName: 'Ana', onSave: (group, storage) => saved.push({ group, storage }),
  });
  await act(async () => {
    root = Renderer.create(form(2), {
      createNodeMock: () => ({ showModal() {}, close() {}, querySelector() {}, addEventListener() {}, removeEventListener() {} }),
    });
  });
  const destination = () => root.root.findByProps({ role: 'combobox' });
  const badge = () => destination().findByType('small').children.at(-1);
  assert.equal(destination().findByType('span').children[0], 'Mi cuenta en la nube');
  assert.equal(badge(), '4 disponibles');
  const inputs = root.root.findAllByType('input');
  assert.equal(inputs.length, 3);
  await act(async () => {
    inputs[0].props.onChange({ target: { value: 'Viaje' } });
    inputs[2].props.onChange({ target: { value: 'Luis' } });
    root.update(form(5));
  });
  assert.equal(badge(), '1 disponible');
  await act(async () => root.root.findByType('form').props.onSubmit({ preventDefault() {} }));
  assert.equal(saved[0].storage, 'shared');
  assert.equal(saved[0].group.currency, 'EUR');
  assert.equal(saved[0].group.description, '');
  await act(async () => root.update(form(7)));
  assert.equal(badge(), '0 disponibles');
  assert.equal(root.root.findByProps({ value: 'save' }).props.disabled, true);
});

test('horizontal drags reveal actions only for the target row and never commit an action on release', async () => {
  const actions = [];
  await act(async () => {
    root = Renderer.create(React.createElement(HomeScreen, {
      groups, archived: [], onArchive: g => actions.push(['archive', g.id]),
      onDelete: g => actions.push(['delete', g.id]), onOpen: id => actions.push(['open', id]),
    }));
  });
  const row = root.root.findAllByType('div').filter(node => node.props.onPointerDown)[1];
  const menu = row.findByProps({ className: 'group-actions' });
  const swipe = (x, y) => act(async () => {
    const event = { button: 0, buttons: 1, isPrimary: true, pointerId: 1, clientX: 200, clientY: 100,
      currentTarget: { lastElementChild: { offsetWidth: 160 }, setPointerCapture() {} } };
    row.props.onPointerDown(event);
    row.props.onPointerMove({ ...event, clientX: x, clientY: y });
    row.props.onPointerUp({ ...event, clientX: x, clientY: y, type: 'pointerup' });
  });
  await swipe(140, 20);
  assert.equal(menu.props.inert, true);
  await swipe(170, 100);
  assert.equal(menu.props.inert, true);
  await swipe(40, 99);
  assert.equal(menu.props.inert, false);
  assert.deepEqual(actions, []);
  await act(async () => menu.findAllByType('button')[0].props.onClick());
  assert.equal(menu.props.inert, true);
  await act(async () => row.props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} }));
  assert.equal(menu.props.inert, false);
  await act(async () => menu.findAllByType('button')[1].props.onClick());
  assert.deepEqual(actions, [['archive', groups[1].id], ['delete', groups[1].id]]);
});

test('touch swipes survive cancelled pointer events and quick flicks without swallowing vertical scroll', async () => {
  await act(async () => {
    root = Renderer.create(React.createElement(HomeScreen, { groups, archived: [], onArchive() {} }));
  });
  const row = root.root.findAllByType('div').find(node => node.props.onPointerDown);
  const menu = row.findByProps({ className: 'group-actions' });
  const touch = (clientX, clientY = 100) => {
    const point = { identifier: 2, clientX, clientY };
    return { currentTarget: { lastElementChild: { offsetWidth: 160 } }, touches: [point], changedTouches: [point] };
  };
  await act(async () => {
    row.props.onTouchStart(touch(250));
    row.props.onPointerCancel({ pointerType: 'touch', pointerId: 2 });
    row.props.onTouchMove(touch(170));
  });
  assert.equal(row.props.style['--reveal'], 0.5);
  await act(async () => row.props.onTouchEnd(touch(140)));
  assert.equal(menu.props.inert, false);
  await act(async () => {
    row.props.onTouchStart(touch(100));
    row.props.onTouchEnd(touch(220));
  });
  assert.equal(menu.props.inert, true);
  await act(async () => {
    row.props.onTouchStart(touch(250));
    row.props.onTouchEnd(touch(190, 200));
    row.props.onTouchStart(touch(250));
    row.props.onTouchMove(touch(130));
    row.props.onTouchCancel(touch(80));
  });
  assert.equal(menu.props.inert, true);
  assert.equal(row.props.style['--reveal'], 0);
});

test('only an uninterrupted hold reveals actions and consumes the following tap', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await act(async () => {
    root = Renderer.create(React.createElement(HomeScreen, { groups, archived: [], onArchive() {} }));
  });
  const row = root.root.findAllByType('div').find(node => node.props.onPointerDown);
  const menu = row.findByProps({ className: 'group-actions' });
  assert.equal(row.findAllByType('button').length, 3);
  const event = { button: 0, buttons: 1, isPrimary: true, pointerId: 1, clientX: 200, clientY: 100,
    currentTarget: { lastElementChild: { offsetWidth: 160 } } };
  for (const cancel of ['onPointerCancel', 'onPointerLeave', 'onPointerUp', 'onPointerMove']) {
    await act(async () => {
      row.props.onPointerDown(event);
      row.props[cancel]({ ...event, clientY: 125 });
      t.mock.timers.tick(600);
    });
    assert.equal(menu.props.inert, true);
  }
  await act(async () => { row.props.onPointerDown(event); t.mock.timers.tick(499); });
  assert.equal(menu.props.inert, true);
  await act(async () => t.mock.timers.tick(1));
  row.props.onPointerUp({ ...event, type: 'pointerup' });
  assert.equal(menu.props.inert, false);
  let stopped = false;
  row.props.onClickCapture({ detail: 1, stopPropagation() { stopped = true; } });
  assert.ok(stopped);
});

test('native share and copy use the same direct link without asking for contact details', async t => {
  const sent = [];
  navigator.share = async data => sent.push(data.url);
  t.after(() => { delete navigator.share; });
  const group = { ...groups[0], _shared: { id: crypto.randomUUID(), token: 'a'.repeat(43), revision: 1 } };
  await act(async () => {
    root = Renderer.create(React.createElement(ShareDialog, { group }), {
      createNodeMock: () => ({ showModal() {}, close() {}, querySelector() {}, addEventListener() {}, removeEventListener() {} }),
    });
  });
  assert.equal(root.root.findAllByType('input').length, 0);
  const [share, copy] = root.root.findByProps({ className: 'share-form' }).findAllByType('button');
  await act(async () => share.props.onClick());
  await act(async () => copy.props.onClick());
  assert.deepEqual(sent, [`https://splitcount.raulmar.com/#grupo=${group._shared.id}.${group._shared.token}`]);
  assert.equal(root.root.findByType('input').props.value, sent[0]);
});

test('the group link dialog follows keyboard resize and pan until dismissed', async t => {
  const viewport = globalThis.visualViewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
  t.after(() => { delete globalThis.visualViewport; });
  const styles = new Map();
  const dialog = Object.assign(new EventTarget(), {
    showModal() {}, close() {}, querySelector() {}, style: { setProperty: (name, value) => styles.set(name, value) },
  });
  await act(async () => {
    root = Renderer.create(React.createElement(PasteInviteDialog), { createNodeMock: () => dialog });
  });
  assert.equal(styles.get('--visible-center'), '422px');
  viewport.height = 450;
  viewport.dispatchEvent(new Event('resize'));
  assert.equal(styles.get('--visible-height'), '450px');
  assert.equal(styles.get('--visible-center'), '225px');
  viewport.offsetTop = 74;
  viewport.dispatchEvent(new Event('scroll'));
  assert.equal(styles.get('--visible-center'), '299px');
  await act(async () => root.unmount());
  styles.clear();
  viewport.dispatchEvent(new Event('scroll'));
  viewport.dispatchEvent(new Event('resize'));
  assert.equal(styles.size, 0);
});

test('an explicit account save follows the same invitation through sign-in and approval exactly once', async () => {
  const saveIntent = { current: null };
  const capability = { id: crypto.randomUUID(), token: 'a'.repeat(43) };
  const actions = [];
  const render = (status, link = capability) => act(async () => {
    const auth = status ? { account: { email: 'ana@example.test' }, session: {}, access: { status } } : {};
    const element = React.createElement(InvitationBar, {
      key: status, auth, saveIntent, capability: link, onResume() {},
      onSignIn: () => actions.push('login'), onAdd: () => actions.push(status || 'local'),
    });
    if (root?.toJSON()) root.update(element);
    else root = Renderer.create(element);
  });
  await render(null);
  await act(async () => root.root.findByProps({ className: 'add-invitation' }).props.onClick());
  await render('pending');
  await render('approved', { ...capability, token: 'b'.repeat(43) });
  assert.deepEqual(actions, ['login']);
  await render('approved');
  await render('approved');
  assert.deepEqual(actions, ['login', 'approved']);
  await render(null);
  await act(async () => root.root.findByProps({ className: 'text-button' }).props.onClick());
  await render('approved');
  assert.deepEqual(actions, ['login', 'approved', 'local']);
});
