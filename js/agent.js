/*
 * CareCircle · agent.js
 * The care agent. Pure functions over the saved state: it reads medicines,
 * check-ins and tasks and returns what needs a human's attention. No DOM here.
 */
(function (root) {
  'use strict';

  const CC = root.CC;
  const RANK = { urgent: 0, warn: 1, info: 2 };

  const LATE_MIN = 60;      // minutes after a dose time before it counts as missed
  const EARLY_MIN = 60;     // minutes before a dose time it starts showing as due
  const LOW_DAYS = 7;       // warn when less than this many days of supply remain
  const CRITICAL_DAYS = 2;  // urgent when less than this
  const CHECKIN_BY = 11 * 60; // no check-in by 11:00 gets a gentle nudge

  // Only 24-hour HH:MM is accepted. Anything else is reported, never guessed.
  const validTime = (t) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(t));
  const toMin = (hhmm) => {
    const [h, m] = String(hhmm).split(':').map(Number);
    return h * 60 + (m || 0);
  };
  const dailyUnits = (m) => (Number(m.tabsPerDose) || 1) * ((m.times || []).length);
  const daysLeft = (m) => {
    const units = dailyUnits(m);
    return units > 0 ? m.stock / units : Infinity;
  };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const nameOf = (state, id) => (state.elders.find((e) => e.id === id) || {}).name || 'Unknown';
  const dueDate = (s) => new Date(s && s.length === 10 ? `${s}T23:59:00` : s);
  const shortDate = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  // One row per scheduled dose today, with its status.
  function todaySlots(state, now = new Date()) {
    const today = CC.dateISO(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const slots = [];
    for (const e of state.elders) {
      for (const m of e.medications || []) {
        for (const t of m.times || []) {
          if (!validTime(t)) continue;
          const key = `${today}|${m.id}|${t}`;
          const slot = toMin(t);
          let status = 'pending';
          if (state.doses[key]) status = state.doses[key];
          else if (nowMin > slot + LATE_MIN) status = 'missed';
          slots.push({ key, elderId: e.id, elderName: e.name, medId: m.id, medName: m.name, dose: m.dose, time: t, status, minutes: slot });
        }
      }
    }
    return slots.sort((a, b) => a.minutes - b.minutes || a.elderName.localeCompare(b.elderName));
  }

  // Everything that needs attention, most urgent first.
  function analyze(state, now = new Date()) {
    const alerts = [];
    const add = (a) => alerts.push(a);
    const today = CC.dateISO(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();

    for (const e of state.elders) {
      // Medicine supply
      for (const m of e.medications || []) {
        for (const t of m.times || []) {
          if (!validTime(t)) {
            add({ level: 'warn', kind: 'bad-time', elderId: e.id, medId: m.id, title: `Check the time for ${m.name} (${e.name})`, detail: `"${t}" is not a 24-hour time such as 08:00. This dose is not being reminded.` });
          }
        }
        const days = daysLeft(m);
        if (days < LOW_DAYS) {
          add({
            level: days < CRITICAL_DAYS ? 'urgent' : 'warn',
            kind: 'refill', elderId: e.id, medId: m.id,
            title: `Refill ${m.name} for ${e.name}`,
            detail: `Only ${days < 1 ? 'less than a day' : plural(Math.floor(days), 'day')} of supply left (${plural(m.stock, 'unit')}).`,
          });
        }
      }

      // Doses due now or missed
      for (const s of todaySlots({ ...state, elders: [e] }, now)) {
        if (s.status === 'missed') {
          add({
            level: 'urgent', kind: 'missed', elderId: e.id, slotKey: s.key,
            title: `${s.medName} (${s.time}) not confirmed for ${e.name}`,
            detail: 'Check that the dose was taken, then mark it Given or Skipped.',
          });
        } else if (s.status === 'pending' && nowMin >= s.minutes - EARLY_MIN) {
          add({
            level: 'info', kind: 'due', elderId: e.id, slotKey: s.key,
            title: `${s.medName} due at ${s.time} for ${e.name}`,
            detail: `${s.dose || ''} · mark it once it has been given.`.trim(),
          });
        }
      }

      // Daily check-ins and mood trend
      const mine = state.checkins
        .filter((c) => c.elderId === e.id)
        .sort((a, b) => `${b.date}${b.ts || ''}`.localeCompare(`${a.date}${a.ts || ''}`));
      if (!mine.some((c) => c.date === today) && nowMin >= CHECKIN_BY) {
        add({
          level: 'info', kind: 'checkin', elderId: e.id,
          title: `No check-in yet today for ${e.name}`,
          detail: 'A quick call or visit keeps the picture current.',
        });
      }
      const lastThree = mine.slice(0, 3);
      if (lastThree.length === 3 && lastThree.every((c) => Number(c.mood) <= 2)) {
        add({
          level: 'warn', kind: 'mood', elderId: e.id,
          title: `${e.name} has seemed low for three check-ins`,
          detail: 'Consider a call from family or a visit to the doctor.',
        });
      }
    }

    // Tasks: overdue, or coming up within two days
    for (const n of state.needs) {
      if (n.done || !n.due) continue;
      const due = dueDate(n.due);
      if (isNaN(due)) continue;
      const hours = (due - now) / 3600000;
      const base = { elderId: n.elderId, needId: n.id, kind: 'need' };
      const who = nameOf(state, n.elderId);
      if (hours < 0) {
        add({ ...base, level: 'warn', title: `Overdue: ${n.title}`, detail: `${who} · was due ${shortDate(due)}` });
      } else if (hours <= 48) {
        add({ ...base, level: 'info', title: `Coming up: ${n.title}`, detail: `${who} · ${hours < 24 ? 'within 24 hours' : 'within 2 days'}` });
      }
    }

    return alerts.sort((a, b) => RANK[a.level] - RANK[b.level]);
  }

  function briefing(alerts) {
    if (!alerts.length) return 'Good news: nothing needs attention right now.';
    const count = (lvl) => alerts.filter((a) => a.level === lvl).length;
    const head = `${count('urgent')} urgent, ${count('warn')} to watch, ${count('info')} upcoming.`;
    const top = alerts.slice(0, 6).map((a) => `• ${a.title}`).join('\n');
    return `${head}\n${top}`;
  }

  // Plain-language answers for the "Ask the agent" box. Keyword routing, fully offline.
  function answer(state, question, now = new Date()) {
    const q = String(question || '').toLowerCase().trim();
    const alerts = analyze(state, now);
    const bullets = (items) => items.map((i) => `• ${i}`).join('\n');

    if (!state.elders.length) {
      return 'Add an elder first (Elders → Add elder). Then I can watch their medicines, check-ins and tasks.';
    }

    if (/refill|running out|run out|low|order|stock/.test(q)) {
      const refills = alerts.filter((a) => a.kind === 'refill');
      if (!refills.length) return 'Nothing is running low. Every medicine has at least a week of supply.';
      return `${plural(refills.length, 'medicine')} need a refill soon:\n${bullets(refills.map((a) => `${a.title}: ${a.detail}`))}\n\nOpen the elder's page and tap Order to send the request to a pharmacy.`;
    }

    if (/missed|forgot|dose|medicine|medication|pill/.test(q)) {
      const doses = alerts.filter((a) => a.kind === 'missed' || a.kind === 'due');
      return doses.length ? bullets(doses.map((a) => a.title)) : 'All of today\'s doses are confirmed or not yet due. Well done.';
    }

    if (/appointment|grocer|task|todo|to-do|need/.test(q)) {
      const open = state.needs.filter((n) => !n.done);
      if (!open.length) return 'No open tasks right now.';
      return bullets(open.map((n) => `${n.title} for ${nameOf(state, n.elderId)}${n.due ? ` (due ${shortDate(dueDate(n.due))})` : ''}`));
    }

    const named = state.elders.find((e) => q.includes(e.name.split(' ')[0].toLowerCase()));
    if (named || /how|mood|doing|check/.test(q)) {
      const targets = named ? [named] : state.elders;
      return targets.map((e) => {
        const last = state.checkins
          .filter((c) => c.elderId === e.id)
          .sort((a, b) => b.date.localeCompare(a.date))[0];
        const open = alerts.filter((a) => a.elderId === e.id).length;
        const status = last
          ? `last check-in ${last.date}, mood ${last.mood}/5${last.notes ? ` — "${last.notes}"` : ''}`
          : 'no check-ins yet';
        return `${e.name}: ${status}. ${open ? plural(open, 'open item') : 'Nothing open'}.`;
      }).join('\n\n');
    }

    if (/family|who|call|contact|caretaker|care team/.test(q)) {
      if (!state.family.length) return 'No family members added yet. Add them under Care circle.';
      return bullets(state.family.map((f) => `${f.name} (${f.relation || f.role}) — ${f.phone || f.email || 'no contact saved'}`));
    }

    return briefing(alerts);
  }

  root.CC = root.CC || {};
  root.CC.agent = { analyze, todaySlots, answer, briefing, daysLeft, dailyUnits, toMin };
})(typeof globalThis !== 'undefined' ? globalThis : window);
