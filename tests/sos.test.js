// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/store.js');
require('../js/sos.js');

const { sosText, mapsLink } = globalThis.CC.sos;
const elder = {
  name: 'Margaret Ellis', address: '12 Maple Street',
  conditions: ['Hypertension'], allergies: ['Penicillin'],
  medications: [{ name: 'Amlodipine', dose: '5 mg', times: ['08:00'] }],
  doctor: { name: 'Dr. Patel', phone: '+15550100' },
};

test('SOS text includes location link when coordinates are known', () => {
  const text = sosText(elder, { location: { lat: 40.71278, lon: -74.006 }, when: 'now', sender: 'CareCircle' });
  assert.match(text, /^EMERGENCY: Margaret Ellis may need help now\./);
  assert.ok(text.includes('https://www.google.com/maps?q=40.71278,-74.00600'));
  assert.match(text, /Allergies: Penicillin/);
  assert.match(text, /Medicines: Amlodipine 5 mg at 08:00/);
});

test('SOS text says so plainly when location is unavailable', () => {
  const text = sosText(elder, { locationNote: 'Not available (permission declined)' });
  assert.match(text, /Location: Not available \(permission declined\)/);
  assert.ok(!text.includes('google.com/maps'));
});

test('SOS text still works for a person with no records', () => {
  const text = sosText({ name: 'Anna', conditions: [], allergies: [], medications: [] });
  assert.match(text, /Conditions: none recorded/);
  assert.match(text, /Medicines: none recorded/);
  assert.match(text, /Address: not on file/);
});

test('maps link rounds to five decimals', () => {
  assert.equal(mapsLink(1.123456789, 2.5), 'https://www.google.com/maps?q=1.12346,2.50000');
});
