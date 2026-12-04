// Dates for sessions and logs. The server stores times in UTC, mostly as
// 'YYYY-MM-DD HH:MM:SS' with no zone; read as-is the browser would take that as
// local time, and evening workouts would show the next day.

export function parseUtc(ts) {
  if (!ts) return null;
  const s = String(ts);
  const d = new Date(/[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
  return isNaN(d) ? null : d;
}

// 12-3-2026 (the date on this device)
export function dateText(ts) {
  const d = parseUtc(ts);
  return d ? `${d.getMonth() + 1}-${d.getDate()}-${d.getFullYear()}` : '';
}

// "Session 12-3-2026". When the same workout has more than one session that
// day (pass its sessions as siblings), the start time is added to tell them apart.
export function sessionLabel(session, siblings = []) {
  const d = parseUtc(session?.started_at);
  if (!d) return 'Session';
  const sameDay = siblings.filter(o => parseUtc(o.started_at)?.toDateString() === d.toDateString()).length > 1;
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `Session ${dateText(session.started_at)}${sameDay ? `, ${time}` : ''}`;
}

// For <input type="date">: the stored time as YYYY-MM-DD on this device
export function toDateInput(ts) {
  const d = parseUtc(ts);
  if (!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// From <input type="date">: noon that day on this device, so the date reads the
// same everywhere (midnight UTC would be the evening before here)
export function fromDateInput(value) {
  return value ? new Date(`${value}T12:00:00`).toISOString() : null;
}
