import { forbidden, invalidRequest, needsClarification, notFound } from './errors.js';

export const ROLES = Object.freeze(['teen', 'parent', 'coach']);

const ROLES_ALLOWED_BY_TOOL = Object.freeze({
  escalate_to_coach: ['teen', 'parent'],
});

const normaliseId = (value) => value.trim().toUpperCase();

export function resolveCaller(store, callerId, role) {
  if (typeof callerId !== 'string' || callerId.trim() === '') {
    throw invalidRequest('caller_id is required and must be a non-empty string.');
  }
  if (!ROLES.includes(role)) {
    throw invalidRequest(`role must be one of: ${ROLES.join(', ')}.`);
  }
  const id = normaliseId(callerId);
  const directory = { teen: store.students, parent: store.parents, coach: store.coaches }[role];
  if (!directory.has(id)) {
    throw forbidden('The caller identity is not recognised for this role. No data can be returned.');
  }
  return { id, role };
}

export function assertToolAllowed(caller, toolName) {
  const allowed = ROLES_ALLOWED_BY_TOOL[toolName];
  if (allowed && !allowed.includes(caller.role)) {
    throw forbidden(`The ${toolName} tool is not available to the ${caller.role} role.`);
  }
}

export function accessibleStudentIds(store, caller) {
  if (caller.role === 'teen') return [caller.id];
  if (caller.role === 'parent') {
    const parent = store.parents.get(caller.id);
    return parent.student_ids.filter((sid) => store.students.get(sid)?.parent_ids.includes(caller.id));
  }
  const coach = store.coaches.get(caller.id);
  return coach.student_ids.filter((sid) => store.students.get(sid)?.coach_id === caller.id);
}

export function accessibleStudents(store, caller) {
  return accessibleStudentIds(store, caller).map((sid) => store.students.get(sid));
}

export function resolveStudent(store, caller, rawStudentId) {
  if (rawStudentId === undefined || rawStudentId === null) {
    const students = accessibleStudents(store, caller);
    if (students.length === 1) return students[0];
    if (students.length === 0) throw forbidden('This caller is not linked to any student.');
    const options = students.map((s) => `${s.student_id} (${s.name})`).join(', ');
    throw needsClarification(`student_id is required because this caller can act for more than one student: ${options}. Ask the user which one they mean.`);
  }
  const studentId = normaliseId(rawStudentId);
  if (!store.students.has(studentId)) {
    throw notFound(`No student with id ${studentId} exists. Use list_students to find the right id.`);
  }
  if (!accessibleStudentIds(store, caller).includes(studentId)) {
    throw forbidden(`This caller is not allowed to see or act for student ${studentId}.`);
  }
  return store.students.get(studentId);
}
