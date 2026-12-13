const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PcMonitor } = require('../lib/pc-monitor');
const cases = [];
function test(name, fn) { cases.push({ name, fn }); }

function make(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-monitor-'));
  return new PcMonitor({ host: '127.0.0.1', logPath: path.join(dir, 'events'), checkPing: async () => 'offline', runSignal: async () => {}, ...overrides });
}
test('only signals an offline PC and records the outcome', async () => {
  let calls = 0;
  const monitor = make({ runSignal: async () => { calls++; } });
  await monitor.start();
  assert.equal(calls, 1);
  assert.equal(monitor.state.operation, 'starting');
  monitor.finishStart(true);
  assert.equal(monitor.state.operation, 'idle');
  assert.equal(monitor.events[monitor.events.length - 1].message, 'PC erreichbar');
});
test('does not send a potentially toggling signal when status is unknown or online', async () => {
  for (const status of ['unknown', 'online']) {
    let calls = 0;
    const monitor = make({ checkPing: async () => status, runSignal: async () => { calls++; } });
    await assert.rejects(monitor.start());
    assert.equal(calls, 0);
    assert.equal(monitor.state.operation, 'idle');
  }
});
test('remote access is only checked when configured', async () => {
  const monitor = make({ remotePort: 3389, checkPing: async () => 'online', checkTcp: async (host, port) => port === 3389 ? 'ready' : 'unavailable' });
  assert.equal((await monitor.check()).remote, 'ready');
  assert.equal((await make().check()).remote, 'unconfigured');
});
test('shutdown only signals when ping reports online', async () => {
  let calls = 0;
  const monitor = make({ checkPing: async () => 'online', runSignal: async () => { calls++; } });
  await monitor.shutdown();
  assert.equal(calls, 1);
  monitor.finishShutdown(true);
  assert.equal(monitor.state.operation, 'idle');
  const offline = make({ runSignal: async () => { calls++; } });
  await assert.rejects(offline.shutdown());
  assert.equal(calls, 1);
});
test('a second action is rejected while a signal is in progress', async () => {
  const monitor = make();
  await monitor.start();
  await assert.rejects(monitor.start(), /operation_in_progress/);
  assert.equal(monitor.state.operation, 'starting');
});
(async () => {
  for (const item of cases) {
    try { await item.fn(); console.log('OK ' + item.name); }
    catch (error) { console.error('FAIL ' + item.name, error); process.exitCode = 1; }
  }
})();
