import Ajv from 'ajv';
import { invalidRequest } from '../errors.js';
import escalateToCoach from './escalate-to-coach.js';
import getProgress from './get-progress.js';
import getRoadmap from './get-roadmap.js';
import listSessions from './list-sessions.js';
import listStudents from './list-students.js';
import logFeedback from './log-feedback.js';
import rescheduleSession from './reschedule-session.js';
import searchFaqs from './search-faqs.js';

const TOOLS = [
  listStudents,
  getRoadmap,
  listSessions,
  getProgress,
  searchFaqs,
  rescheduleSession,
  escalateToCoach,
  logFeedback,
];

const ajv = new Ajv({ allErrors: false, strict: true });
const validators = new Map(TOOLS.map((tool) => [tool.name, ajv.compile(tool.schema)]));
const registry = new Map(TOOLS.map((tool) => [tool.name, tool]));

function describeValidationError(error) {
  const field = error.instancePath ? error.instancePath.slice(1) : null;
  switch (error.keyword) {
    case 'required':
      return `Missing required argument "${error.params.missingProperty}".`;
    case 'additionalProperties':
      return `Unknown argument "${error.params.additionalProperty}". Only the arguments in the tool schema are accepted.`;
    case 'enum':
      return `"${field}" must be one of: ${error.params.allowedValues.join(', ')}.`;
    case 'type':
      return field ? `"${field}" must be a ${error.params.type}.` : 'args must be a JSON object.';
    case 'pattern':
    case 'minLength':
      return `"${field}" must not be empty${error.keyword === 'pattern' ? ' and must match the documented format' : ''}.`;
    case 'maxLength':
      return `"${field}" is too long (maximum ${error.params.limit} characters).`;
    default:
      return `Invalid arguments: ${error.message}.`;
  }
}

export const getTool = (name) => registry.get(name) ?? null;

export function validateArgs(tool, args) {
  const validate = validators.get(tool.name);
  if (!validate(args)) throw invalidRequest(describeValidationError(validate.errors[0]));
}

export const toolCatalogue = () => TOOLS.map((tool) => ({
  name: tool.name,
  description: tool.description,
  input_schema: tool.schema,
}));
