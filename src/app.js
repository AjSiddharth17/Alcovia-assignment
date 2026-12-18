import express from 'express';
import { resolveCaller } from './access.js';
import { ToolError, failure, forbidden, invalidRequest, notFound, success } from './errors.js';
import { getTool, toolCatalogue, validateArgs } from './tools/index.js';

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function readToolRequest(body) {
  if (!isPlainObject(body)) throw invalidRequest('The request body must be a JSON object with caller_id, role and args.');
  const args = body.args ?? {};
  if (!isPlainObject(args)) throw invalidRequest('args must be a JSON object.');
  return { callerId: body.caller_id, role: body.role, args };
}

function sendError(res, error, logger) {
  if (error instanceof ToolError) {
    res.status(error.httpStatus).json(failure(error));
    return;
  }
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json(failure(invalidRequest('The request body is not valid JSON.')));
    return;
  }
  if (error?.type === 'entity.too.large') {
    res.status(413).json(failure(invalidRequest('The request body is too large.')));
    return;
  }
  logger.error(error);
  res.status(500).json(failure(invalidRequest('The request could not be completed because of an internal error. Do not assume it succeeded.')));
}

export function createApp({ store, resetToken = null, logger = console, devConsole = null }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '64kb', strict: false }));

  app.get('/health', (req, res) => {
    res.json({ ok: true, data: { status: 'up', now: store.nowIso } });
  });

  app.get('/tools', (req, res) => {
    res.json({ tools: toolCatalogue() });
  });

  app.post('/tools/:toolName', (req, res) => {
    const tool = getTool(req.params.toolName);
    if (!tool) throw notFound(`Unknown tool "${req.params.toolName}". GET /tools lists the available tools.`);
    const { callerId, role, args } = readToolRequest(req.body);
    const caller = resolveCaller(store, callerId, role);
    validateArgs(tool, args);
    res.json(success(tool.handler({ store, caller }, args)));
  });

  app.post('/reset', (req, res) => {
    if (resetToken && req.get('x-reset-token') !== resetToken) {
      throw forbidden('A valid X-Reset-Token header is required to reset this deployment.');
    }
    store.reset();
    res.json(success({ reset: true, now: store.nowIso }));
  });

  if (devConsole) app.use(devConsole);

  app.use((req, res) => {
    res.status(404).json(failure(notFound(`No route for ${req.method} ${req.path}.`)));
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    sendError(res, error, logger);
  });

  return app;
}
