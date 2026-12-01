import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { createEndodonticsDraftRouter } from '../../src/modules/endodontics-drafts/index.ts';
import { errorHandler } from '../../src/middleware/error-handler.ts';
import { ConflictError, NotFoundError } from '../../src/modules/shared/domain/errors.ts';

const author = '10000000-0000-4000-8000-000000000001';
const teacher = '10000000-0000-4000-8000-000000000007';
const admin = '10000000-0000-4000-8000-000000000008';
const READ = 'endodontics-drafts:read';
const CLOSE = 'endodontics-treatment-reports:close';

function fakeStore() {
  const state = {
    draft: { id: '22', version: '3', content: { diagnosis: 'kept' } },
    report: { draft_id: '22', status: 'closed', version: '5', content: { diagnosis: 'kept' }, created_by: author,
      created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', closed_by: teacher,
      closed_at: '2026-02-01T00:00:00.000Z', teacher_habilitation_id: 'teacher-period' },
    discharge: null,
    writes: 0,
  };
  const repo = {
    async get() { return state.draft; },
    async list() { return [state.draft]; },
    async create() { throw new Error('not used'); },
    async edit() { throw new Error('not used'); },
    async getTreatmentReport() { return state.report; },
    async createTreatmentReport() { throw new Error('not used'); },
    async editTreatmentReport() { throw new Error('not used'); },
    async closeTreatmentReport(_id, version, _draftVersion, actor) {
      if (state.report.status !== 'draft' || state.report.version !== version) throw new ConflictError('treatment report changed');
      state.report = { ...state.report, status: 'closed', version: String(Number(version) + 1), closed_by: actor.id,
        closed_at: '2026-04-01T00:00:00.000Z', updated_at: '2026-04-01T00:00:00.000Z' };
      state.writes += 1;
      return state.report;
    },
    async listTreatmentAttendance() { return []; },
    async registerTreatmentAttendance() { throw new Error('not used'); },
    async getTreatmentDischarge(_id, actor) {
      if (!state.discharge || !['admin', 'teacher', 'estudiante'].includes(actor.role)) throw new NotFoundError('endodontics treatment discharge was not found');
      return state.discharge;
    },
    async createTreatmentDischarge(id, input, actor) {
      if (state.report.status !== 'closed') throw new ConflictError('treatment report must be closed before discharge');
      if (state.discharge) throw new ConflictError('treatment discharge already exists');
      state.discharge = { draft_id: id, ...input, created_by: actor.id, created_at: '2026-04-01T00:00:00.000Z', teacher_habilitation_id: 'teacher-period' };
      state.writes += 1;
      return state.discharge;
    },
  };
  return { state, repo };
}

