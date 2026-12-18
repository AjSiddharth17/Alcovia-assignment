import { resolveStudent } from '../access.js';
import { sessionView } from '../views.js';
import { objectSchema, studentIdProperty } from './schema.js';

const isUpcoming = (session, nowMs) => session.status === 'scheduled' && session.startMs > nowMs;
const isPast = (session, nowMs) => session.startMs <= nowMs;

export default {
  name: 'list_sessions',
  description: [
    'Returns a student\'s sessions, earliest first, with times in IST.',
    'Use status "upcoming" for the next session or "past" for ones already held. Leave it out to get everything, cancelled sessions included.',
    '"unconfirmed" means the time has passed but nobody recorded whether the session happened.',
    'summary is the note shared with the family, or null if there isn\'t one.',
  ].join(' '),
  schema: objectSchema({
    student_id: studentIdProperty,
    status: {
      type: 'string',
      enum: ['upcoming', 'past'],
      description: 'Optional. "upcoming" or "past". Omit to list all sessions.',
    },
  }),
  handler({ store, caller }, args) {
    const student = resolveStudent(store, caller, args.student_id);
    const { nowMs } = store;
    const keep = { upcoming: isUpcoming, past: isPast }[args.status] ?? (() => true);
    const sessions = [...store.sessions.values()]
      .filter((session) => session.student_id === student.student_id && keep(session, nowMs))
      .sort((a, b) => a.startMs - b.startMs || a.session_id.localeCompare(b.session_id))
      .map((session) => sessionView(session, nowMs));
    return { sessions };
  },
};
