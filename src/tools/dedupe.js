const sameContent = (a, b) => Object.keys(b).every((key) => String(a?.[key] ?? '').toLowerCase() === String(b[key]).toLowerCase());

export function findDuplicateAction(store, tool, caller, studentId, content) {
  return store.actions.find(
    (action) => action.tool === tool
      && action.caller_id === caller.id
      && action.role === caller.role
      && action.student_id === studentId
      && sameContent(action.args, content),
  ) ?? null;
}
