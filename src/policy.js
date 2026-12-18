import { HOUR_MS, istMonthDay } from './time.js';

export const RESCHEDULE_POLICY = Object.freeze({
  minimumNoticeHours: 12,
  maximumPerStudentPerMonth: 3,
  source: 'FAQ F017 (updated 2026-09-01), which supersedes F002',
});

export const WINTER_BREAK = Object.freeze({
  label: '30 Dec to 3 Jan',
  source: 'FAQ F016',
});

export const minimumNoticeMs = () => RESCHEDULE_POLICY.minimumNoticeHours * HOUR_MS;

export function isInWinterBreak(epochMs) {
  const { month, day } = istMonthDay(epochMs);
  return (month === 12 && day >= 30) || (month === 1 && day <= 3);
}

export function overlaps(startA, durationMinA, startB, durationMinB) {
  const endA = startA + durationMinA * 60 * 1000;
  const endB = startB + durationMinB * 60 * 1000;
  return startA < endB && startB < endA;
}
