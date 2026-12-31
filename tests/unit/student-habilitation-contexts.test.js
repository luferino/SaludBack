import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createStudentHabilitationRouter } from '../../src/modules/student-habilitations/infrastructure/routes/student-habilitation.routes.ts';

const actor = '40000000-0000-4000-8000-000000000001';
const read = 'student-habilitations:read';
const write = 'student-habilitations:write';
const teacher = { role: 'teacher', userId: actor, permissions: [read, write] };
const context = {
  subject_id: '10000000-0000-4000-8000-000000000001', subject_name: 'Anatomía',
  academic_group_id: '20000000-0000-4000-8000-000000000001', academic_group_name: 'B',
  academic_year: 2026, curriculum_semester: 1,
};

async function router(t, auth = teacher, overrides = {}) {
  const calls = [];
  const repository = {
    async listContexts(...args) {
      calls.push(args);
      return [{ ...context, teacher_id: actor }];
    },
  };
  const app = express();
  app.use((req, _res, next) => { req.auth = auth; next(); });
  app.use(createStudentHabilitationRouter({ repository, ...overrides }));
  app.use((error, _req, res, _next) => res.status(error.statusCode ?? 500).json({
    error: { code: error.code, message: error.message },
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/contexts`;
  return { calls, get: (query = '') => fetch(url + query) };
}

test('teacher sees an empty group using only the verified actor and the six context fields', async t => {
  const { calls, get } = await router(t);
  const response = await get(`?teacher_id=${context.subject_id}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { items: [context], limit: 50, offset: 0 });
  assert.deepEqual(calls, [[actor, 50, 0]]);
});

test('role, both permissions and verified UUID are required before lookup', async t => {
  for (const [auth, status, overrides] of [
    [null, 401],
    [{ ...teacher, role: 'admin' }, 403],
    [{ ...teacher, role: 'docente' }, 403],
    [{ ...teacher, permissions: [read] }, 403],
    [{ ...teacher, permissions: [write] }, 403],
    [teacher, 401, { getActor: async () => null }],
    [teacher, 401, { getActor: async () => 'bad' }],
  ]) {
    const { calls, get } = await router(t, auth, overrides);
    const response = await get('?limit=0');
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN');
    assert.deepEqual(calls, []);
  }
});

test('pagination matches assignment options including duplicate, unsafe and out-of-range values', async t => {
  const { calls, get } = await router(t);
  for (const [query, message] of [
    ['limit=0', 'limit must be between 1 and 100'],
    ['limit=101', 'limit must be between 1 and 100'],
    ['offset=10001', 'offset must be between 0 and 10000'],
    ['limit=1&limit=2', 'limit must be an integer'],
    ['offset=-1', 'offset must be an integer'],
    ['offset=0.5', 'offset must be an integer'],
    ['limit=9007199254740992', 'limit must be an integer'],
  ]) {
    const response = await get('?' + query);
    assert.equal(response.status, 400, query);
    assert.deepEqual(await response.json(), { error: { code: 'BAD_REQUEST', message } });
  }
  const response = await get('?limit=100&offset=10000');
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [[actor, 100, 10000]]);
});
