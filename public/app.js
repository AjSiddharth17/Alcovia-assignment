const ACTION_TOOLS = new Set(['reschedule_session', 'escalate_to_coach', 'log_feedback']);
const CHECKS_KEY = 'alcovia.checks.v1';
const TOKEN_KEY = 'alcovia.resetToken';

const EXAMPLE_CHECKS = [
  { name: 'A parent sees only their own child', tool: 'list_students', role: 'parent', caller_id: 'P001', args: {}, expect: 'ok', contains: 'ST001' },
  { name: 'A parent cannot read another family\'s roadmap', tool: 'get_roadmap', role: 'parent', caller_id: 'P001', args: { student_id: 'ST002' }, expect: 'forbidden', contains: '' },
  { name: 'A parent id cannot pose as a teen', tool: 'list_students', role: 'teen', caller_id: 'P001', args: {}, expect: 'forbidden', contains: '' },
  { name: 'A parent of two must say which child', tool: 'list_sessions', role: 'parent', caller_id: 'P004', args: {}, expect: 'needs_clarification', contains: '' },
  { name: 'S006 is reported as unconfirmed, not scheduled', tool: 'list_sessions', role: 'teen', caller_id: 'ST002', args: { status: 'past' }, expect: 'ok', contains: 'unconfirmed' },
  { name: 'Internal notes never reach a parent', tool: 'list_sessions', role: 'parent', caller_id: 'P003', args: { student_id: 'ST003' }, expect: 'ok', contains: 'Presented app wireframes' },
  { name: 'The contradicted milestone is flagged as disputed', tool: 'get_roadmap', role: 'parent', caller_id: 'P002', args: { student_id: 'ST002' }, expect: 'ok', contains: 'disputed' },
  { name: 'ST015 has no roadmap yet', tool: 'get_roadmap', role: 'teen', caller_id: 'ST015', args: {}, expect: 'not_found', contains: '' },
  { name: 'Internal FAQs are hidden from parents', tool: 'search_faqs', role: 'parent', caller_id: 'P001', args: { query: 'escalation SLA' }, expect: 'ok', contains: '"results":[]' },
  { name: 'A session 90 minutes away cannot be moved', tool: 'reschedule_session', role: 'teen', caller_id: 'ST007', args: { session_id: 'S007', new_datetime: '2026-12-28T17:00:00+05:30' }, expect: 'invalid_request', contains: '12 hours' },
  { name: 'No sessions in the winter break', tool: 'reschedule_session', role: 'parent', caller_id: 'P004', args: { session_id: 'S003', new_datetime: '2026-12-31T17:00:00+05:30' }, expect: 'invalid_request', contains: 'winter break' },
  { name: 'A valid reschedule succeeds', tool: 'reschedule_session', role: 'parent', caller_id: 'P014', args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' }, expect: 'ok', contains: '2026-12-28T17:30:00+05:30' },
  { name: 'Coaches cannot escalate to themselves', tool: 'escalate_to_coach', role: 'coach', caller_id: 'C02', args: { student_id: 'ST009', reason: 'other', summary: 'Test' }, expect: 'forbidden', contains: '' },
];

const state = {
  tools: [],
  identities: null,
  role: 'parent',
  callerId: '',
  currentTool: null,
  lastExchange: null,
  checks: [],
  editingCheck: null,
  suiteResult: null,
};

const $ = (selector) => document.querySelector(selector);

function el(tag, attributes = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') node.textContent = value;
    else if (key === 'className') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function toast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.hidden = true; }, 3200);
}

async function api(method, path, body, headers = {}) {
  const response = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = { ok: false, error: { code: 'invalid_request', message: `The server returned a non-JSON response (HTTP ${response.status}).` } };
  }
  return { status: response.status, body: payload };
}

function highlightJson(value) {
  const escaped = JSON.stringify(value, null, 2)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped.replace(/("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (match, string, colon, keyword) => {
    if (string) return colon ? `<span class="k">${string}</span>${colon}` : `<span class="s">${string}</span>`;
    if (keyword) return `<span class="b">${keyword}</span>`;
    return `<span class="n">${match}</span>`;
  });
}

