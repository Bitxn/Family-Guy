/*
 * CareCircle · store.js
 * Data model, local storage and sample data. Plain browser script, no build step.
 */
(function (root) {
  'use strict';

  const KEY = 'carecircle.v1';

  const uid = (prefix = 'id') => `${prefix}_${Math.random().toString(36).slice(2, 10)}`;

  // Local-calendar date as YYYY-MM-DD. (toISOString() is UTC and can shift the day.)
  function dateISO(d = new Date()) {
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }

  function emptyState() {
    return {
      version: 1,
      home: null,          // { label, lat, lon } the family searched from
      elders: [],          // people being cared for, each with medications[]
      needs: [],           // tasks: groceries, appointments, supplies
      checkins: [],        // daily notes: mood, appetite, sleep
      doses: {},           // "YYYY-MM-DD|medId|HH:MM" -> "taken" | "skipped"
      family: [],          // care circle members
      shops: [],           // saved pharmacies / medical shops
      activity: [],        // short log of what happened
      settings: { emergencyNumber: '911' },  // number the SOS panel dials
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? normalize(JSON.parse(raw)) : emptyState();
    } catch (err) {
      console.warn('CareCircle: could not read saved data', err);
      return emptyState();
    }
  }

  // Fill in anything missing from older or partly damaged saves, so the rest of the app can trust the shape.
  function normalize(data) {
    const state = Object.assign(emptyState(), data && typeof data === 'object' ? data : {});
    const arr = (v) => (Array.isArray(v) ? v : []);
    state.elders = arr(state.elders).filter((e) => e && typeof e === 'object').map((e) => ({
      ...e,
      name: String(e.name || 'Unnamed'),
      conditions: arr(e.conditions),
      allergies: arr(e.allergies),
      medications: arr(e.medications).map((m) => ({ ...m, times: arr(m.times), stock: Number(m.stock) || 0 })),
    }));
    state.needs = arr(state.needs);
    state.checkins = arr(state.checkins);
    state.family = arr(state.family);
    state.shops = arr(state.shops);
    state.activity = arr(state.activity);
    state.doses = state.doses && typeof state.doses === 'object' ? state.doses : {};
    state.settings = { emergencyNumber: '911', ...(state.settings || {}) };
    return state;
  }

  function save(state) {
    localStorage.setItem(KEY, JSON.stringify(state));
  }

  function logActivity(state, text) {
    state.activity.unshift({ id: uid('act'), ts: new Date().toISOString(), text });
    state.activity = state.activity.slice(0, 60);
  }

  // A realistic demo family so the agent has something to show on first launch.
  function sampleData(now = new Date()) {
    const today = dateISO(now);
    const tomorrow = dateISO(new Date(now.getTime() + 86400000));
    const yesterday = dateISO(new Date(now.getTime() - 86400000));

    const margaret = uid('elder');
    const robert = uid('elder');

    return {
      ...emptyState(),
      elders: [
        {
          id: margaret, name: 'Margaret Ellis', age: 81, emoji: '👵', address: '12 Maple Street',
          conditions: ['Hypertension', 'Type 2 diabetes'],
          allergies: ['Penicillin'],
          doctor: { name: 'Dr. Patel', phone: '+15550100' },
          emergency: { name: 'Priya Ellis', relation: 'Daughter', phone: '+15550101' },
          medications: [
            { id: uid('med'), name: 'Amlodipine', dose: '5 mg', tabsPerDose: 1, times: ['08:00'], stock: 12 },
            { id: uid('med'), name: 'Metformin', dose: '500 mg', tabsPerDose: 1, times: ['08:00', '20:00'], stock: 6 },
          ],
        },
        {
          id: robert, name: 'Robert Ellis', age: 86, emoji: '👴', address: '12 Maple Street',
          conditions: ['Mild dementia', 'Arthritis'],
          allergies: [],
          doctor: { name: 'Dr. Okafor', phone: '+15550103' },
          emergency: { name: 'Tom Ellis', relation: 'Son', phone: '+15550102' },
          medications: [
            { id: uid('med'), name: 'Aspirin', dose: '75 mg', tabsPerDose: 1, times: ['09:00'], stock: 1 },
          ],
        },
      ],
      needs: [
        { id: uid('need'), elderId: margaret, title: 'Low-sodium groceries', category: 'grocery', due: today, done: false },
        { id: uid('need'), elderId: robert, title: 'Podiatrist appointment', category: 'appointment', due: `${tomorrow}T10:30`, done: false },
        { id: uid('need'), elderId: margaret, title: 'Blood pressure cuff batteries', category: 'supply', due: yesterday, done: false },
      ],
      checkins: [
        { id: uid('chk'), elderId: margaret, date: yesterday, ts: `${yesterday}T19:00`, mood: 4, appetite: 'Good', sleep: 'Good', notes: 'Enjoyed the garden visit.' },
      ],
      family: [
        { id: uid('fam'), name: 'Priya Ellis', relation: 'Daughter', phone: '+15550101', email: 'priya@example.com', role: 'Primary caregiver' },
        { id: uid('fam'), name: 'Tom Ellis', relation: 'Son', phone: '+15550102', email: 'tom@example.com', role: 'Backup' },
      ],
      shops: [
        { id: uid('shop'), name: 'Sunrise Pharmacy', phone: '+15550123', email: 'orders@sunrise-pharmacy.example', address: '40 Market Avenue' },
      ],
      activity: [{ id: uid('act'), ts: now.toISOString(), text: 'Sample family loaded' }],
    };
  }

  root.CC = Object.assign(root.CC || {}, { KEY, uid, dateISO, emptyState, normalize, load, save, logActivity, sampleData });
})(typeof globalThis !== 'undefined' ? globalThis : window);
