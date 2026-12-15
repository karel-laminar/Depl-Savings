// Week helpers (pure). Weeks run Monday through Sunday, as in the Insights exports.

// Monday of the week holding an ISO date (YYYY-MM-DD), as YYYY-MM-DD.
export function mondayOf(iso) {
  const d = new Date(iso + "T12:00:00Z"), dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
// ISO week number of a date.
export function isoWeek(iso) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const y1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - y1) / 864e5 - 3 + ((y1.getUTCDay() + 6) % 7)) / 7);
}