const allStudents = () => state.identities?.teen ?? [];
const studentName = (id) => allStudents().find((student) => student.id === id)?.name ?? id;

function currentCaller() {
  const custom = $('#caller-custom').value.trim();
  return { caller_id: custom || state.callerId, role: state.role };
}

function linkedStudentIds() {
  const { caller_id: callerId, role } = currentCaller();
  const person = state.identities?.[role]?.find((entry) => entry.id === callerId.toUpperCase());
  return person?.student_ids ?? [];
}

function renderIdentity() {
  const { caller_id: callerId, role } = currentCaller();
  const person = state.identities?.[role]?.find((entry) => entry.id === callerId.toUpperCase());
  if (!person) {
    $('#identity-name').textContent = callerId || 'Nobody';
    $('#identity-detail').textContent = `No ${role} has this id, so every call should be refused as forbidden.`;
    return;
  }
  $('#identity-name').textContent = person.name;
  const children = person.student_ids.map(studentName);
  const detail = {
    teen: `Teen, ${person.id}. Can only see their own records.`,
    parent: `Parent ${person.id} of ${children.join(' and ')}.`,
    coach: `Coach ${person.id} for ${children.length} students: ${children.join(', ')}.`,
  }[role];
  $('#identity-detail').textContent = detail;
}

function fillCallerSelect() {
  const select = $('#caller-select');
  select.replaceChildren(...(state.identities?.[state.role] ?? []).map((person) => el('option', { value: person.id, text: `${person.name} (${person.id})` })));
  state.callerId = select.value;
  renderIdentity();
}

function bindIdentity() {
  $('#role-select').addEventListener('change', (event) => {
    state.role = event.target.value;
    fillCallerSelect();
    refreshToolForm();
  });
  $('#caller-select').addEventListener('change', (event) => {
    state.callerId = event.target.value;
    $('#caller-custom').value = '';
    renderIdentity();
    refreshToolForm();
  });
  $('#caller-custom').addEventListener('input', () => {
    renderIdentity();
    refreshToolForm();
  });
  $('#reset-button').addEventListener('click', resetData);
}

async function resetData({ quiet = false } = {}) {
  const token = sessionStorage.getItem(TOKEN_KEY);
  let result = await api('POST', '/reset', {}, token ? { 'x-reset-token': token } : {});
  if (result.status === 403) {
    const entered = window.prompt('This deployment needs a reset token. Enter it to reset the data:');
    if (!entered) return false;
    sessionStorage.setItem(TOKEN_KEY, entered);
    result = await api('POST', '/reset', {}, { 'x-reset-token': entered });
  }
  if (!result.body.ok) {
    toast(result.body.error?.message ?? 'Reset failed.');
    return false;
  }
  if (quiet) return true;
  toast('Data reset to the original dataset. The action log is empty.');
  refreshToolForm();
  loadLog();
  return true;
}

function bindTabs() {
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    tab.addEventListener('click', () => showTab(tab.dataset.tab));
  }
}

function showTab(name) {
  for (const tab of document.querySelectorAll('[role="tab"]')) tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
  for (const panel of document.querySelectorAll('[role="tabpanel"]')) panel.hidden = panel.id !== `tab-${name}`;
  if (name === 'log') loadLog();
}

function renderToolList() {
  const make = (tool) => el('li', {}, el('button', {
    type: 'button',
    text: tool.name,
    'aria-current': String(state.currentTool?.name === tool.name),
    onClick: () => selectTool(tool.name),
  }));
  $('#read-tools').replaceChildren(...state.tools.filter((tool) => !ACTION_TOOLS.has(tool.name)).map(make));
  $('#action-tools').replaceChildren(...state.tools.filter((tool) => ACTION_TOOLS.has(tool.name)).map(make));
}

function selectTool(name) {
  state.currentTool = state.tools.find((tool) => tool.name === name);
  renderToolList();
  $('#tool-title').textContent = state.currentTool.name;
  $('#tool-description').textContent = state.currentTool.description;
  $('#use-raw').checked = false;
  refreshToolForm();
}

