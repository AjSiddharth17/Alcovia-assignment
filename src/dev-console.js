import express from 'express';
import { invalidRequest, notFound, success } from './errors.js';

const people = (directory, idKey) => [...directory.values()].map((person) => ({
  id: person[idKey],
  name: person.name,
  student_ids: person.student_ids ?? [person[idKey]],
}));

export function createDevConsole({ store, testRunner, publicDir }) {
  const router = express.Router();

  router.use(express.static(publicDir, { index: 'index.html', maxAge: 0 }));

  router.get('/dev/identities', (req, res) => {
    res.json(success({
      teen: people(store.students, 'student_id'),
      parent: people(store.parents, 'parent_id'),
      coach: people(store.coaches, 'coach_id'),
      now: store.nowIso,
    }));
  });

  router.get('/dev/actions', (req, res) => {
    res.json(success({ actions: [...store.actions].reverse() }));
  });

  router.post('/dev/test-run', async (req, res) => {
    if (!testRunner?.available) throw notFound('The test suite is not shipped with this deployment, so it cannot be run here.');
    if (testRunner.running) throw invalidRequest('A test run is already in progress. Wait for it to finish.');
    res.json(success(await testRunner.run()));
  });

  router.use('/dev', (req, res, next) => next(notFound(`No developer endpoint at ${req.method} ${req.path}.`)));

  return router;
}
