import { resolveStudent } from '../access.js';
import { nonBlankText, objectSchema, studentIdProperty } from './schema.js';
import { findDuplicateAction } from './dedupe.js';

export default {
  name: 'log_feedback',
  description: [
    'Records feedback or a complaint against a student\'s record. Put the user\'s own words in text.',
    'Nobody is notified, so if the user wants a reply, escalate to the coach as well.',
  ].join(' '),
  schema: objectSchema({
    student_id: studentIdProperty,
    text: nonBlankText(2000, 'The feedback, in the user\'s own words.'),
  }, ['text']),
  handler({ store, caller }, args) {
    const student = resolveStudent(store, caller, args.student_id);
    const content = { text: args.text.trim() };
    const duplicate = findDuplicateAction(store, 'log_feedback', caller, student.student_id, content);
    if (duplicate) return duplicate.result;

    const feedback = { feedback_id: store.nextId('log_feedback', 'FB'), student_id: student.student_id };
    store.recordAction({ tool: 'log_feedback', caller, studentId: student.student_id, args: content, result: { feedback } });
    return { feedback };
  },
};