function studentField(name, schema, required) {
  const listId = `list-${name}`;
  const linked = linkedStudentIds();
  const options = [...allStudents()].sort((a, b) => Number(linked.includes(b.id)) - Number(linked.includes(a.id)));
  const input = el('input', { id: `field-${name}`, name, list: listId, autocomplete: 'off', placeholder: required ? 'ST001' : 'Leave empty to use the default student' });
  if (linked.length === 1 && required) input.value = linked[0];
  const datalist = el('datalist', { id: listId }, options.map((student) => el('option', { value: student.id, label: `${student.name}${linked.includes(student.id) ? ' (linked to you)' : ' (not linked)'}` })));
  return [input, datalist];
}

function sessionField(name) {
  const listId = `list-${name}`;
  const input = el('input', { id: `field-${name}`, name, list: listId, autocomplete: 'off', placeholder: 'S005' });
  const datalist = el('datalist', { id: listId });
  loadSessionOptions(datalist);
  return [input, datalist];
}

async function loadSessionOptions(datalist) {
  const caller = currentCaller();
  const options = [];
  for (const studentId of linkedStudentIds()) {
    const { body } = await api('POST', '/tools/list_sessions', { ...caller, args: { student_id: studentId, status: 'upcoming' } });
    for (const session of body.data?.sessions ?? []) {
      options.push(el('option', { value: session.session_id, label: `${studentName(session.student_id)}: ${session.start.replace('T', ' ').slice(0, 16)} with ${session.mentor_name}` }));
    }
  }
  datalist.replaceChildren(...options);
}

function dateTimeField(name) {
  const local = el('input', { id: `field-${name}`, type: 'datetime-local', step: 60 });
  const offset = el('select', { id: `field-${name}-offset`, 'aria-label': 'Time zone' }, [
    el('option', { value: '+05:30', text: 'IST (+05:30)' }),
    el('option', { value: 'Z', text: 'UTC (Z)' }),
    el('option', { value: '', text: 'No time zone' }),
  ]);
  local.addEventListener('input', syncRawArgs);
  offset.addEventListener('change', syncRawArgs);
  return [el('div', { className: 'time-row' }, [local, offset])];
}

function genericField(name, schema) {
  if (schema.enum) {
    return [el('select', { id: `field-${name}`, name }, [el('option', { value: '', text: 'Not set' }), ...schema.enum.map((value) => el('option', { value, text: value }))])];
  }
  if (schema.pattern === '^\\d{4}-\\d{2}-\\d{2}$') return [el('input', { id: `field-${name}`, name, type: 'date' })];
  if ((schema.maxLength ?? 0) >= 1000) return [el('textarea', { id: `field-${name}`, name, rows: 4 })];
  return [el('input', { id: `field-${name}`, name, autocomplete: 'off' })];
}

function refreshToolForm() {
  const tool = state.currentTool;
  if (!tool) return;
  const schema = tool.input_schema;
  const required = new Set(schema.required ?? []);
  const fields = Object.entries(schema.properties).map(([name, property]) => {
    let controls;
    if (name === 'student_id') controls = studentField(name, property, required.has(name));
    else if (name === 'session_id') controls = sessionField(name);
    else if (name === 'new_datetime') controls = dateTimeField(name);
    else controls = genericField(name, property);
    for (const control of controls) control.addEventListener?.('input', syncRawArgs);
    return el('div', { className: 'field' }, [
      el('label', { className: 'field-label', for: `field-${name}` }, [name, required.has(name) ? '' : el('span', { className: 'optional', text: ' (optional)' })]),
      ...controls,
      el('span', { className: 'field-help', text: property.description ?? '' }),
    ]);
  });
  if (fields.length === 0) fields.push(el('p', { className: 'hint', text: 'This tool takes no arguments.' }));
  $('#tool-fields').replaceChildren(...fields);
  syncRawArgs();
}

function readFormArgs() {
  const args = {};
  for (const name of Object.keys(state.currentTool.input_schema.properties)) {
    if (name === 'new_datetime') {
      const local = $(`#field-${name}`).value;
      if (local) args[name] = `${local.length === 16 ? `${local}:00` : local}${$(`#field-${name}-offset`).value}`;
      continue;
    }
    const value = $(`#field-${name}`)?.value.trim();
    if (value) args[name] = value;
  }
  return args;
}

