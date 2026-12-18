import fs from 'node:fs';
import path from 'node:path';
import { formatIst, normaliseLooseDate, parseDateTime } from './time.js';

const SEED_FILES = ['meta', 'students', 'parents', 'coaches', 'roadmaps', 'sessions', 'progress_logs', 'faqs'];

const normaliseId = (value) => (typeof value === 'string' ? value.trim().toUpperCase() : '');

function normaliseName(raw) {
  return String(raw ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

const emptyToNull = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

function readJson(dataDir, name) {
  const file = path.join(dataDir, `${name}.json`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function indexBy(items, key) {
  return new Map(items.map((item) => [item[key], item]));
}

function buildStudents(rows) {
  return rows.map((row) => ({
    student_id: normaliseId(row.student_id),
    name: normaliseName(row.name),
    grade: row.grade,
    coach_id: normaliseId(row.coach_id),
    parent_ids: (row.parent_ids ?? []).map(normaliseId),
    status: row.status,
  }));
}

function buildPeople(rows, idKey) {
  return rows.map((row) => ({
    [idKey]: normaliseId(row[idKey]),
    name: normaliseName(row.name),
    student_ids: (row.student_ids ?? []).map(normaliseId),
  }));
}

function buildSessions(rows, warnings) {
  const sessions = new Map();
  for (const row of rows) {
    const id = normaliseId(row.session_id);
    if (sessions.has(id)) {
      warnings.push(`sessions: duplicate ${id} ignored`);
      continue;
    }
    const start = parseDateTime(row.start);
    if (!start.valid || !start.hasOffset) {
      warnings.push(`sessions: ${id} has an unreadable start time and was skipped`);
      continue;
    }
    sessions.set(id, {
      session_id: id,
      student_id: normaliseId(row.student_id),
      mentor_id: normaliseId(row.mentor_id),
      mentor_name: row.mentor_name,
      type: row.type,
      startMs: start.epochMs,
      duration_min: row.duration_min,
      status: row.status,
      summary: emptyToNull(row.summary_for_family),
    });
  }
  return sessions;
}

function buildProgress(rows, warnings) {
  const entries = [];
  for (const row of rows) {
    const date = normaliseLooseDate(row.date);
    if (!date) {
      warnings.push(`progress_logs: ${row.log_id} has an unreadable date and was skipped`);
      continue;
    }
    entries.push({ log_id: row.log_id, student_id: normaliseId(row.student_id), date, text: row.text });
  }
  return entries;
}

function buildFaqs(rows) {
  const latestByQuestion = new Map();
  for (const row of rows) {
    const key = row.question.trim().toLowerCase();
    const current = latestByQuestion.get(key);
    if (!current || row.updated_at > current.updated_at) latestByQuestion.set(key, row);
  }
  return [...latestByQuestion.values()];
}

export class DataStore {
  constructor({ dataDir, actionsLogPath }) {
    this.dataDir = dataDir;
    this.actionsLogPath = actionsLogPath;
    this.seed = Object.fromEntries(SEED_FILES.map((name) => [name, readJson(dataDir, name)]));
    this.rebuild();
    this.replayActionLog();
  }

  rebuild() {
    const warnings = [];
    const seed = structuredClone(this.seed);
    const parsedNow = parseDateTime(seed.meta.now);
    if (!parsedNow.valid || !parsedNow.hasOffset) throw new Error('meta.json "now" must be an ISO date-time with an offset');
    this.nowMs = parsedNow.epochMs;
    this.students = indexBy(buildStudents(seed.students), 'student_id');
    this.parents = indexBy(buildPeople(seed.parents, 'parent_id'), 'parent_id');
    this.coaches = indexBy(buildPeople(seed.coaches, 'coach_id'), 'coach_id');
    this.roadmaps = indexBy(seed.roadmaps.map((r) => ({ ...r, student_id: normaliseId(r.student_id) })), 'student_id');
    this.sessions = buildSessions(seed.sessions, warnings);
    this.progress = buildProgress(seed.progress_logs, warnings);
    this.faqs = buildFaqs(seed.faqs);
    this.actions = [];
    this.warnings = warnings;
  }

  get nowIso() {
    return formatIst(this.nowMs);
  }

  replayActionLog() {
    if (!fs.existsSync(this.actionsLogPath)) return;
    const lines = fs.readFileSync(this.actionsLogPath, 'utf8').split('\n').filter((line) => line.trim());
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        this.applyAction(entry);
        this.actions.push(entry);
      } catch {
        this.warnings.push('actions_log: an unreadable line was skipped during replay');
      }
    }
  }

  applyAction(entry) {
    if (entry.tool !== 'reschedule_session') return;
    const session = this.sessions.get(entry.result.session.session_id);
    const start = parseDateTime(entry.result.session.start);
    if (session && start.valid && start.hasOffset) session.startMs = start.epochMs;
  }

  nextId(tool, prefix) {
    const count = this.actions.filter((action) => action.tool === tool).length;
    return `${prefix}-${String(count + 1).padStart(4, '0')}`;
  }

  recordAction({ tool, caller, studentId, args, result }) {
    const entry = {
      action_id: `A-${String(this.actions.length + 1).padStart(4, '0')}`,
      tool,
      at: this.nowIso,
      caller_id: caller.id,
      role: caller.role,
      student_id: studentId,
      args,
      result,
    };
    fs.mkdirSync(path.dirname(this.actionsLogPath), { recursive: true });
    fs.appendFileSync(this.actionsLogPath, `${JSON.stringify(entry)}\n`, 'utf8');
    this.applyAction(entry);
    this.actions.push(entry);
    return entry;
  }

  reset() {
    fs.mkdirSync(path.dirname(this.actionsLogPath), { recursive: true });
    fs.writeFileSync(this.actionsLogPath, '', 'utf8');
    this.rebuild();
  }
}
