import { resolveStudent } from '../access.js';
import { invalidRequest } from '../errors.js';
import { parseIsoDate } from '../time.js';
import { progressView } from '../views.js';
import { objectSchema, studentIdProperty } from './schema.js';

const dateProperty = (description) => ({ type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description });

function readDate(value, field) {
  if (value === undefined) return null;
  const date = parseIsoDate(value);
  if (!date) throw invalidRequest(`${field} must be a real calendar date in YYYY-MM-DD format.`);
  return date;
}

export default {
  name: 'get_progress',
  description: [
    'Returns the coach\'s dated progress notes for a student, oldest first.',
    'from and to are optional dates (YYYY-MM-DD) and both are inclusive.',
    'An empty list means nothing was logged in that range.',
  ].join(' '),
  schema: objectSchema({
    student_id: studentIdProperty,
    from: dateProperty('Optional start date, inclusive, YYYY-MM-DD.'),
    to: dateProperty('Optional end date, inclusive, YYYY-MM-DD.'),
  }),
  handler({ store, caller }, args) {
    const student = resolveStudent(store, caller, args.student_id);
    const from = readDate(args.from, 'from');
    const to = readDate(args.to, 'to');
    if (from && to && from > to) throw invalidRequest(`"from" (${from}) is after "to" (${to}).`);
    const entries = store.progress
      .filter((entry) => entry.student_id === student.student_id)
      .filter((entry) => (!from || entry.date >= from) && (!to || entry.date <= to))
      .sort((a, b) => a.date.localeCompare(b.date) || a.log_id.localeCompare(b.log_id))
      .map(progressView);
    return { entries };
  },
};