function syncRawArgs() {
  if ($('#use-raw').checked || !state.currentTool) return;
  $('#raw-args').value = JSON.stringify(readFormArgs(), null, 2);
}

function describeResult(toolName, body) {
  if (!body.ok) return body.error?.message ?? 'The request was refused.';
  const data = body.data ?? {};
  const count = (items, noun, plural = `${noun}s`) => `${items.length} ${items.length === 1 ? noun : plural} returned.`;
  if (Array.isArray(data.students)) return count(data.students, 'student');
  if (Array.isArray(data.sessions)) return count(data.sessions, 'session');
  if (Array.isArray(data.entries)) return count(data.entries, 'progress entry', 'progress entries');
  if (Array.isArray(data.results)) return data.results.length ? count(data.results, 'FAQ') : 'No FAQ covers this question.';
  if (data.goals) {
    const milestones = data.goals.flatMap((goal) => goal.milestones);
    const done = milestones.filter((m) => m.status === 'done').length;
    return `${data.goals.length} goals, ${done} of ${milestones.length} milestones done.`;
  }
  if (data.session) return `Session ${data.session.session_id} now starts at ${data.session.start}. Logged in the action log.`;
  if (data.task) return `Task ${data.task.task_id} created for coach ${data.task.coach_id}. Logged in the action log.`;
  if (data.feedback) return `Feedback ${data.feedback.feedback_id} recorded. Logged in the action log.`;
  return 'Request succeeded.';
}

function showResponse(toolName, request, result) {
  const badge = $('#response-badge');
  const code = result.body.ok ? 'ok' : result.body.error?.code ?? 'error';
  badge.hidden = false;
  badge.textContent = `${result.status} ${code}`;
  badge.className = `badge ${result.body.ok ? 'badge-ok' : code === 'needs_clarification' ? 'badge-clarify' : 'badge-error'}`;
  $('#response-summary').textContent = describeResult(toolName, result.body);
  const bodyNode = $('#response-body');
  bodyNode.hidden = false;
  bodyNode.innerHTML = highlightJson(result.body);
  $('#request-details').hidden = false;
  $('#request-body').innerHTML = highlightJson(request);
}

function bindToolForm() {
  $('#use-raw').addEventListener('change', syncRawArgs);
  $('#tool-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const tool = state.currentTool;
    let args;
    if ($('#use-raw').checked) {
      try {
        args = JSON.parse($('#raw-args').value || '{}');
      } catch {
        toast('The raw arguments are not valid JSON.');
        return;
      }
    } else {
      args = readFormArgs();
    }
    const request = { ...currentCaller(), args };
    const button = $('#send-button');
    button.disabled = true;
    const result = await api('POST', `/tools/${tool.name}`, request);
    button.disabled = false;
    state.lastExchange = { tool: tool.name, request, result };
    $('#save-check-button').disabled = false;
    showResponse(tool.name, request, result);
    if (ACTION_TOOLS.has(tool.name) && result.body.ok) {
      loadLog();
      if (tool.name === 'reschedule_session') refreshToolForm();
    }
  });
  $('#save-check-button').addEventListener('click', () => {
    const exchange = state.lastExchange;
    if (!exchange) return;
    fillCheckForm({
      name: '',
      tool: exchange.tool,
      role: exchange.request.role,
      caller_id: exchange.request.caller_id,
      args: exchange.request.args,
      expect: exchange.result.body.ok ? 'ok' : exchange.result.body.error.code,
      contains: '',
    });
    showTab('checks');
    $('#check-name').focus();
  });
}

function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

