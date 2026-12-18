const IST_OFFSET_MINUTES = 330;
const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;

const DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?$/;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_FIRST_DATE_PATTERN = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

const pad = (value, width = 2) => String(value).padStart(width, '0');

function isRealDate(year, month, day) {
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

function offsetToMinutes(offset) {
  if (offset === 'Z') return 0;
  const sign = offset.startsWith('-') ? -1 : 1;
  const digits = offset.slice(1).replace(':', '');
  const hours = Number(digits.slice(0, 2));
  const minutes = Number(digits.slice(2, 4));
  if (hours > 14 || minutes > 59) return null;
  return sign * (hours * 60 + minutes);
}

export function parseDateTime(text) {
  if (typeof text !== 'string') return { valid: false };
  const match = DATE_TIME_PATTERN.exec(text.trim());
  if (!match) return { valid: false };
  const [, y, mo, d, h, mi, s = '00', offset] = match;
  const [year, month, day, hour, minute, second] = [y, mo, d, h, mi, s].map(Number);
  if (!isRealDate(year, month, day) || hour > 23 || minute > 59 || second > 59) return { valid: false };
  if (!offset) return { valid: true, hasOffset: false };
  const offsetMinutes = offsetToMinutes(offset);
  if (offsetMinutes === null) return { valid: false };
  const epochMs = Date.UTC(year, month - 1, day, hour, minute, second) - offsetMinutes * MINUTE_MS;
  return { valid: true, hasOffset: true, epochMs };
}

export function parseIsoDate(text) {
  if (typeof text !== 'string') return null;
  const match = ISO_DATE_PATTERN.exec(text.trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  return isRealDate(year, month, day) ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

export function normaliseLooseDate(text) {
  const iso = parseIsoDate(text);
  if (iso) return iso;
  const match = DAY_FIRST_DATE_PATTERN.exec(String(text ?? '').trim());
  if (!match) return null;
  const [day, month, year] = match.slice(1).map(Number);
  return isRealDate(year, month, day) ? `${year}-${pad(month)}-${pad(day)}` : null;
}

function istParts(epochMs) {
  const shifted = new Date(epochMs + IST_OFFSET_MINUTES * MINUTE_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

export function formatIst(epochMs) {
  const p = istParts(epochMs);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}+05:30`;
}

export function istDate(epochMs) {
  const p = istParts(epochMs);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function istMonthKey(epochMs) {
  const p = istParts(epochMs);
  return `${p.year}-${pad(p.month)}`;
}

export function istMonthDay(epochMs) {
  const p = istParts(epochMs);
  return { month: p.month, day: p.day };
}
