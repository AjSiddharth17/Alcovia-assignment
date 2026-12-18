import { formatIst } from './time.js';

const DISPUTE_SIGNAL = /\b(pending|not submitted|not done|not complete|incomplete|not yet)\b/i;

export function studentView(student) {
  return {
    student_id: student.student_id,
    name: student.name,
    grade: student.grade,
    coach_id: student.coach_id,
    status: student.status,
  };
}

export function sessionStatus(session, nowMs) {
  const endMs = session.startMs + session.duration_min * 60 * 1000;
  if (session.status === 'scheduled' && endMs <= nowMs) return 'unconfirmed';
  return session.status;
}

export function sessionView(session, nowMs) {
  return {
    session_id: session.session_id,
    student_id: session.student_id,
    type: session.type,
    mentor_name: session.mentor_name,
    start: formatIst(session.startMs),
    duration_min: session.duration_min,
    status: sessionStatus(session, nowMs),
    summary: session.summary,
  };
}

function findDispute(milestone, roadmap, progressEntries) {
  if (milestone.status !== 'done') return null;
  const quotedTitle = `'${milestone.title.toLowerCase()}'`;
  return progressEntries.find(
    (entry) => entry.date > roadmap.updated_at
      && entry.text.toLowerCase().includes(quotedTitle)
      && DISPUTE_SIGNAL.test(entry.text),
  ) ?? null;
}

export function roadmapView(roadmap, progressEntries) {
  return {
    student_id: roadmap.student_id,
    updated_at: roadmap.updated_at,
    goals: roadmap.goals.map((goal) => ({
      goal_id: goal.goal_id,
      title: goal.title,
      milestones: goal.milestones.map((milestone) => {
        const view = {
          milestone_id: milestone.milestone_id,
          title: milestone.title,
          status: milestone.status,
          due_date: milestone.due_date,
        };
        const dispute = findDispute(milestone, roadmap, progressEntries);
        if (!dispute) return view;
        return {
          ...view,
          status: 'disputed',
          status_note: `The roadmap (updated ${roadmap.updated_at}) marks this as done, but progress log ${dispute.log_id} on ${dispute.date} says: "${dispute.text}" Treat it as not confirmed and suggest checking with the coach.`,
        };
      }),
    })),
  };
}

export const progressView = (entry) => ({
  log_id: entry.log_id,
  student_id: entry.student_id,
  date: entry.date,
  text: entry.text,
});

export const faqView = (faq) => ({
  faq_id: faq.faq_id,
  question: faq.question,
  answer: faq.answer,
  updated_at: faq.updated_at,
});
