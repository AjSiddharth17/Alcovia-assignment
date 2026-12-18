import { accessibleStudents } from '../access.js';
import { studentView } from '../views.js';
import { objectSchema } from './schema.js';

function matchesName(student, query) {
  const name = student.name.toLowerCase();
  const nameWords = name.split(/\s+/);
  const queryWords = query.toLowerCase().split(/\s+/).filter(Boolean);
  return name.includes(query.toLowerCase()) || queryWords.every((q) => nameWords.some((w) => w.startsWith(q)));
}

export default {
  name: 'list_students',
  description: [
    'Returns the students this user can act for. Teens get themselves, parents get their children and coaches get their assigned students.',
    'Use it to turn a name into a student_id before calling anything else. If two students match, ask the user which one they mean.',
    'An empty list means no linked student has that name.',
  ].join(' '),
  schema: objectSchema({
    name: {
      type: 'string',
      minLength: 1,
      maxLength: 100,
      pattern: '\\S',
      description: 'Optional full or partial student name, e.g. "Diya" or "kapoor".',
    },
  }),
  handler({ store, caller }, args) {
    const query = args.name?.trim();
    const students = accessibleStudents(store, caller)
      .filter((student) => !query || matchesName(student, query))
      .sort((a, b) => a.student_id.localeCompare(b.student_id))
      .map(studentView);
    return { students };
  },
};
