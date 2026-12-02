import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { createEndodonticsDraftRouter } from '../../src/modules/endodontics-drafts/index.ts';
import { errorHandler } from '../../src/middleware/error-handler.ts';
import { ConflictError } from '../../src/modules/shared/domain/errors.ts';

const author = '10000000-0000-4000-8000-000000000001';
function fakeRepository() {
  const state = { report: { draft_id: '22', content: { session_count: 9, diagnosis: 'historical' }, version: '1', status: 'draft', created_by: author,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', closed_by: null, closed_at: null, teacher_habilitation_id: null }, attendance: [], writes: 0 };
  return { state, repo: {
    async listTreatmentAttendance() { return state.attendance; },
    async registerTreatmentAttendance(id, input) {
      if (state.report.status !== 'draft') throw new ConflictError('treatment report changed or is closed; reload before saving');
      state.attendance.push({ id: String(state.attendance.length + 1), draft_id: id, session_date: input.session_date, interventions: input.interventions });
      state.report = { ...state.report, version: String(Number(state.report.version) + 1) };
      state.writes++;
      return state.attendance.at(-1);
    },
    async getTreatmentReport() { return state.attendance.length ? { ...state.report, content: { ...state.report.content, session_count: state.attendance.length } } : state.report; }, async list() { return []; }, async get() { return {}; }, async create() {}, async edit() {},
    async createTreatmentReport() {}, async editTreatmentReport() {}, async closeTreatmentReport() {},
  } };
}
async function serve(repository, run) {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.auth = { userId: author, role: req.headers['x-role'] ?? 'estudiante', permissions: ['endodontics-drafts:read', 'endodontics-drafts:write'] }; next(); });
  app.use('/endodontics-drafts', createEndodonticsDraftRouter({ repository })); app.use(errorHandler);
  const server = createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/endodontics-drafts/22`;
  const call = (method, path, body, role = 'estudiante') => fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', 'x-role': role }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  try { await run(call); } finally { await new Promise(resolve => server.close(resolve)); }
}

test('attendance S2: one dated visit holds multiple validated tooth/treatment interventions; list and effective count are derived', async () => {
  const { state, repo } = fakeRepository();
  await serve(repo, async call => {
    const input = { session_date: '2026-04-15', interventions: [{ tooth: '16', treatment: 'access' }, { tooth: '17', treatment: 'irrigation' }] };
    const response = await call('POST', '/treatment-report/attendance', input);
    assert.equal(response.status, 201);
    assert.deepEqual((await (await call('GET', '/treatment-report/attendance')).json()).items, [{ id: '1', draft_id: '22', ...input }]);
    const report = await (await call('GET', '/treatment-report')).json();
    assert.equal(report.content.session_count, 1);
    assert.equal(state.report.content.session_count, 9, 'derived count must not replace legacy manual value');
  });
  assert.equal(state.writes, 1);
});

test('attendance rejects impossible calendar dates without changing the report or visits', async () => {
  const { state, repo } = fakeRepository();
  const before = JSON.stringify(state);
  await serve(repo, async call => {
    for (const session_date of ['2026-13-01', '2026-04-31', '0000-01-01']) {
      const response = await call('POST', '/treatment-report/attendance', { session_date, interventions: [{ tooth: '16', treatment: 'x' }] });
      assert.equal(response.status, 400, session_date);
      assert.deepEqual(await response.json(), { error: { code: 'BAD_REQUEST', message: 'session_date must be a valid YYYY-MM-DD date' } });
      assert.equal(JSON.stringify(state), before);
    }
  });
});

test('attendance rejects malformed interventions and unauthorized/closed writes without changes', async () => {
  const { state, repo } = fakeRepository();
  await serve(repo, async call => {
    for (const body of [
      { session_date: 'not-a-date', interventions: [{ tooth: '16', treatment: 'x' }] },
      { session_date: '2026-04-15', interventions: [] },
      { session_date: '2026-04-15', interventions: [{ tooth: '', treatment: 'x' }] },
      { session_date: '2026-04-15', interventions: [{ tooth: '16', treatment: 'x', extra: true }] },
    ]) assert.equal((await call('POST', '/treatment-report/attendance', body)).status, 400);
    assert.equal((await call('POST', '/treatment-report/attendance', { session_date: '2026-04-15', interventions: [{ tooth: '16', treatment: 'x' }] })).status, 201);
    assert.equal((await call('POST', '/treatment-report/attendance', { session_date: '2026-04-15', interventions: [{ tooth: '16', treatment: 'x' }] }, 'teacher')).status, 403);
    state.report = { ...state.report, status: 'closed' };
    const before = JSON.stringify(state);
    assert.equal((await call('POST', '/treatment-report/attendance', { session_date: '2026-04-16', interventions: [{ tooth: '16', treatment: 'y' }] })).status, 409);
    assert.equal(state.writes, 1);
    assert.equal(JSON.stringify(state), before);
  });
});
