import test from 'node:test';
import assert from 'node:assert/strict';
import { PgEndodonticsDraftRepository } from '../../src/modules/endodontics-drafts/infrastructure/pg-endodontics-draft.repository.ts';
import { ConflictError, ForbiddenError, NotFoundError } from '../../src/modules/shared/domain/errors.ts';
import { readFileSync } from 'node:fs';

const ids = { user: '10000000-0000-4000-8000-000000000001', subject: '10000000-0000-4000-8000-000000000003',
  group: '10000000-0000-4000-8000-000000000004', teacher: '10000000-0000-4000-8000-000000000007', teacherPeriod: '10000000-0000-4000-8000-000000000006' };
const draft = { id: '22', clinical_record_id: '10', patient_id: '10000000-0000-4000-8000-000000000002', author_id: ids.user,
  origin_student_habilitation_id: '10000000-0000-4000-8000-000000000005', origin_subject_id: ids.subject, origin_group_id: ids.group,
  content: {}, status: 'draft', version: '3', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };
const discharge = { draft_id: '22', discharge_date: '2026-04-01', return_date: '2026-04-08', created_by: ids.teacher,
  created_at: '2026-04-01T00:00:00Z', teacher_habilitation_id: ids.teacherPeriod };
function transactionDouble(replies) {
  const calls = [];
  const db = { async query(sql, params = []) {
    calls.push({ sql, params }); const next = replies.shift();
    if (next === undefined) throw new Error(`unexpected SQL: ${sql}`);
    if (next instanceof Error) throw next;
    return { rows: typeof next === 'function' ? next(sql, params) : next };
  } };
  return { calls, uow: { async withTransaction(fn) { return fn(db); } } };
}
const tableOf = sql => sql.match(/(?:FROM|INTO|UPDATE)\s+([\w.]+)/)?.[1];
const teacher = { id: ids.teacher, role: 'teacher' };

test('S2/S3 create locks active teacher context, draft, and closed report before inserting immutable audit data', async () => {
  const fake = transactionDouble([[draft], [{ id: ids.teacherPeriod }], [{ version: '3' }], [{ status: 'closed' }], [], [discharge]]);
  const result = await new PgEndodonticsDraftRepository(fake.uow, {}).createTreatmentDischarge('22',
    { discharge_date: '2026-04-01', return_date: '2026-04-08' }, teacher);
  assert.deepEqual(result, discharge);
  assert.deepEqual(fake.calls.map(call => `${tableOf(call.sql)}${/FOR UPDATE/.test(call.sql) ? ':lock' : ''}`), [
    'endodontics_drafts', 'teacher_academic_habilitations:lock', 'endodontics_drafts:lock',
    'endodontics_treatment_reports:lock', 'endodontics_treatment_discharges:lock', 'endodontics_treatment_discharges',
  ]);
  assert.match(fake.calls[1].sql, /t\.user_id=\$1/);
  assert.match(fake.calls[1].sql, /th\.revoked_at IS NULL/);
  assert.deepEqual(fake.calls.at(-1).params, ['22', '2026-04-01', '2026-04-08', ids.teacher, ids.teacherPeriod]);
  assert.doesNotMatch(fake.calls.map(call => call.sql).join('\n'), /UPDATE\s+(?:endodontics_drafts|endodontics_treatment_reports)/);
});

test('S2 boundary: non-teachers and teachers outside the active origin context cannot create', async () => {
  const forbidden = transactionDouble([]);
  await assert.rejects(new PgEndodonticsDraftRepository(forbidden.uow, {}).createTreatmentDischarge('22',
    { discharge_date: '2026-04-01', return_date: null }, { id: ids.user, role: 'estudiante' }), ForbiddenError);
  assert.equal(forbidden.calls.length, 0);
  const outside = transactionDouble([[draft], []]);
  await assert.rejects(new PgEndodonticsDraftRepository(outside.uow, {}).createTreatmentDischarge('22',
    { discharge_date: '2026-04-01', return_date: null }, teacher), NotFoundError);
  assert.equal(outside.calls.length, 2);
});

test('S3 boundary: an open or missing report cannot receive a discharge', async () => {
  const open = transactionDouble([[draft], [{ id: ids.teacherPeriod }], [{ version: '3' }], [{ status: 'draft' }]]);
  await assert.rejects(new PgEndodonticsDraftRepository(open.uow, {}).createTreatmentDischarge('22',
    { discharge_date: '2026-04-01', return_date: null }, teacher), ConflictError);
  assert.equal(open.calls.some(call => /INSERT INTO endodontics_treatment_discharges/.test(call.sql)), false);
  const missing = transactionDouble([[draft], [{ id: ids.teacherPeriod }], [{ version: '3' }], []]);
  await assert.rejects(new PgEndodonticsDraftRepository(missing.uow, {}).createTreatmentDischarge('22',
    { discharge_date: '2026-04-01', return_date: null }, teacher), NotFoundError);
});

test('S1 duplicate discharge conflicts without a second insert; the primary key is a database race guard', async () => {
  const fake = transactionDouble([[draft], [{ id: ids.teacherPeriod }], [{ version: '3' }], [{ status: 'closed' }], [{ '?column?': 1 }]]);
  await assert.rejects(new PgEndodonticsDraftRepository(fake.uow, {}).createTreatmentDischarge('22',
    { discharge_date: '2026-04-02', return_date: null }, teacher), ConflictError);
  assert.equal(fake.calls.some(call => /INSERT INTO endodontics_treatment_discharges/.test(call.sql)), false);
  const sql = readFileSync('src/db/migrations/073_create_endodontics_discharges.sql', 'utf8');
  assert.match(sql, /draft_id BIGINT PRIMARY KEY REFERENCES endodontics_treatment_reports\(draft_id\) ON DELETE RESTRICT/);
  assert.match(sql, /BEFORE INSERT OR UPDATE OR DELETE ON endodontics_treatment_discharges/);
  const concurrent = transactionDouble([[draft], [{ id: ids.teacherPeriod }], [{ version: '3' }], [{ status: 'closed' }], [], Object.assign(new Error('unique violation'), { code: '23505' })]);
  await assert.rejects(new PgEndodonticsDraftRepository(concurrent.uow, {}).createTreatmentDischarge('22',
    { discharge_date: '2026-04-02', return_date: null }, teacher),
    error => error instanceof ConflictError && /already exists/.test(error.message));
});

test('S2 read scope: discharge reads join the existing diagnostic/report access predicate', async () => {
  const queries = [];
  const pool = { async query(sql, params) { queries.push({ sql, params }); return { rows: [discharge] }; } };
  assert.deepEqual(await new PgEndodonticsDraftRepository({}, pool).getTreatmentDischarge('22', teacher), discharge);
  assert.match(queries[0].sql, /JOIN endodontics_treatment_reports r/);
  assert.match(queries[0].sql, /JOIN endodontics_drafts e/);
  assert.match(queries[0].sql, /\$3='teacher'/);
});
