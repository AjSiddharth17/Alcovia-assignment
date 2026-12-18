import { resolveStudent } from '../access.js';
import { invalidRequest, needsClarification, notFound } from '../errors.js';
import { RESCHEDULE_POLICY, WINTER_BREAK, isInWinterBreak, minimumNoticeMs, overlaps } from '../policy.js';
import { formatIst, istMonthKey, parseDateTime } from '../time.js';
import { sessionView } from '../views.js';
import { objectSchema } from './schema.js';

function parseNewStart(value) {
  const parsed = parseDateTime(value);
  if (!parsed.valid) {
    throw invalidRequest('new_datetime must be an ISO 8601 date-time such as "2026-12-28T17:30:00+05:30".');
  }
  if (!parsed.hasOffset) {
    throw needsClarification('new_datetime has no timezone. Confirm the time zone with the user (sessions run in IST) and resend it with an offset such as +05:30.');
  }
  return parsed.epochMs;
}

function assertSessionCanMove(session, student, nowMs) {
  if (student.status !== 'active') {
    throw invalidRequest(`${student.name}'s programme is ${student.status}, so sessions cannot be rescheduled. Suggest contacting the coach.`);
  }
  if (session.status !== 'scheduled') {
    throw invalidRequest(`Session ${session.session_id} is ${session.status} and cannot be rescheduled.`);
  }
  if (session.startMs <= nowMs) {
    throw invalidRequest(`Session ${session.session_id} was due at ${formatIst(session.startMs)}, which has already passed, so it cannot be rescheduled.`);
  }
  if (session.startMs - nowMs < minimumNoticeMs()) {
    throw invalidRequest(`Session ${session.session_id} starts at ${formatIst(session.startMs)}. Sessions can only be rescheduled with at least ${RESCHEDULE_POLICY.minimumNoticeHours} hours' notice, so this one cannot be moved now. Suggest contacting the coach.`);
  }
}

function assertNewTimeAllowed(store, session, newStartMs) {
  const { nowMs } = store;
  if (newStartMs === session.startMs) {
    throw invalidRequest(`Session ${session.session_id} is already at ${formatIst(newStartMs)}.`);
  }
  if (newStartMs - nowMs < minimumNoticeMs()) {
    throw invalidRequest(`The new time must be at least ${RESCHEDULE_POLICY.minimumNoticeHours} hours from now (now is ${store.nowIso}).`);
  }
  const newEndMs = newStartMs + session.duration_min * 60 * 1000 - 1;
  if (isInWinterBreak(newStartMs) || isInWinterBreak(newEndMs)) {
    throw invalidRequest(`There are no sessions during the winter break (${WINTER_BREAK.label}). Ask the user for a different date.`);
  }
  const others = [...store.sessions.values()].filter(
    (other) => other.session_id !== session.session_id && other.status === 'scheduled'
      && overlaps(newStartMs, session.duration_min, other.startMs, other.duration_min),
  );
  const ownClash = others.find((other) => other.student_id === session.student_id);
  if (ownClash) {
    throw invalidRequest(`The new time clashes with the student's session ${ownClash.session_id} at ${formatIst(ownClash.startMs)}. Ask the user for another time.`);
  }
  if (others.some((other) => other.mentor_id === session.mentor_id)) {
    throw invalidRequest(`${session.mentor_name} is already booked at that time. Ask the user for another time.`);
  }
}

function assertMonthlyLimit(store, studentId) {
  const monthKey = istMonthKey(store.nowMs);
  const used = store.actions.filter(
    (action) => action.tool === 'reschedule_session' && action.student_id === studentId
      && istMonthKey(parseDateTime(action.at).epochMs) === monthKey,
  ).length;
  if (used >= RESCHEDULE_POLICY.maximumPerStudentPerMonth) {
    throw invalidRequest(`This student has already rescheduled ${used} sessions this month, the maximum allowed is ${RESCHEDULE_POLICY.maximumPerStudentPerMonth}. Suggest contacting the coach.`);
  }
}

export default {
  name: 'reschedule_session',
  description: [
    'Moves a session to a new time. Only call it once the user has confirmed which session and the exact new time.',
    'new_datetime needs a timezone, for example 2026-12-28T17:30:00+05:30.',
    `The move is refused if the session or the new time is less than ${RESCHEDULE_POLICY.minimumNoticeHours} hours away, the new time falls in the winter break (${WINTER_BREAK.label}) or clashes with another booking, the student has already moved ${RESCHEDULE_POLICY.maximumPerStudentPerMonth} sessions this month, or the programme is paused.`,
    'When it\'s refused, tell the user why instead of picking another time yourself.',
  ].join(' '),
  schema: objectSchema({
    session_id: { type: 'string', minLength: 1, maxLength: 20, description: 'Session id from list_sessions, e.g. "S005".' },
    new_datetime: { type: 'string', minLength: 1, maxLength: 40, description: 'New start time, ISO 8601 with offset, e.g. "2026-12-28T17:30:00+05:30".' },
  }, ['session_id', 'new_datetime']),
  handler({ store, caller }, args) {
    const sessionId = args.session_id.trim().toUpperCase();
    const session = store.sessions.get(sessionId);
    if (!session) throw notFound(`No session with id ${sessionId} exists. Use list_sessions to find the right id.`);
    const student = resolveStudent(store, caller, session.student_id);
    assertSessionCanMove(session, student, store.nowMs);
    const newStartMs = parseNewStart(args.new_datetime);
    assertNewTimeAllowed(store, session, newStartMs);
    assertMonthlyLimit(store, student.student_id);

    const updated = sessionView({ ...session, startMs: newStartMs }, store.nowMs);
    store.recordAction({
      tool: 'reschedule_session',
      caller,
      studentId: student.student_id,
      args: { session_id: sessionId, new_datetime: args.new_datetime, previous_start: formatIst(session.startMs) },
      result: { session: updated },
    });
    return { session: updated };
  },
};
