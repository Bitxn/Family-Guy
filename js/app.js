/*
 * CareCircle · app.js
 * UI: renders the views, handles clicks and forms, and talks to the agent.
 */
(function () {
  'use strict';

  const CC = window.CC;
  const { agent, pharmacy } = CC;

  let S = CC.load();
  let view = 'today';
  let selectedId = null;
  let finder = { status: '', results: [], busy: false };
  let chat = [{
    from: 'agent',
    text: "Hi, I'm your family care agent. I keep watch over medicines, check-ins and appointments so nobody has to remember everything. Try asking “who needs a refill?”",
  }];
  let modalSubmit = null;
  let modalInput = null;
  let orderCtx = null;   // { elder, med } for the refill dialog currently open

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const fmtDay = (d) => d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const fmtDue = (s) => {
    const d = new Date(s.length === 10 ? `${s}T00:00` : s);
    return s.length === 10
      ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
      : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };
  const timeAgo = (iso) => {
    const mins = Math.round((Date.now() - new Date(iso)) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
    return `${Math.round(mins / 1440)}d ago`;
  };
  const MOODS = ['', '😟 Low', '🙁 Poor', '😐 Okay', '🙂 Good', '😊 Great'];
  const CATS = { grocery: '🛒 Groceries', appointment: '📅 Appointment', supply: '📦 Supplies', transport: '🚗 Transport', other: '📝 Other' };
  const ICON = { urgent: '🔴', warn: '🟠', info: '🔵' };
  const INITIALS = (name) => name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  // Small HTML helpers
  const btn = (label, act, data = {}, kind = '') =>
    `<button class="btn small ${kind}" data-act="${act}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${esc(label)}</button>`;
  const tel = (phone, label = 'Call', cls = 'btn small') => (phone ? `<a class="${cls}" href="tel:${esc(phone)}">${esc(label)}</a>` : '');
  const stat = (value, label, cls = '') => `<div class="stat ${cls}"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;
  const empty = (text) => `<div class="empty">${esc(text)}</div>`;
  const pill = (text, cls = '') => `<span class="pill ${cls}">${esc(text)}</span>`;
  const chip = (text) => `<span class="chip">${esc(text)}</span>`;

  function save(msg) {
    if (msg) CC.logActivity(S, msg);
    CC.save(S);
    render();
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 2800);
  }

  function normTime(t) {
    const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(t).trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }

  // ---------- Views ----------

  function render() {
    document.querySelectorAll('[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === view));
    const views = { today: viewToday, elders: viewElders, pharmacies: viewPharmacies, family: viewFamily, ask: viewAsk };
    $('#view').innerHTML = views[view]();
    const scroll = $('#chat-scroll');
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  }

  function viewToday() {
    const now = new Date();
    const alerts = agent.analyze(S, now);
    const slots = agent.todaySlots(S, now);
    const confirmed = slots.filter((s) => s.status === 'taken' || s.status === 'skipped').length;
    const urgent = alerts.filter((a) => a.level === 'urgent').length;
    const h = now.getHours();
    const greet = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    const summary = !S.elders.length
      ? 'Add the first person you look after to get started.'
      : urgent
        ? `${plural(urgent, 'thing')} need you right now.`
        : alerts.length
          ? 'A few things to keep an eye on today.'
          : 'Everyone is covered today.';

    return `
      <section class="hero">
        <p class="eyebrow">${esc(fmtDay(now))}</p>
        <h1>${greet}.</h1>
        <p class="lead">${esc(summary)}</p>
        <div class="stats">
          ${stat(S.elders.length, 'people in care')}
          ${stat(`${confirmed}/${slots.length}`, 'doses confirmed')}
          ${stat(urgent, 'urgent', urgent ? 'danger' : '')}
          ${stat(S.needs.filter((n) => !n.done).length, 'open tasks')}
        </div>
      </section>
      <div class="grid two today-grid">
        <section class="card">
          <header class="card-head"><h2>Agent briefing</h2>${pill(`${alerts.length} open`, alerts.length ? 'warn' : 'ok')}</header>
          ${alerts.length ? alerts.map(alertHtml).join('') : empty('All clear. Nothing needs attention right now. 🌿')}
        </section>
        <section class="card">
          <header class="card-head"><h2>Today's medicines</h2></header>
          ${slots.length ? slots.map(slotHtml).join('') : empty('No medicines scheduled. Add them from an elder’s page.')}
        </section>
      </div>`;
  }

  function alertHtml(a) {
    let actions = '';
    const elder = S.elders.find((e) => e.id === a.elderId);
    if (a.kind === 'refill') actions = btn('Order refill', 'order', { elder: a.elderId, med: a.medId }, 'primary');
    if (a.kind === 'missed' || a.kind === 'due') {
      actions = btn('Given', 'dose', { key: a.slotKey, status: 'taken' }, 'primary') + btn('Skipped', 'dose', { key: a.slotKey, status: 'skipped' });
    }
    if (a.kind === 'checkin') actions = btn('Check in', 'checkin', { elder: a.elderId }, 'primary');
    if (a.kind === 'mood' && elder) actions = tel(elder.emergency?.phone, 'Call family', 'btn small primary');
    if (a.kind === 'need') actions = btn('Mark done', 'toggle-need', { id: a.needId }, 'primary');
    return `
      <div class="alert ${a.level}">
        <span class="dot" aria-hidden="true">${ICON[a.level]}</span>
        <div class="alert-body"><strong>${esc(a.title)}</strong><p>${esc(a.detail)}</p></div>
        <div class="alert-actions">${actions}</div>
      </div>`;
  }

  function slotHtml(s) {
    const done = s.status === 'taken' || s.status === 'skipped';
    const labels = { taken: ['ok', 'Given'], skipped: ['', 'Skipped'], missed: ['danger', 'Missed'] };
    const status = s.status === 'pending' ? '' : pill(labels[s.status][1], labels[s.status][0]);
    const actions = done
      ? status
      : `${status}${btn('Given', 'dose', { key: s.key, status: 'taken' }, 'primary')}${btn('Skip', 'dose', { key: s.key, status: 'skipped' })}`;
    return `
      <div class="row">
        <div class="time">${esc(s.time)}</div>
        <div class="row-body"><strong>${esc(s.medName)} ${esc(s.dose)}</strong><span class="muted">${esc(s.elderName)}</span></div>
        <div class="row-actions">${actions}</div>
      </div>`;
  }

  function viewElders() {
    if (selectedId) {
      const e = S.elders.find((x) => x.id === selectedId);
      if (e) return elderDetail(e);
      selectedId = null;
    }
    return `
      <div class="page-head">
        <div><h1>Elders</h1><p class="lead">Everyone you look after, in one place.</p></div>
        <button class="btn primary" data-act="new-elder">+ Add elder</button>
      </div>
      ${S.elders.length
        ? `<div class="grid cards">${S.elders.map(elderCard).join('')}</div>`
        : empty('No one added yet. Start with the person you look after most.')}`;
  }

  function elderCard(e) {
    const low = e.medications.filter((m) => agent.daysLeft(m) < 7).length;
    return `
      <button class="elder-card" data-act="open-elder" data-id="${e.id}">
        <span class="avatar">${esc(e.emoji || '🧓')}</span>
        <span class="elder-meta">
          <strong>${esc(e.name)}</strong>
          <span class="muted">${e.age ? `${e.age} yrs · ` : ''}${plural(e.medications.length, 'medicine')}</span>
          <span class="chips">${e.conditions.slice(0, 3).map(chip).join('')}</span>
        </span>
        ${low ? pill(`${low} low`, 'warn') : ''}
      </button>`;
  }

  function elderDetail(e) {
    const needs = S.needs.filter((n) => n.elderId === e.id).sort((a, b) => (a.done - b.done) || String(a.due).localeCompare(String(b.due)));
    const checks = S.checkins.filter((c) => c.elderId === e.id).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7);
    return `
      <div class="page-head">
        <button class="btn ghost" data-act="back">← All elders</button>
        <div class="row-inline">
          <button class="btn danger" data-act="sos" data-elder="${e.id}">🆘 SOS</button>
          ${tel(e.emergency?.phone, '📞 Emergency contact', 'btn')}
          <button class="btn" data-act="edit-elder" data-id="${e.id}">Edit</button>
          <button class="btn ghost" data-act="del-elder" data-id="${e.id}">Remove</button>
        </div>
      </div>
      <section class="card profile">
        <div class="avatar big">${esc(e.emoji || '🧓')}</div>
        <div class="profile-main">
          <h1>${esc(e.name)}</h1>
          <p class="lead">${[e.age ? `${e.age} years old` : '', e.address].filter(Boolean).map(esc).join(' · ')}</p>
          <div class="chips">${e.conditions.map(chip).join('') || '<span class="muted">No conditions recorded</span>'}</div>
          ${e.allergies.length ? `<p class="allergy">⚠️ Allergies: ${esc(e.allergies.join(', '))}</p>` : ''}
        </div>
        <dl class="facts">
          <dt>Doctor</dt><dd>${esc(e.doctor?.name || '—')} ${tel(e.doctor?.phone, 'Call')}</dd>
          <dt>Emergency</dt><dd>${esc(e.emergency?.name || '—')}${e.emergency?.relation ? ` (${esc(e.emergency.relation)})` : ''} ${tel(e.emergency?.phone, 'Call')}</dd>
        </dl>
      </section>
      <div class="grid two">
        <section class="card">
          <header class="card-head"><h2>Medicines</h2>${btn('+ Add', 'new-med', { elder: e.id })}</header>
          ${e.medications.length ? e.medications.map((m) => medRow(e, m)).join('') : empty('No medicines yet.')}
        </section>
        <section class="card">
          <header class="card-head"><h2>Needs & tasks</h2>${btn('+ Add', 'new-need', { elder: e.id })}</header>
          ${needs.length ? needs.map(needRow).join('') : empty('Nothing on the list.')}
        </section>
        <section class="card">
          <header class="card-head"><h2>Daily check-ins</h2>${btn('+ Check in', 'checkin', { elder: e.id }, 'primary')}</header>
          ${checks.length ? checks.map(checkRow).join('') : empty('No check-ins yet. A short daily note helps the agent spot changes.')}
        </section>
      </div>`;
  }

  function medRow(e, m) {
    const days = agent.daysLeft(m);
    const level = days < 2 ? 'danger' : days < 7 ? 'warn' : 'ok';
    const label = !Number.isFinite(days) ? '—' : days < 1 ? '<1 day' : `${Math.floor(days)} days`;
    return `
      <div class="row">
        <div class="row-body">
          <strong>${esc(m.name)} ${esc(m.dose || '')}</strong>
          <span class="muted">${esc(m.times.join(', '))} · ${m.tabsPerDose || 1} per dose · ${m.stock} left</span>
        </div>
        ${pill(label, level)}
        <div class="row-actions">
          ${btn('Order', 'order', { elder: e.id, med: m.id }, 'primary')}
          ${btn('+ Stock', 'restock', { elder: e.id, med: m.id })}
          <button class="icon-btn" data-act="del-med" data-elder="${e.id}" data-med="${m.id}" aria-label="Remove ${esc(m.name)}">🗑</button>
        </div>
      </div>`;
  }

  function needRow(n) {
    return `
      <div class="row ${n.done ? 'done' : ''}">
        <button class="check" data-act="toggle-need" data-id="${n.id}" aria-label="Mark ${esc(n.title)} ${n.done ? 'open' : 'done'}">${n.done ? '✓' : ''}</button>
        <div class="row-body">
          <strong>${esc(n.title)}</strong>
          <span class="muted">${CATS[n.category] || ''}${n.due ? ` · ${esc(fmtDue(n.due))}` : ''}</span>
        </div>
        <button class="icon-btn" data-act="del-need" data-id="${n.id}" aria-label="Remove task">🗑</button>
      </div>`;
  }

  function checkRow(c) {
    return `
      <div class="row">
        <div class="mood">${MOODS[Number(c.mood)].split(' ')[0]}</div>
        <div class="row-body">
          <strong>${esc(c.date)} · ${esc(MOODS[Number(c.mood)].split(' ').slice(1).join(' '))}</strong>
          <span class="muted">Appetite ${esc(c.appetite)} · Sleep ${esc(c.sleep)}${c.notes ? ` — ${esc(c.notes)}` : ''}</span>
        </div>
      </div>`;
  }

  function viewPharmacies() {
    return `
      <div class="page-head">
        <div><h1>Pharmacies & shops</h1><p class="lead">Find medical shops near the family and send a refill request in one tap.</p></div>
      </div>
      <section class="card">
        <form id="area-form" class="row-inline wrap">
          <input name="area" class="grow" placeholder="Your area, e.g. Brooklyn, NY" value="${esc(S.home?.label || '')}" aria-label="Your area" required>
          <button class="btn primary" type="submit" ${finder.busy ? 'disabled' : ''}>Search</button>
          <button type="button" class="btn" data-act="locate" ${finder.busy ? 'disabled' : ''}>📍 Use my location</button>
        </form>
        ${finder.status ? `<p class="status">${esc(finder.status)}</p>` : ''}
        ${finder.results.map(pharmacyHtml).join('')}
      </section>
      <div class="grid two">
        <section class="card">
          <header class="card-head"><h2>Partner shops</h2>${btn('+ Add manually', 'new-shop')}</header>
          ${S.shops.length ? S.shops.map(shopRow).join('') : empty('Save a pharmacy from the search results to message it in one tap.')}
        </section>
      </div>`;
  }

  function pharmacyHtml(p, i) {
    const saved = S.shops.some((s) => s.name === p.name && s.address === p.address);
    return `
      <div class="row">
        <div class="time small-time">${p.distanceKm < 1 ? `${Math.round(p.distanceKm * 1000)} m` : `${p.distanceKm.toFixed(1)} km`}</div>
        <div class="row-body">
          <strong>${esc(p.name)}</strong>
          <span class="muted">${esc(p.address || 'Address not listed')}${p.hours ? ` · ${esc(p.hours)}` : ''}</span>
        </div>
        <div class="row-actions">
          ${tel(p.phone, 'Call')}
          ${saved ? pill('Saved', 'ok') : btn('Save shop', 'save-shop', { i })}
        </div>
      </div>`;
  }

  function shopRow(s) {
    const hello = `Hello, I'd like to ask about a refill for a family member.`;
    return `
      <div class="row">
        <div class="row-body">
          <strong>${esc(s.name)}</strong>
          <span class="muted">${esc([s.address, s.phone].filter(Boolean).join(' · ') || 'No contact saved')}</span>
        </div>
        <div class="row-actions">
          ${s.phone ? `<a class="btn small" target="_blank" rel="noopener" href="${esc(pharmacy.waLink(s.phone, hello))}">WhatsApp</a>` : ''}
          ${tel(s.phone, 'Call')}
          <button class="icon-btn" data-act="del-shop" data-id="${s.id}" aria-label="Remove shop">🗑</button>
        </div>
      </div>`;
  }

  function viewFamily() {
    return `
      <div class="page-head">
        <div><h1>Care circle</h1><p class="lead">The people who help. The agent points each alert at whoever can act on it.</p></div>
        <button class="btn primary" data-act="new-family">+ Add member</button>
      </div>
      ${S.family.length
        ? `<div class="grid cards">${S.family.map(famCard).join('')}</div>`
        : empty('Add family members so the agent knows who to call.')}
      <section class="card">
        <header class="card-head"><h2>Recent activity</h2></header>
        ${S.activity.length
          ? S.activity.slice(0, 12).map((a) => `<div class="row"><span class="muted time-ago">${esc(timeAgo(a.ts))}</span><div class="row-body">${esc(a.text)}</div></div>`).join('')
          : empty('Nothing yet.')}
      </section>`;
  }

  function famCard(f) {
    return `
      <div class="person-card">
        <div class="person-top">
          <span class="avatar">${esc(INITIALS(f.name))}</span>
          <div class="row-body">
            <strong>${esc(f.name)}</strong>
            <span class="muted">${esc(f.relation || '')}</span>
          </div>
          ${pill(f.role || 'Member', 'ok')}
        </div>
        <div class="row-actions">
          ${tel(f.phone, '📞 Call')}
          ${f.phone ? `<a class="btn small" target="_blank" rel="noopener" href="${esc(pharmacy.waLink(f.phone, ''))}">WhatsApp</a>` : ''}
          ${f.email ? `<a class="btn small" href="mailto:${esc(f.email)}">Email</a>` : ''}
          <button class="icon-btn" data-act="del-family" data-id="${f.id}" aria-label="Remove member">🗑</button>
        </div>
      </div>`;
  }

  function viewAsk() {
    const suggestions = ['Who needs a refill?', 'Anything missed today?', 'How is Margaret doing?', 'Show open tasks', 'Who can I call?'];
    return `
      <div class="page-head">
        <div><h1>Ask the agent</h1><p class="lead">Plain questions, instant answers from your family’s data. Everything runs in this browser.</p></div>
      </div>
      <section class="card chat">
        <div class="chat-scroll" id="chat-scroll">
          ${chat.map((m) => `<div class="bubble ${m.from}">${esc(m.text)}</div>`).join('')}
        </div>
        <div class="suggest">
          ${suggestions.map((q) => `<button class="chip" data-act="ask-chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}
        </div>
        <form id="chat-form" class="row-inline">
          <input name="q" class="grow" placeholder="Ask about medicines, check-ins, tasks…" autocomplete="off" required aria-label="Question for the agent">
          <button class="btn primary" type="submit">Ask</button>
        </form>
      </section>`;
  }

  // ---------- Modal forms ----------

  function fieldHtml(f) {
    const label = `<span>${esc(f.label)}</span>`;
    if (f.type === 'select') {
      const opts = f.options.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(f.value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
      return `<label class="field">${label}<select name="${f.name}">${opts}</select></label>`;
    }
    if (f.type === 'textarea') {
      return `<label class="field">${label}<textarea name="${f.name}" rows="${f.rows || 3}">${esc(f.value)}</textarea></label>`;
    }
    const attrs = [
      f.required ? 'required' : '',
      f.min != null ? `min="${f.min}"` : '',
      f.type === 'number' ? 'step="any"' : '',
      f.placeholder ? `placeholder="${esc(f.placeholder)}"` : '',
    ].join(' ');
    return `<label class="field">${label}<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value)}" ${attrs}></label>`;
  }

  function openForm({ title, fields, onSubmit, onInput, submitLabel = 'Save', extra = '' }) {
    $('#modal-box').innerHTML = `
      <form id="modal-form" autocomplete="off">
        <div class="modal-head">
          <h2>${esc(title)}</h2>
          <button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button>
        </div>
        ${fields.map(fieldHtml).join('')}
        ${extra}
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-act="close-modal">Cancel</button>
          ${submitLabel ? `<button class="btn primary" type="submit">${esc(submitLabel)}</button>` : ''}
        </div>
      </form>`;
    modalSubmit = onSubmit || null;
    modalInput = onInput || null;
    $('#modal').showModal();
    if (onInput) onInput($('#modal-form'));
    setTimeout(() => {
      const first = $('#modal-form input, #modal-form select, #modal-form textarea');
      if (first) first.focus();
    }, 30);
  }

  const ELDER_FIELDS = (e = {}) => [
    { name: 'name', label: 'Full name', required: true, value: e.name },
    { name: 'emoji', label: 'Avatar', type: 'select', value: e.emoji || '🧓', options: ['🧓', '👵', '👴', '👩‍🦳', '👨‍🦳'].map((x) => ({ value: x, label: x })) },
    { name: 'age', label: 'Age', type: 'number', min: 0, value: e.age },
    { name: 'address', label: 'Home address', value: e.address },
    { name: 'conditions', label: 'Conditions (comma separated)', value: (e.conditions || []).join(', ') },
    { name: 'allergies', label: 'Allergies (comma separated)', value: (e.allergies || []).join(', ') },
    { name: 'doctorName', label: 'Doctor', value: e.doctor?.name },
    { name: 'doctorPhone', label: 'Doctor phone', type: 'tel', value: e.doctor?.phone },
    { name: 'emName', label: 'Emergency contact', value: e.emergency?.name },
    { name: 'emRelation', label: 'Relation', value: e.emergency?.relation },
    { name: 'emPhone', label: 'Emergency phone', type: 'tel', value: e.emergency?.phone },
  ];

  function saveElder(d, existing) {
    if (!d.name.trim()) return false;
    const data = {
      name: d.name.trim(),
      emoji: d.emoji,
      age: Number(d.age) || null,
      address: d.address.trim(),
      conditions: list(d.conditions),
      allergies: list(d.allergies),
      doctor: { name: d.doctorName.trim(), phone: d.doctorPhone.trim() },
      emergency: { name: d.emName.trim(), relation: d.emRelation.trim(), phone: d.emPhone.trim() },
    };
    if (existing) {
      Object.assign(existing, data);
      save(`Updated ${data.name}’s profile`);
    } else {
      const e = { id: CC.uid('elder'), medications: [], ...data };
      S.elders.push(e);
      selectedId = e.id;
      save(`Added ${data.name}`);
    }
    return true;
  }

  function openOrder(elderId, medId) {
    const e = S.elders.find((x) => x.id === elderId);
    const m = e && e.medications.find((x) => x.id === medId);
    if (!m) return;
    if (!S.shops.length) {
      toast('Save a pharmacy first, then come back to order.');
      view = 'pharmacies';
      render();
      return;
    }
    orderCtx = { elder: e, med: m };
    const primary = S.family.find((f) => /primary/i.test(f.role || '')) || S.family[0];
    const qty = Math.max(1, agent.dailyUnits(m) * 30);
    const messageFor = (form) => {
      const d = Object.fromEntries(new FormData(form));
      const shop = S.shops.find((s) => s.id === d.shop);
      return pharmacy.refillMessage({ elder: e, med: m, qty: d.qty, shopName: shop?.name, requester: d.by });
    };
    openForm({
      title: `Refill ${m.name} for ${e.name}`,
      submitLabel: null,
      fields: [
        { name: 'shop', label: 'Pharmacy', type: 'select', options: S.shops.map((s) => ({ value: s.id, label: s.name })) },
        { name: 'qty', label: 'Quantity (30 days by default)', type: 'number', min: 1, value: qty, required: true },
        { name: 'by', label: 'Requested by', value: primary ? primary.name : '' },
        { name: 'preview', label: 'Message (you can edit it)', type: 'textarea', rows: 10, value: '' },
      ],
      onInput: (form) => {
        form.elements.preview.value = messageFor(form);
      },
      extra: `
        <div class="order-actions">
          <button type="button" class="btn primary" data-act="order-send" data-via="wa">WhatsApp</button>
          <button type="button" class="btn" data-act="order-send" data-via="sms">Text message</button>
          <button type="button" class="btn" data-act="order-send" data-via="mail">Email</button>
          <button type="button" class="btn ghost" data-act="order-send" data-via="copy">Copy</button>
        </div>
        <p class="muted small-note">Nothing is sent automatically. Your own app opens with the message ready, and you press send.</p>`,
    });
  }

  // ---------- SOS ----------

  let sosCtx = null;   // { elder, location, locationNote } for the open SOS panel

  function medicalCardHtml(e) {
    return `
      <div id="sos-card">
        <h1>Medical card: ${esc(e.name)}</h1>
        <p>${[e.age ? `Age ${e.age}` : '', e.address ? `Address: ${e.address}` : ''].filter(Boolean).map(esc).join(' · ')}</p>
        <p><strong>Conditions:</strong> ${esc(e.conditions.join(', ') || 'none recorded')}</p>
        <p><strong>Allergies:</strong> ${esc(e.allergies.join(', ') || 'none recorded')}</p>
        <h3>Medicines</h3>
        <ul>${e.medications.map((m) => `<li>${esc(m.name)} ${esc(m.dose || '')}, ${esc(m.times.join(', '))}</li>`).join('') || '<li>none recorded</li>'}</ul>
        <p><strong>Doctor:</strong> ${esc([e.doctor?.name, e.doctor?.phone].filter(Boolean).join(' ') || 'not on file')}</p>
        <p><strong>Emergency contact:</strong> ${esc([e.emergency?.name, e.emergency?.relation, e.emergency?.phone].filter(Boolean).join(' · ') || 'not on file')}</p>
      </div>`;
  }

  function sosMessage() {
    const { elder, location, locationNote } = sosCtx;
    return CC.sos.sosText(elder, {
      location,
      locationNote,
      when: new Date().toLocaleString(),
      sender: 'CareCircle',
    });
  }

  function paintSos() {
    if (!sosCtx) return;
    const e = sosCtx.elder;
    const num = S.settings?.emergencyNumber || '911';
    const text = sosMessage();
    sosCtx.text = text;
    const locHtml = sosCtx.location
      ? `<a href="${esc(CC.sos.mapsLink(sosCtx.location.lat, sosCtx.location.lon))}" target="_blank" rel="noopener">Open location in Maps</a>`
      : esc(sosCtx.locationNote || 'Finding location…');
    const family = S.family.filter((f) => f.phone);
    const contacts = family.map((f) => `
        <div class="sos-contact">
          <strong>${esc(f.name)}</strong> <span class="muted">${esc(f.relation || f.role || '')}</span>
          <div class="row-actions">
            <a class="btn small primary" href="${esc(pharmacy.smsLink(f.phone, text))}">Text</a>
            <a class="btn small" target="_blank" rel="noopener" href="${esc(pharmacy.waLink(f.phone, text))}">WhatsApp</a>
          </div>
        </div>`).join('');

    $('#modal-box').innerHTML = `
      <div class="sos-panel">
        <div class="modal-head">
          <h2>🆘 ${esc(e.name)}</h2>
          <button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button>
        </div>
        <div class="sos-actions">
          <a class="sos-call" href="tel:${esc(num)}">📞 Call ${esc(num)}</a>
          ${e.emergency?.phone ? `<a class="sos-call alt" href="tel:${esc(e.emergency.phone)}">📞 Call ${esc(e.emergency.name || 'emergency contact')}</a>` : ''}
        </div>
        <p class="muted">Location: ${locHtml}</p>
        <h3>Tell the family</h3>
        ${contacts || empty('Add family members under Care circle to text them from here.')}
        <div class="row-inline wrap sos-tools">
          <button class="btn" data-act="sos-copy">Copy message</button>
          <button class="btn" data-act="sos-print">Print medical card</button>
        </div>
        <div class="allergy-note">${e.allergies.length ? `⚠️ Allergies: ${esc(e.allergies.join(', '))}` : ''}</div>
        <p class="muted small-note">Calls and messages open in this device’s own apps, and you press send. The web page cannot dial or send by itself.</p>
      </div>`;
    $('#print-area').innerHTML = medicalCardHtml(e);
  }

  function openSos(elderId) {
    const e = S.elders.find((x) => x.id === elderId);
    if (!e) return;
    sosCtx = { elder: e, location: null, locationNote: 'Finding location…' };
    modalSubmit = null;
    modalInput = null;
    if (!$('#modal').open) $('#modal').showModal();
    paintSos();
    CC.logActivity(S, `SOS opened for ${e.name}`);
    CC.save(S);

    if (!navigator.geolocation) {
      sosCtx.locationNote = 'Location is not available in this browser';
      return paintSos();
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        sosCtx.location = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        paintSos();
      },
      () => {
        sosCtx.locationNote = 'Not available (location permission declined or no GPS)';
        paintSos();
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
    );
  }

  function openSosPicker() {
    modalSubmit = null;
    modalInput = null;
    $('#modal-box').innerHTML = `
      <div class="sos-panel">
        <div class="modal-head">
          <h2>🆘 Who needs help?</h2>
          <button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button>
        </div>
        ${S.elders.map((e) => `<button class="sos-call pick" data-act="sos" data-elder="${e.id}">${esc(e.emoji || '🧓')} ${esc(e.name)}</button>`).join('')}
      </div>`;
    $('#modal').showModal();
  }

  // ---------- Search ----------

  async function runFinder(center, label) {
    finder = { status: `Searching pharmacies near ${label}…`, results: [], busy: true };
    render();
    try {
      const results = await pharmacy.findNearby(center);
      finder = {
        status: results.length
          ? `${plural(results.length, 'pharmacy')} found near ${label}, nearest first.`
          : `No pharmacies listed within 4 km of ${label}. Try a wider area, or add one manually.`,
        results,
        busy: false,
      };
    } catch (err) {
      finder = { status: err.message, results: [], busy: false };
    }
    render();
  }

  async function searchArea(label) {
    finder = { status: `Finding ${label}…`, results: [], busy: true };
    render();
    try {
      const center = await pharmacy.geocode(label);
      if (!center) {
        finder = { status: 'Could not find that area. Try a city or postcode.', results: [], busy: false };
        render();
        return;
      }
      S.home = { label, ...center };
      CC.save(S);
      await runFinder(center, label);
    } catch (err) {
      finder = { status: err.message, results: [], busy: false };
      render();
    }
  }

  function useLocation() {
    if (!navigator.geolocation) {
      toast('Location is not available in this browser. Type your area instead.');
      return;
    }
    finder = { status: 'Getting your location…', results: [], busy: true };
    render();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const center = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        S.home = { label: 'your location', ...center };
        CC.save(S);
        runFinder(center, 'your location');
      },
      () => {
        finder = { status: 'Location permission was declined. Type your area instead.', results: [], busy: false };
        render();
      },
      { timeout: 10000 }
    );
  }

  // ---------- Actions ----------

  const handlers = {
    'close-modal': () => $('#modal').close(),
    sos: (d) => {
      if (d.elder) return openSos(d.elder);
      if (!S.elders.length) return toast('Add an elder first, then SOS is one tap away.');
      if (S.elders.length === 1) return openSos(S.elders[0].id);
      return openSosPicker();
    },
    'sos-copy': () => {
      if (!sosCtx) return;
      navigator.clipboard?.writeText(sosCtx.text || sosMessage());
      toast('Emergency message copied.');
    },
    'sos-print': () => window.print(),
    settings: () => openForm({
      title: 'Settings',
      fields: [{ name: 'emergencyNumber', label: 'Emergency number for SOS', required: true,
        value: S.settings?.emergencyNumber || '911', placeholder: 'e.g. 911, 112, 999' }],
      onSubmit: (f) => {
        const num = f.emergencyNumber.trim();
        if (!/^[+\d*#]{2,}$/.test(num)) {
          toast('Use digits only, e.g. 911 or 112.');
          return false;
        }
        S.settings = { ...(S.settings || {}), emergencyNumber: num };
        save('Updated the SOS emergency number');
      },
    }),
    back: () => { selectedId = null; render(); },
    'open-elder': (d) => { selectedId = d.id; render(); window.scrollTo(0, 0); },
    'new-elder': () => openForm({ title: 'Add elder', fields: ELDER_FIELDS(), onSubmit: (d) => saveElder(d) }),
    'edit-elder': (d) => {
      const e = S.elders.find((x) => x.id === d.id);
      if (e) openForm({ title: `Edit ${e.name}`, fields: ELDER_FIELDS(e), onSubmit: (f) => saveElder(f, e) });
    },
    'del-elder': (d) => {
      const e = S.elders.find((x) => x.id === d.id);
      if (!e || !confirm(`Remove ${e.name} and all their medicines, tasks and check-ins?`)) return;
      S.elders = S.elders.filter((x) => x.id !== e.id);
      S.needs = S.needs.filter((n) => n.elderId !== e.id);
      S.checkins = S.checkins.filter((c) => c.elderId !== e.id);
      selectedId = null;
      save(`Removed ${e.name}`);
    },
    'new-med': (d) => {
      const e = S.elders.find((x) => x.id === d.elder);
      if (!e) return;
      openForm({
        title: `Add medicine for ${e.name}`,
        fields: [
          { name: 'name', label: 'Medicine', required: true },
          { name: 'dose', label: 'Dose', placeholder: 'e.g. 5 mg' },
          { name: 'tabsPerDose', label: 'Units per dose', type: 'number', min: 1, value: 1 },
          { name: 'times', label: 'Times each day', placeholder: 'e.g. 08:00, 20:00', required: true },
          { name: 'stock', label: 'Units in stock', type: 'number', min: 0, value: 0, required: true },
        ],
        onSubmit: (f) => {
          const times = [...new Set(list(f.times).map(normTime))];
          if (!times.length || times.includes(null)) {
            toast('Use 24-hour times like 08:00, 20:00');
            return false;
          }
          times.sort();
          e.medications.push({
            id: CC.uid('med'),
            name: f.name.trim(),
            dose: f.dose.trim(),
            tabsPerDose: Number(f.tabsPerDose) || 1,
            times,
            stock: Math.max(0, Number(f.stock) || 0),
          });
          save(`Added ${f.name.trim()} for ${e.name}`);
        },
      });
    },
    'del-med': (d) => {
      const e = S.elders.find((x) => x.id === d.elder);
      if (!e || !confirm('Remove this medicine?')) return;
      e.medications = e.medications.filter((m) => m.id !== d.med);
      save('Removed a medicine');
    },
    restock: (d) => {
      const e = S.elders.find((x) => x.id === d.elder);
      const m = e && e.medications.find((x) => x.id === d.med);
      if (!m) return;
      openForm({
        title: `Add stock: ${m.name}`,
        fields: [{ name: 'qty', label: `Units received (now ${m.stock})`, type: 'number', min: 1, required: true, value: 30 }],
        onSubmit: (f) => {
          m.stock += Math.max(0, Number(f.qty) || 0);
          save(`Restocked ${m.name} for ${e.name}`);
        },
      });
    },
    order: (d) => openOrder(d.elder, d.med),
    'order-send': (d, el) => {
      const form = el.closest('form');
      const f = Object.fromEntries(new FormData(form));
      const shop = S.shops.find((s) => s.id === f.shop);
      if (!shop) return toast('Pick a pharmacy first.');
      const text = form.elements.preview.value;
      if (d.via === 'copy') {
        navigator.clipboard?.writeText(text);
        return toast('Message copied.');
      }
      if (!orderCtx) return;
      const medName = orderCtx.med.name;
      const subject = `Refill request: ${medName} for ${orderCtx.elder.name}`;
      let url = '';
      if (d.via === 'wa') url = pharmacy.waLink(shop.phone, text);
      if (d.via === 'sms') url = pharmacy.smsLink(shop.phone, text);
      if (d.via === 'mail') {
        if (!shop.email) return toast('This pharmacy has no email saved. Use WhatsApp or text.');
        url = pharmacy.mailLink(shop.email, subject, text);
      }
      if (d.via === 'wa' && !shop.phone) return toast('This pharmacy has no phone number saved.');
      if (d.via === 'sms' && !shop.phone) return toast('This pharmacy has no phone number saved.');
      window.open(url, '_blank', 'noopener');
      $('#modal').close();
      save(`Opened a refill request to ${shop.name} (${medName})`);
    },
    checkin: (d) => {
      const e = S.elders.find((x) => x.id === d.elder);
      if (!e) return;
      openForm({
        title: `Check in on ${e.name}`,
        fields: [
          { name: 'mood', label: 'How are they doing?', type: 'select', value: '4', options: [5, 4, 3, 2, 1].map((n) => ({ value: n, label: MOODS[n] })) },
          { name: 'appetite', label: 'Appetite', type: 'select', value: 'Good', options: ['Good', 'Fair', 'Poor'].map((x) => ({ value: x, label: x })) },
          { name: 'sleep', label: 'Sleep', type: 'select', value: 'Good', options: ['Good', 'Fair', 'Poor'].map((x) => ({ value: x, label: x })) },
          { name: 'notes', label: 'Notes', type: 'textarea', rows: 3, placeholder: 'Anything you noticed, said or need' },
        ],
        submitLabel: 'Save check-in',
        onSubmit: (f) => {
          const now = new Date();
          S.checkins.push({
            id: CC.uid('chk'),
            elderId: e.id,
            date: CC.dateISO(now),
            ts: now.toISOString(),
            mood: Number(f.mood),
            appetite: f.appetite,
            sleep: f.sleep,
            notes: f.notes.trim(),
          });
          save(`Checked in on ${e.name}`);
        },
      });
    },
    dose: (d) => {
      S.doses[d.key] = d.status;
      const time = d.key.split('|')[2];
      save(`Dose at ${time} marked ${d.status === 'taken' ? 'given' : 'skipped'}`);
    },
    'toggle-need': (d) => {
      const n = S.needs.find((x) => x.id === d.id);
      if (!n) return;
      n.done = !n.done;
      save(n.done ? `Completed: ${n.title}` : `Reopened: ${n.title}`);
    },
    'new-need': (d) => {
      const e = S.elders.find((x) => x.id === d.elder);
      if (!e) return;
      openForm({
        title: `New task for ${e.name}`,
        fields: [
          { name: 'title', label: 'What needs doing?', required: true, placeholder: 'e.g. Pick up prescriptions' },
          { name: 'category', label: 'Type', type: 'select', value: 'grocery', options: Object.entries(CATS).map(([v, l]) => ({ value: v, label: l })) },
          { name: 'due', label: 'Due (optional)', type: 'datetime-local' },
        ],
        onSubmit: (f) => {
          S.needs.push({ id: CC.uid('need'), elderId: e.id, title: f.title.trim(), category: f.category, due: f.due || '', done: false });
          save(`Added task for ${e.name}: ${f.title.trim()}`);
        },
      });
    },
    'del-need': (d) => {
      S.needs = S.needs.filter((n) => n.id !== d.id);
      save('Removed a task');
    },
    'new-family': () => openForm({
      title: 'Add to care circle',
      fields: [
        { name: 'name', label: 'Name', required: true },
        { name: 'relation', label: 'Relation', placeholder: 'e.g. Daughter, Neighbour' },
        { name: 'role', label: 'Role', type: 'select', value: 'Helper', options: ['Primary caregiver', 'Backup', 'Helper', 'Viewer'].map((x) => ({ value: x, label: x })) },
        { name: 'phone', label: 'Phone', type: 'tel' },
        { name: 'email', label: 'Email', type: 'email' },
      ],
      onSubmit: (f) => {
        S.family.push({ id: CC.uid('fam'), name: f.name.trim(), relation: f.relation.trim(), role: f.role, phone: f.phone.trim(), email: f.email.trim() });
        save(`${f.name.trim()} joined the care circle`);
      },
    }),
    'del-family': (d) => {
      if (!confirm('Remove this person from the care circle?')) return;
      S.family = S.family.filter((f) => f.id !== d.id);
      save('Removed a care circle member');
    },
    'new-shop': () => openForm({
      title: 'Add a pharmacy',
      fields: [
        { name: 'name', label: 'Name', required: true },
        { name: 'phone', label: 'Phone', type: 'tel' },
        { name: 'email', label: 'Email (for refill requests)', type: 'email' },
        { name: 'address', label: 'Address' },
      ],
      onSubmit: (f) => {
        S.shops.push({ id: CC.uid('shop'), name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim(), address: f.address.trim() });
        save(`Saved ${f.name.trim()} as a pharmacy`);
      },
    }),
    'save-shop': (d) => {
      const p = finder.results[Number(d.i)];
      if (!p) return;
      S.shops.push({ id: CC.uid('shop'), name: p.name, phone: p.phone, email: p.email, address: p.address });
      save(`Saved ${p.name} as a pharmacy`);
    },
    'del-shop': (d) => {
      if (!confirm('Remove this pharmacy?')) return;
      S.shops = S.shops.filter((s) => s.id !== d.id);
      save('Removed a pharmacy');
    },
    locate: () => useLocation(),
    'ask-chip': (d) => askAgent(d.q),
    sample: () => {
      if (S.elders.length && !confirm('Replace your current data with the sample family?')) return;
      S = CC.sampleData();
      selectedId = null;
      save();
      toast('Sample family loaded.');
    },
    export: () => {
      const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `carecircle-backup-${CC.dateISO()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    import: () => $('#import-file').click(),
    reset: () => {
      if (!confirm('Erase all CareCircle data on this device? This cannot be undone. Export a backup first if you want to keep it.')) return;
      S = CC.emptyState();
      selectedId = null;
      save();
      toast('All data erased.');
    },
  };

  function askAgent(q) {
    const question = String(q || '').trim();
    if (!question) return;
    chat.push({ from: 'user', text: question });
    chat.push({ from: 'agent', text: agent.answer(S, question) });
    chat = chat.slice(-40);
    render();
  }

  // ---------- Wiring ----------

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act], [data-nav]');
    if (!el) return;
    if (el.dataset.nav) {
      view = el.dataset.nav;
      selectedId = null;
      render();
      return;
    }
    const fn = handlers[el.dataset.act];
    if (fn) {
      e.preventDefault();
      fn(el.dataset, el);
    }
  });

  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (form.id === 'modal-form') {
      e.preventDefault();
      if (!modalSubmit) return;
      const data = Object.fromEntries(new FormData(form));
      if (modalSubmit(data) !== false) $('#modal').close();
    }
    if (form.id === 'area-form') {
      e.preventDefault();
      const area = String(new FormData(form).get('area') || '').trim();
      if (area) searchArea(area);
    }
    if (form.id === 'chat-form') {
      e.preventDefault();
      const q = String(new FormData(form).get('q') || '');
      askAgent(q);
    }
  });

  // Live preview of the refill message as the family changes the pharmacy or quantity.
  const previewUpdate = (e) => {
    if (modalInput && e.target.closest && e.target.closest('#modal-form') && e.target.name !== 'preview') {
      modalInput(e.target.form);
    }
  };
  document.addEventListener('input', previewUpdate);
  document.addEventListener('change', previewUpdate);

  $('#modal').addEventListener('close', () => {
    modalSubmit = null;
    modalInput = null;
    orderCtx = null;
    sosCtx = null;
  });

  $('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.elders)) throw new Error('not a CareCircle backup');
      S = Object.assign(CC.emptyState(), data);
      save('Restored a backup');
      toast('Backup restored.');
    } catch (err) {
      toast('That file is not a CareCircle backup.');
    }
    e.target.value = '';
  });

  // Keep the briefing fresh as time passes (skipped while a dialog is open).
  setInterval(() => {
    if (view === 'today' && !$('#modal').open) render();
  }, 60000);

  render();
})();
