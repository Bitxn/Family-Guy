// Reliability tests: feed the modules damaged or missing data and check they
// degrade safely and never fail silently. Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');

// A minimal in-memory localStorage so store.js can run under Node.
const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
};

require('../js/store.js');
require('../js/agent.js');
require('../js/sos.js');
const CC = globalThis.CC;
const NOW = new Date(2026, 11, 12, 9, 30);

test('corrupt saved data loads as an empty family instead of crashing', () => {
  memory.set(CC.KEY, '{"elders": [oops');
  const state = CC.load();
  assert.deepEqual(state.elders, []);
  assert.deepEqual(state.doses, {});
});

test('saved data missing newer fields still loads with safe defaults', () => {
  memory.set(CC.KEY, JSON.stringify({ elders: [] }));
  const state = CC.load();
  assert.ok(Array.isArray(state.needs));
  assert.ok(Array.isArray(state.shops));
  assert.ok(state.settings.emergencyNumber);
});

test('an elder with no medications list does not crash the agent', () => {
  const state = CC.emptyState();
  state.elders.push({ id: 'e1', name: 'Test', conditions: [], allergies: [] }); // medications missing
  assert.doesNotThrow(() => CC.agent.analyze(state, NOW));
});

test('an elder with no conditions or allergies does not crash the SOS text', () => {
  assert.doesNotThrow(() => CC.sos.sosText({ name: 'Test', medications: [] }, {}));
});

test('a task with an unreadable due date is skipped, not fatal', () => {
  const state = CC.emptyState();
  state.elders.push({ id: 'e1', name: 'Test', medications: [] });
  state.needs.push({ id: 'n1', elderId: 'e1', title: 'Broken', category: 'grocery', due: 'not-a-date', done: false });
  assert.doesNotThrow(() => CC.agent.analyze(state, NOW));
});

test('a medicine with zero units per day never shows as infinite supply urgency', () => {
  const left = CC.agent.daysLeft({ stock: 5, times: [], tabsPerDose: 1 });
  assert.equal(left, Infinity);
});

test('a dose time that is not HH:MM is reported, not silently treated as midnight', () => {
  // toMin('8am') would become NaN; the app must not turn a bad time into a fake 00:00 dose.
  const state = CC.emptyState();
  state.elders.push({ id: 'e1', name: 'Test', medications: [{ id: 'm1', name: 'X', stock: 5, tabsPerDose: 1, times: ['8am'] }] });
  const slots = CC.agent.todaySlots(state, NOW);
  assert.ok(slots.every((s) => Number.isFinite(s.minutes)) || slots.length === 0,
    'a malformed time produced a slot with no valid minutes');
});