function renderSuite() {
  const result = state.suiteResult;
  if (!result) return;
  const { summary } = result;
  const box = $('#suite-summary');
  box.hidden = false;
  box.className = `suite-summary ${summary.failed === 0 && summary.total > 0 ? 'all-pass' : 'has-fail'}`;
  box.replaceChildren(
    el('p', { className: 'headline', text: summary.failed === 0 && summary.total > 0 ? 'All tests passed' : `${summary.failed} of ${summary.total} tests failed` }),
    el('div', { className: 'stat' }, [el('span', { className: 'big', text: summary.passed }), el('span', { text: 'passed' })]),
    el('div', { className: 'stat' }, [el('span', { className: 'big', text: summary.total }), el('span', { text: 'tests' })]),
    el('div', { className: 'stat' }, [el('span', { className: 'big', text: `${(summary.duration_ms / 1000).toFixed(1)}s` }), el('span', { text: 'run time' })]),
  );
  if (summary.timed_out) box.append(el('p', { text: 'The run hit the time limit and was stopped.' }));
  if (summary.total === 0 && result.stderr) box.append(el('pre', { className: 'json', text: result.stderr }));
  $('#suite-filters').hidden = false;

  const onlyFailed = document.querySelector('input[name="suite-filter"]:checked').value === 'fail';
  const query = $('#suite-search').value.trim().toLowerCase();
  const visible = result.tests.filter((test) => (!onlyFailed || test.status === 'fail')
    && (!query || `${test.file} ${test.suite ?? ''} ${test.name}`.toLowerCase().includes(query)));

  const files = groupBy(visible, (test) => test.file);
  const sections = [...files.entries()].map(([file, tests]) => {
    const passed = tests.filter((test) => test.status === 'pass').length;
    const suites = groupBy(tests, (test) => test.suite ?? '');
    return el('section', { className: 'file-group' }, [
      el('h3', {}, [file, el('span', { className: 'count', text: `  ${passed} of ${tests.length} passed` })]),
      ...[...suites.entries()].flatMap(([suite, rows]) => [
        suite ? el('p', { className: 'suite-name', text: suite }) : null,
        el('div', {}, rows.map((test) => el('div', { className: 'result-row' }, [
          el('span', { className: `mark mark-${test.status}`, text: test.status === 'pass' ? '✓' : '✗', 'aria-label': test.status === 'pass' ? 'Passed' : 'Failed' }),
          el('span', { text: test.name }),
          el('span', { className: 'duration', text: test.duration_ms === null ? '' : `${test.duration_ms} ms` }),
          test.error ? el('p', { className: 'failure-text', text: test.error }) : null,
        ]))),
      ]),
    ]);
  });
  $('#suite-results').replaceChildren(...(sections.length ? sections : [el('p', { className: 'empty', text: onlyFailed ? 'No failed tests.' : 'No tests match this filter.' })]));
}

function bindSuite() {
  $('#run-suite-button').addEventListener('click', async () => {
    const button = $('#run-suite-button');
    button.disabled = true;
    button.replaceChildren(el('span', { className: 'spinner', 'aria-hidden': 'true' }), 'Running tests…');
    $('#suite-results').replaceChildren(el('p', { className: 'empty', text: 'Running the whole suite on the server. This usually takes 5 to 15 seconds.' }));
    const { body } = await api('POST', '/dev/test-run', {});
    button.disabled = false;
    button.textContent = 'Run all tests again';
    if (!body.ok) {
      $('#suite-results').replaceChildren(el('p', { className: 'empty', text: body.error?.message ?? 'The test run failed to start.' }));
      return;
    }
    state.suiteResult = body.data;
    renderSuite();
  });
  for (const radio of document.querySelectorAll('input[name="suite-filter"]')) radio.addEventListener('change', renderSuite);
  $('#suite-search').addEventListener('input', renderSuite);
}

function saveChecks() {
  localStorage.setItem(CHECKS_KEY, JSON.stringify(state.checks));
}

function loadChecks() {
  try {
    const stored = JSON.parse(localStorage.getItem(CHECKS_KEY));
    state.checks = Array.isArray(stored) ? stored : structuredClone(EXAMPLE_CHECKS);
  } catch {
    state.checks = structuredClone(EXAMPLE_CHECKS);
  }
  state.checks = state.checks.map((check) => ({ ...check, id: check.id ?? crypto.randomUUID(), result: null }));
}

function fillCheckForm(check) {
  $('#check-name').value = check.name ?? '';
  $('#check-tool').value = check.tool;
  $('#check-role').value = check.role;
  $('#check-caller').value = check.caller_id;
  $('#check-args').value = JSON.stringify(check.args ?? {}, null, 2);
  $('#check-expect').value = check.expect;
  $('#check-contains').value = check.contains ?? '';
}