async function serve(repository, run) {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers['x-role']) req.auth = { userId: String(req.headers['x-user'] ?? author), role: req.headers['x-role'],
      permissions: String(req.headers['x-permissions'] ?? '').split(',') };
    next();
  });
  app.use('/endodontics-drafts', createEndodonticsDraftRouter({ repository })); app.use(errorHandler);
  const server = createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const root = `http://127.0.0.1:${server.address().port}/endodontics-drafts/22/treatment-report`;
  const base = `${root}/discharge`;
  const call = async (method, { role = 'teacher', user = teacher, permissions = `${READ},${CLOSE}`, body, path } = {}) => {
    const response = await fetch(path ? `${root}${path}` : base, { method, headers: { 'content-type': 'application/json', 'x-role': role,
      'x-user': user, 'x-permissions': permissions }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
  try { await run(call, server); } finally { await new Promise(resolve => server.close(resolve)); }
}

test('S1: discharge is a separate one-per-report record and leaves the closed report and draft unchanged', async () => {
  const { state, repo } = fakeStore();
  await serve(repo, async call => {
    const created = await call('POST', { body: { discharge_date: '2026-04-01', return_date: '2026-04-08' } });
    assert.equal(created.status, 201);
    assert.deepEqual(created.body, { draft_id: '22', discharge_date: '2026-04-01', return_date: '2026-04-08', days_until_return: 7,
      created_by: teacher, created_at: '2026-04-01T00:00:00.000Z', teacher_habilitation_id: 'teacher-period' });
    assert.equal((await call('GET')).status, 200);
    const duplicate = await call('POST', { body: { discharge_date: '2026-04-02' } });
    assert.equal(duplicate.status, 409);
  });
  assert.equal(state.writes, 1);
  assert.equal(state.report.status, 'closed'); assert.equal(state.report.version, '5'); assert.deepEqual(state.report.content, { diagnosis: 'kept' });
  assert.deepEqual(state.draft, { id: '22', version: '3', content: { diagnosis: 'kept' } });
});

test('S2: only the authorized teacher creates; students can read but cannot change the discharge', async () => {
  const { state, repo } = fakeStore();
  await serve(repo, async call => {
    const create = { body: { discharge_date: '2026-04-01' } };
    assert.equal((await call('POST', { ...create, role: 'estudiante', user: author, permissions: `${READ},${CLOSE}` })).status, 403);
    assert.equal((await call('POST', { ...create, role: 'teacher', user: teacher, permissions: READ })).status, 403);
    assert.equal((await call('POST', { ...create, role: 'admin', user: admin, permissions: `${READ},${CLOSE}` })).status, 403);
    const created = await call('POST', create);
    assert.equal(created.status, 201);
    assert.equal((await call('GET', { role: 'estudiante', user: author, permissions: READ })).status, 200);
  });
  assert.equal(state.writes, 1);
});

test('S3: a closed treatment report is required and report closure does not create a discharge', async () => {
  const { state, repo } = fakeStore();
  await serve(repo, async call => {
    const create = { body: { discharge_date: '2026-04-01' } };
    state.report.status = 'draft';
    assert.equal((await call('POST', create)).status, 409);
    assert.equal(state.discharge, null);
    const closed = await call('POST', { path: '/close', body: { expected_version: '5', expected_draft_version: '3' } });
    assert.equal(closed.status, 200);
    assert.equal(state.report.status, 'closed');
    assert.equal((await call('GET')).status, 404);
    assert.equal(state.discharge, null);
  });
  assert.equal(state.writes, 1);
});

test('S4: optional return has no plan; same-day return is zero and calendar-day differences cross month and leap-day boundaries', async () => {
  const { repo } = fakeStore();
  await serve(repo, async call => {
    const sameDay = await call('POST', { body: { discharge_date: '2024-02-29', return_date: '2024-02-29' } });
    assert.equal(sameDay.status, 201);
    assert.equal(sameDay.body.days_until_return, 0);
    assert.equal(sameDay.body.return_date, '2024-02-29');
  });
  const { repo: monthBoundary } = fakeStore();
  await serve(monthBoundary, async call => {
    const planned = await call('POST', { body: { discharge_date: '2026-01-31', return_date: '2026-02-02' } });
    assert.equal(planned.status, 201);
    assert.equal(planned.body.days_until_return, 2);
  });
  for (const body of [{ discharge_date: '2026-01-31' }, { discharge_date: '2026-01-31', return_date: null }]) {
    const { repo: noReturn } = fakeStore();
    await serve(noReturn, async call => {
      const absent = await call('POST', { body });
      assert.equal(absent.status, 201);
      assert.equal(absent.body.return_date, null);
      assert.equal(absent.body.days_until_return, null);
    });
  }
});

test('S4: impossible, year-zero, and earlier return dates return 400 without mutation', async () => {
  const { state, repo } = fakeStore();
  await serve(repo, async call => {
    for (const body of [
      { discharge_date: '2026-02-29' },
      { discharge_date: '0000-01-01' },
      { discharge_date: '2024-02-30' },
      { discharge_date: '2026-04-02', return_date: '2026-04-01' },
    ]) assert.equal((await call('POST', { body })).status, 400);
  });
  assert.equal(state.discharge, null);
  assert.equal(state.writes, 0);
});
