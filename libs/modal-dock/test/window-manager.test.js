import { test } from 'node:test';
import assert from 'node:assert/strict';

// Tests run against the built package, exactly as consumers receive it.
const { WindowManager } = await import('../dist/window-manager.js');

const setup = () => {
  const counter = { changes: 0 };
  const m = new WindowManager(() => counter.changes++);
  return { m, counter };
};

test('add expands the new window and minimizes the expanded one', () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  const b = m.add({ title: 'B', owner: 'x' });
  assert.equal(m.get(a.id).state, 'minimized');
  assert.equal(m.get(b.id).state, 'expanded');
  assert.equal(b.owner, 'x');
  assert.equal(b.maximized, false);
  assert.deepEqual(m.windows.map((w) => w.id), [a.id, b.id]);
  assert.notEqual(a.id, b.id);
});

test('restore expands one and minimizes the rest', () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  const b = m.add({ title: 'B' });
  m.restore(a.id);
  assert.equal(m.get(a.id).state, 'expanded');
  assert.equal(m.get(b.id).state, 'minimized');
});

test('minimize leaves no window expanded', () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  m.minimize(a.id);
  assert.ok(m.windows.every((w) => w.state === 'minimized'));
});

test('maximized survives minimize and restore', () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  m.setMaximized(a.id, true);
  m.minimize(a.id);
  m.restore(a.id);
  assert.equal(m.get(a.id).maximized, true);
});

test('setMaximized on a minimized window only changes its size', () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  m.minimize(a.id);
  m.setMaximized(a.id, true);
  assert.equal(m.get(a.id).state, 'minimized');
  assert.equal(m.get(a.id).maximized, true);
});

test('setTitle changes the title', () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  m.setTitle(a.id, 'A2');
  assert.equal(m.get(a.id).title, 'A2');
});

test('close runs guards in order, then close handlers, then removes', async () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  const log = [];
  m.onBeforeClose(a.id, () => (log.push('guard1'), true));
  m.onBeforeClose(a.id, async () => (log.push('guard2'), true));
  m.onClose(a.id, () => log.push(m.get(a.id) ? 'closed' : 'closed-too-late'));
  assert.equal(await m.close(a.id), true);
  assert.deepEqual(log, ['guard1', 'guard2', 'closed']);
  assert.equal(m.get(a.id), undefined);
});

test('a guard returning false blocks the close', async () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  let closed = false;
  m.onBeforeClose(a.id, () => false);
  m.onClose(a.id, () => (closed = true));
  assert.equal(await m.close(a.id), false);
  assert.ok(m.get(a.id));
  assert.equal(closed, false);
});

test('a guard that throws or rejects blocks the close and logs', async (t) => {
  const error = t.mock.method(console, 'error', () => undefined);
  const { m } = setup();
  const a = m.add({ title: 'A' });
  m.onBeforeClose(a.id, () => {
    throw new Error('boom');
  });
  assert.equal(await m.close(a.id), false);
  const b = m.add({ title: 'B' });
  m.onBeforeClose(b.id, () => Promise.reject(new Error('boom')));
  assert.equal(await m.close(b.id), false);
  assert.ok(m.get(a.id) && m.get(b.id));
  assert.equal(error.mock.callCount(), 2);
});

test('closing a minimized window with a guard restores it first', async () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  m.add({ title: 'B' });
  let seen;
  m.onBeforeClose(a.id, () => ((seen = m.get(a.id).state), false));
  await m.close(a.id);
  assert.equal(seen, 'expanded');
});

test('closing a minimized window without guards does not restore it', async () => {
  const states = [];
  const m = new WindowManager(() => m.windows.forEach((w) => w.id === 'w1' && states.push(w.state)));
  const a = m.add({ title: 'A' });
  const b = m.add({ title: 'B' });
  states.length = 0;
  await m.close(a.id);
  assert.ok(!states.includes('expanded'));
  assert.equal(m.get(b.id).state, 'expanded');
});

test('a second close while one is pending returns the same promise and runs guards once', async () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  let calls = 0;
  let release;
  m.onBeforeClose(a.id, () => (calls++, new Promise((r) => (release = r))));
  const p1 = m.close(a.id);
  const p2 = m.close(a.id);
  assert.equal(p1, p2);
  await Promise.resolve();
  release(true);
  assert.equal(await p1, true);
  assert.equal(calls, 1);
});

test('closing the expanded window does not expand another', async () => {
  const { m } = setup();
  m.add({ title: 'A' });
  const b = m.add({ title: 'B' });
  await m.close(b.id);
  assert.ok(m.windows.every((w) => w.state === 'minimized'));
});

test('methods on a closed or unknown id are no-ops; close resolves true', async () => {
  const { m, counter } = setup();
  const a = m.add({ title: 'A' });
  await m.close(a.id);
  const before = counter.changes;
  let ran = false;
  m.setTitle(a.id, 'x');
  m.minimize(a.id);
  m.restore(a.id);
  m.setMaximized(a.id, true);
  m.onBeforeClose(a.id, () => (ran = true))();
  m.onClose('nope', () => (ran = true))();
  assert.equal(await m.close(a.id), true);
  assert.equal(await m.close('nope'), true);
  assert.equal(ran, false);
  assert.equal(counter.changes, before);
});

test('unsubscribe functions remove guards and close handlers', async () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  let closed = false;
  m.onBeforeClose(a.id, () => false)();
  m.onClose(a.id, () => (closed = true))();
  assert.equal(await m.close(a.id), true);
  assert.equal(closed, false);
});

test('onChange fires once per visible change and not for no-ops', () => {
  const { m, counter } = setup();
  const a = m.add({ title: 'A' });
  assert.equal(counter.changes, 1);
  m.minimize(a.id);
  assert.equal(counter.changes, 2);
  m.minimize(a.id);
  m.setMaximized(a.id, false);
  m.setTitle(a.id, 'A');
  assert.equal(counter.changes, 2);
  m.restore(a.id);
  assert.equal(counter.changes, 3);
});

test('snapshots are frozen', () => {
  const { m } = setup();
  const a = m.add({ title: 'A' });
  assert.ok(Object.isFrozen(a));
  assert.ok(Object.isFrozen(m.windows));
});

test('a close handler that throws still closes the window and runs the others', async (t) => {
  const error = t.mock.method(console, 'error', () => undefined);
  const { m } = setup();
  const a = m.add({ title: 'A' });
  let second = false;
  m.onClose(a.id, () => {
    throw new Error('unmount failed');
  });
  m.onClose(a.id, () => (second = true));
  assert.equal(await m.close(a.id), true);
  assert.equal(m.get(a.id), undefined);
  assert.equal(second, true);
  assert.equal(error.mock.callCount(), 1);
});
