/*
 * CareCircle · pharmacy.js
 * Finds nearby pharmacies (OpenStreetMap data, no API key) and builds refill
 * requests. Nothing is sent automatically: messages open in the family's own
 * WhatsApp, SMS or email app, and a person taps send.
 */
(function (root) {
  'use strict';

  const CC = root.CC || {};
  const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
  const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

  const toRad = (d) => (d * Math.PI) / 180;

  // Great-circle distance between two { lat, lon } points, in km.
  function distanceKm(a, b) {
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // Turns a typed area ("Brooklyn, NY") into coordinates.
  async function geocode(query) {
    const res = await fetch(`${NOMINATIM_URL}?format=json&limit=1&q=${encodeURIComponent(query)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error('The address lookup is unavailable right now. Try again shortly.');
    const [hit] = await res.json();
    return hit ? { lat: Number(hit.lat), lon: Number(hit.lon) } : null;
  }

  // Pharmacies within radiusM metres of the centre, nearest first.
  async function findNearby(center, radiusM = 4000) {
    const { lat, lon } = center;
    const around = `(around:${radiusM},${lat},${lon})`;
    const query = `[out:json][timeout:20];(node["amenity"="pharmacy"]${around};way["amenity"="pharmacy"]${around};);out center 40;`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`The pharmacy map service is busy (${res.status}). Try again in a moment.`);
      const { elements = [] } = await res.json();
      return elements
        .map((el) => {
          const p = el.center || el;
          const t = el.tags || {};
          const address = [t['addr:housenumber'], t['addr:street'], t['addr:city']].filter(Boolean).join(' ');
          return {
            id: `osm-${el.type}-${el.id}`,
            name: t.name || 'Unnamed pharmacy',
            phone: t.phone || t['contact:phone'] || '',
            email: t.email || t['contact:email'] || '',
            address,
            hours: t.opening_hours || '',
            lat: p.lat,
            lon: p.lon,
            distanceKm: distanceKm({ lat, lon }, p),
          };
        })
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .sort((a, b) => a.distanceKm - b.distanceKm);
    } finally {
      clearTimeout(timer);
    }
  }

  // The refill request a family member sends to a pharmacy.
  function refillMessage({ elder, med, qty, shopName, requester }) {
    return [
      `Hello${shopName ? ` ${shopName}` : ''}, I would like to request a refill.`,
      '',
      `Patient: ${elder.name}${elder.age ? ` (age ${elder.age})` : ''}`,
      `Medicine: ${med.name}${med.dose ? ` ${med.dose}` : ''}`,
      `Quantity: ${qty} units`,
      `Prescriber: ${elder.doctor?.name || 'see prescription on file'}${elder.doctor?.phone ? ` · ${elder.doctor.phone}` : ''}`,
      `Allergies: ${(elder.allergies || []).join(', ') || 'none recorded'}`,
      '',
      `Please confirm stock and a pickup time, or delivery to ${elder.address || 'the address on file'}.`,
      'If a new prescription is needed, let us know and we will arrange it with the doctor.',
      '',
      `Contact: ${requester || 'family caregiver'}. Thank you!`,
    ].join('\n');
  }

  const digits = (p) => String(p || '').replace(/\D/g, '');
  const waLink = (phone, text = '') => `https://wa.me/${digits(phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  const smsLink = (phone, text = '') => `sms:${String(phone || '').replace(/\s/g, '')}${text ? `?&body=${encodeURIComponent(text)}` : ''}`;
  const mailLink = (email, subject, body) => `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  root.CC = CC;
  root.CC.pharmacy = { distanceKm, geocode, findNearby, refillMessage, waLink, smsLink, mailLink };
})(typeof globalThis !== 'undefined' ? globalThis : window);