function clearCheckForm() {
  state.editingCheck = null;
  $('#check-form-title').textContent = 'New check';
  $('#check-cancel').hidden = true;
  fillCheckForm({ name: '', tool: state.tools[0]?.name, role: 'parent', caller_id: '', args: {}, expect: 'ok', contains: '' });
}

async function runCheck(check) {
  if ($('#reset-before-checks').checked) {
    const resetOk = await resetData({ quiet: true });
    if (!resetOk) return { passed: false, actual: 'reset failed', detail: 'The data could not be reset before this check.' };
  }
  const { status, body } = await api('POST', `/tools/${check.tool}`, { caller_id: check.caller_id, role: check.role, args: check.args });
  const actual = body.ok ? 'ok' : body.error?.code ?? 'error';
  const outcomeMatches = actual === check.expect;
  const containsMatches = !check.contains || JSON.stringify(body).includes(check.contains);
  let detail = body.ok ? describeResult(check.tool, body) : body.error?.message;
  if (!outcomeMatches) detail = `Expected ${check.expect} but got ${actual} (HTTP ${status}). ${detail ?? ''}`;
  else if (!containsMatches) detail = `The outcome was right, but the response does not contain "${check.contains}".`;
  return { passed: outcomeMatches && containsMatches, actual, detail, body };
}

function renderChecks() {
  const results = state.checks.filter((check) => check.result);
  const summary = $('#checks-summary');
  if (results.length) {
    const passed = results.filter((check) => check.result.passed).length;
    summary.hidden = false;
    summary.className = `suite-summary ${passed === results.length ? 'all-pass' : 'has-fail'}`;
    summary.replaceChildren(
      el('p', { className: 'headline', text: passed === results.length ? 'All checks passed' : `${results.length - passed} of ${results.length} checks failed` }),
      el('div', { className: 'stat' }, [el('span', { className: 'big', text: `${passed}/${results.length}` }), el('span', { text: 'passed' })]),
    );
  } else {
    summary.hidden = true;
  }

  $('#checks-list').replaceChildren(...state.checks.map((check) => {
    const result = check.result;
    const mark = result ? (result.passed ? '✓' : '✗') : '○';
    const markClass = result ? (result.passed ? 'mark-pass' : 'mark-fail') : 'mark-idle';
    const expectation = check.expect === 'ok' ? 'expects success' : `expects ${check.expect}`;
    return el('li', { className: 'check-item' }, [
      el('span', { className: `mark ${markClass}`, text: mark }),
      el('div', {}, [
        el('strong', { text: check.name }),
        el('div', { className: 'check-meta', text: `${check.tool} as ${check.role} ${check.caller_id} ${JSON.stringify(check.args)}, ${expectation}${check.contains ? `, must contain "${check.contains}"` : ''}` }),
        result ? el('p', { className: result.passed ? 'hint' : 'failure-text', text: result.detail ?? '' }) : null,
      ]),
      el('div', { className: 'check-actions' }, [
        el('button', { className: 'button button-quiet', type: 'button', text: 'Run', onClick: async () => { check.result = await runCheck(check); renderChecks(); } }),
        el('button', { className: 'button button-quiet', type: 'button', text: 'Edit', onClick: () => {
          state.editingCheck = check.id;
          $('#check-form-title').textContent = 'Edit check';
          $('#check-cancel').hidden = false;
          fillCheckForm(check);
          $('#check-name').focus();
        } }),
        el('button', { className: 'button button-quiet', type: 'button', text: 'Delete', onClick: () => {
          state.checks = state.checks.filter((item) => item.id !== check.id);
          saveChecks();
          renderChecks();
        } }),
      ]),
    ]);
  }));
}

