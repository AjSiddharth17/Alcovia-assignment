import { assertToolAllowed, resolveStudent } from '../access.js';
import { nonBlankText, objectSchema, studentIdProperty } from './schema.js';
import { findDuplicateAction } from './dedupe.js';

export default {
  name: 'escalate_to_coach',
  description: [
    'Creates a follow-up task for the student\'s coach. Teens and parents can use it; coaches can\'t.',
    'Use it when the user needs a person, for example to change mentor, after a refused reschedule, for a payment question or a worry about the student.',
    'reason is a short label such as "mentor_change". summary should tell the coach who asked and what they need.',
    'Sending the same escalation twice won\'t create a second task.',
  ].join(' '),
  schema: objectSchema({
    student_id: studentIdProperty,
    reason: nonBlankText(60, 'Short snake_case label for the escalation, e.g. "mentor_change".'),
    summary: nonBlankText(2000, 'What the coach needs to know: who asked and what they want.'),
  }, ['reason', 'summary']),
  handler({ store, caller }, args) {
    assertToolAllowed(caller, 'escalate_to_coach');
    const student = resolveStudent(store, caller, args.student_id);
    const content = { reason: args.reason.trim(), summary: args.summary.trim() };
    const duplicate = findDuplicateAction(store, 'escalate_to_coach', caller, student.student_id, content);
    if (duplicate) return duplicate.result;

    const task = {
      task_id: store.nextId('escalate_to_coach', 'T'),
      student_id: student.student_id,
      coach_id: student.coach_id,
      reason: content.reason,
    };
    store.recordAction({ tool: 'escalate_to_coach', caller, studentId: student.student_id, args: content, result: { task } });
    return { task };
  },
};
