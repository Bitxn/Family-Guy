// Run with: node --test tests/
// Covers the care agent rules and the pharmacy helpers. No browser needed.
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/store.js');
require('../js/agent.js');
require('../js/pharmacy.js');

const CC = globalThis.CC;
const { analyze, todaySlots, answer } = CC.agent;

// 09:30 local on 12 Dec 2026 — after the 08:00 doses are late, before the 20:00 dose.
const NOW = new Date(2026, 11, 12, 9, 30);
const TODAY = CC.dateISO(NOW);

test('flags low stock: urgent under 2 days, warning under 7', () => {
  const state = CC.sampleData(NOW);
  const refills = analyze(state, NOW).filter((a) => a.kind === 'refill');
  const aspirin = refills.find((a) => a.title.includes('Aspirin'));
  const metformin = refills.find((a) => a.title.includes('Metformin'));
  assert.equal(aspirin.level, 'urgent');   // 1 tablet a day, 1 left
  assert.equal(metformin.level, 'warn');   // 2 a day, 6 left = 3 days
  assert.ok(!refills.some((a) => a.title.includes('Amlodipine')));  // 12 days
});

test('marks un-confirmed doses more than an hour late as missed', () => {
  const state = CC.sampleData(NOW);
  const missed = analyze(state, NOW).filter((a) => a.kind === 'missed');
  assert.equal(missed.length, 2);          // Amlodipine and Metformin at 08:00
  assert.ok(missed.every((a) => a.level === 'urgent'));
});

test('a recorded dose is no longer missed', () => {
  const state = CC.sampleData(NOW);
  const slot = todaySlots(state, NOW).find((s) => s.medName === 'Amlodipine');
  state.doses[slot.key] = 'taken';
  const missed = analyze(state, NOW).filter((a) => a.kind === 'missed');
  assert.equal(missed.length, 1);
  assert.equal(todaySlots(state, NOW).find((s) => s.key === slot.key).status, 'taken');
});

test('dose due within the hour before its time shows as due', () => {
  const state = CC.sampleData(NOW);
  const due = analyze(state, NOW).filter((a) => a.kind === 'due');
  assert.equal(due.length, 1);             // Aspirin at 09:00
  assert.match(due[0].title, /Aspirin/);
});

test('three low-mood check-ins in a row raise a warning', () => {
  const state = CC.sampleData(NOW);
  const elder = state.elders[0];
  // Dated 10, 11, 12 Dec: newer than the sample check-in from 11 Dec.
  for (let i = 0; i < 3; i++) {
    state.checkins.push({ id: `c${i}`, elderId: elder.id, date: `2026-12-1${i + 2}`, ts: `2026-12-1${i + 2}T10:00`, mood: 2, appetite: 'Poor', sleep: 'Poor', notes: '' });
  }
  const mood = analyze(state, NOW).find((a) => a.kind === 'mood');
  assert.ok(mood);
  assert.equal(mood.level, 'warn');
});

test('no check-in by 11:00 gets a gentle nudge, but not before', () => {
  const state = CC.sampleData(NOW);
  assert.ok(!analyze(state, NOW).some((a) => a.kind === 'checkin'));
  const late = new Date(2026, 11, 12, 11, 30);
  assert.ok(analyze(state, late).some((a) => a.kind === 'checkin'));
});

test('overdue and upcoming tasks', () => {
  const state = CC.sampleData(NOW);
  const alerts = analyze(state, NOW);
  assert.ok(alerts.some((a) => a.level === 'warn' && a.title.startsWith('Overdue')));
  // The podiatrist appointment is tomorrow at 10:30: about 25 hours away.
  assert.ok(alerts.some((a) => a.level === 'info' && a.title.includes('Podiatrist')));
});

test('alerts are sorted most urgent first', () => {
  const state = CC.sampleData(NOW);
  const order = { urgent: 0, warn: 1, info: 2 };
  const levels = analyze(state, NOW).map((a) => order[a.level]);
  assert.deepEqual(levels, [...levels].sort((a, b) => a - b));
});

test('answers a refill question from the data', () => {
  const state = CC.sampleData(NOW);
  const reply = answer(state, 'Who needs a refill?', NOW);
  assert.match(reply, /Aspirin/);
  assert.match(reply, /Metformin/);
});

test('answers a person question with their latest check-in', () => {
  const state = CC.sampleData(NOW);
  const reply = answer(state, 'How is Margaret doing?', NOW);
  assert.match(reply, /Margaret Ellis/);
  assert.match(reply, /Enjoyed the garden visit/);
});

test('answers who to call from the care circle', () => {
  const reply = answer(CC.sampleData(NOW), 'Who can I call?', NOW);
  assert.match(reply, /Priya Ellis/);
});

test('pharmacy: distance between London and Paris is about 344 km', () => {
  const d = CC.pharmacy.distanceKm({ lat: 51.5074, lon: -0.1278 }, { lat: 48.8566, lon: 2.3522 });
  assert.ok(Math.abs(d - 344) < 3, `got ${d}`);
});

test('pharmacy: refill message carries medicine, quantity and allergies', () => {
  const elder = CC.sampleData(NOW).elders[0];
  const text = CC.pharmacy.refillMessage({ elder, med: elder.medications[0], qty: 30, shopName: 'Sunrise', requester: 'Priya' });
  assert.match(text, /Amlodipine 5 mg/);
  assert.match(text, /Quantity: 30 units/);
  assert.match(text, /Penicillin/);
  assert.match(text, /Contact: Priya/);
});

test('pharmacy: WhatsApp link keeps only digits', () => {
  assert.equal(CC.pharmacy.waLink('+1 (555) 012-3', 'Hi there'), 'https://wa.me/15550123?text=Hi%20there');
});