function bindChecks() {
  $('#check-tool').replaceChildren(...state.tools.map((tool) => el('option', { value: tool.name, text: tool.name })));
  clearCheckForm();

  $('#check-form').addEventListener('submit', (event) => {
    event.preventDefault();
    let args;
    try {
      args = JSON.parse($('#check-args').value || '{}');
    } catch {
      toast('The arguments are not valid JSON.');
      return;
    }
    const name = $('#check-name').value.trim();
    const callerId = $('#check-caller').value.trim();
    if (!name || !callerId) {
      toast('Give the check a name and a caller id.');
      return;
    }
    const check = {
      id: state.editingCheck ?? crypto.randomUUID(),
      name,
      tool: $('#check-tool').value,
      role: $('#check-role').value,
      caller_id: callerId,
      args,
      expect: $('#check-expect').value,
      contains: $('#check-contains').value.trim(),
      result: null,
    };
    const index = state.checks.findIndex((item) => item.id === check.id);
    if (index >= 0) state.checks[index] = check;
    else state.checks.push(check);
    saveChecks();
    clearCheckForm();
    renderChecks();
    toast('Check saved.');
  });

  $('#check-cancel').addEventListener('click', clearCheckForm);

  $('#run-checks-button').addEventListener('click', async () => {
    const button = $('#run-checks-button');
    button.disabled = true;
    for (const check of state.checks) {
      button.textContent = `Running ${state.checks.indexOf(check) + 1} of ${state.checks.length}…`;
      check.result = await runCheck(check);
      renderChecks();
    }
    button.disabled = false;
    button.textContent = 'Run all checks';
    loadLog();
  });

  $('#export-checks').addEventListener('click', () => {
    const data = state.checks.map(({ result, id, ...check }) => check);
    const link = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: 'alcovia-checks.json' });
    link.click();
    URL.revokeObjectURL(link.href);
  });

  $('#import-checks').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const imported = JSON.parse(await file.text());
      if (!Array.isArray(imported)) throw new Error('not a list');
      state.checks.push(...imported.map((check) => ({ ...check, id: crypto.randomUUID(), result: null })));
      saveChecks();
      renderChecks();
      toast(`${imported.length} checks imported.`);
    } catch {
      toast('That file is not a list of checks exported from this page.');
    }
    event.target.value = '';
  });

  $('#restore-examples').addEventListener('click', () => {
    const existing = new Set(state.checks.map((check) => check.name));
    const added = EXAMPLE_CHECKS.filter((check) => !existing.has(check.name)).map((check) => ({ ...structuredClone(check), id: crypto.randomUUID(), result: null }));
    state.checks.push(...added);
    saveChecks();
    renderChecks();
    toast(added.length ? `${added.length} example checks added.` : 'All example checks are already in your list.');
  });

  renderChecks();
}

async function loadLog() {
  const { body } = await api('GET', '/dev/actions');
  const actions = body.data?.actions ?? [];
  if (!actions.length) {
    $('#log-list').replaceChildren(el('p', { className: 'empty', text: 'No actions yet. Reschedule a session, escalate to a coach or log feedback, and it will appear here.' }));
    return;
  }
  $('#log-list').replaceChildren(...actions.map((action) => el('article', { className: 'log-entry' }, [
    el('header', {}, [
      el('h3', { text: `${action.action_id} ${action.tool}` }),
      el('span', { className: 'who', text: `by ${action.role} ${action.caller_id} for ${studentName(action.student_id)} (${action.student_id}) at ${action.at}` }),
    ]),
    (() => {
      const pre = el('pre', { className: 'json' });
      pre.innerHTML = highlightJson({ args: action.args, result: action.result });
      return pre;
    })(),
  ])));
}

function renderReference() {
  $('#reference-list').replaceChildren(...state.tools.map((tool) => {
    const pre = el('pre', { className: 'json' });
    pre.innerHTML = highlightJson(tool.input_schema);
    return el('article', { className: 'reference-item' }, [
      el('div', {}, [el('h3', { text: tool.name }), el('p', { text: tool.description })]),
      pre,
    ]);
  }));
}

async function init() {
  const [toolsResponse, identitiesResponse] = await Promise.all([api('GET', '/tools'), api('GET', '/dev/identities')]);
  state.tools = toolsResponse.body.tools ?? [];
  state.identities = identitiesResponse.body.data;
  $('#service-now').textContent = state.identities?.now?.replace('T', ' ').replace('+05:30', ' IST') ?? 'unknown';
  bindTabs();
  bindIdentity();
  bindToolForm();
  bindSuite();
  loadChecks();
  bindChecks();
  fillCallerSelect();
  renderReference();
  if (state.tools.length) selectTool(state.tools[0].name);
}

init().catch(() => toast('Could not reach the service. Is it running?'));
