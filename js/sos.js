/*
 * CareCircle · sos.js
 * Builds the emergency message and the map link. Pure functions, no DOM.
 * A web page cannot dial or send by itself. The SOS panel opens the phone's own
 * call and message apps, and a person presses send.
 */
(function (root) {
  'use strict';

  const CC = root.CC;

  function mapsLink(lat, lon) {
    return `https://www.google.com/maps?q=${Number(lat).toFixed(5)},${Number(lon).toFixed(5)}`;
  }

  function medicinesLine(elder) {
    if (!elder.medications || !elder.medications.length) return 'none recorded';
    return elder.medications
      .map((m) => `${m.name}${m.dose ? ` ${m.dose}` : ''} at ${(m.times || []).join(', ')}`)
      .join('; ');
  }

  // The text the family receives. Short, plain, and complete enough for a paramedic to act on.
  function sosText(elder, { location = null, locationNote = '', when = '', sender = '' } = {}) {
    const lines = [
      `EMERGENCY: ${elder.name} may need help now.`,
      `Address: ${elder.address || 'not on file'}`,
      location
        ? `Last known location: ${mapsLink(location.lat, location.lon)}`
        : `Location: ${locationNote || 'not available'}`,
      `Conditions: ${(elder.conditions || []).join(', ') || 'none recorded'}`,
      `Allergies: ${(elder.allergies || []).join(', ') || 'none recorded'}`,
      `Medicines: ${medicinesLine(elder)}`,
      `Doctor: ${[elder.doctor?.name, elder.doctor?.phone].filter(Boolean).join(' ') || 'not on file'}`,
    ];
    if (sender || when) lines.push(`Sent by ${sender || 'CareCircle'}${when ? ` at ${when}` : ''}`);
    return lines.join('\n');
  }

  root.CC = root.CC || {};
  root.CC.sos = { sosText, mapsLink, medicinesLine };
})(typeof globalThis !== 'undefined' ? globalThis : window);
