import { resolveStudent } from '../access.js';
import { notFound } from '../errors.js';
import { roadmapView } from '../views.js';
import { objectSchema, studentIdProperty } from './schema.js';

export default {
  name: 'get_roadmap',
  description: [
    'Returns a student\'s goals and milestones, each with a status and due date.',
    'A "disputed" milestone is marked done on the roadmap, but a later progress note says it isn\'t, so don\'t call it finished.',
    'not_found means no roadmap has been set up yet.',
  ].join(' '),
  schema: objectSchema({ student_id: studentIdProperty }),
  handler({ store, caller }, args) {
    const student = resolveStudent(store, caller, args.student_id);
    const roadmap = store.roadmaps.get(student.student_id);
    if (!roadmap) {
      throw notFound(`No roadmap has been created yet for ${student.name} (${student.student_id}). Do not describe goals or milestones for this student; suggest asking the coach.`);
    }
    const progress = store.progress.filter((entry) => entry.student_id === student.student_id);
    return roadmapView(roadmap, progress);
  },
};
