import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { verifyDisposableIntegrationTarget } from '../helpers/disposable-integration-target.js';

// Live proof for migration 074 (teacher attendance approvals) on the verified disposable target only.
// Without the explicit opt-in every case skips, matching the sibling integration suites.
const selected = process.env.DISPOSABLE_INTEGRATION_TARGET === 'true';
let pool, server, base, config, JwtTokenService, cleanDb;
let cleanupAuthorized = false;
const name = prefix => `${prefix}${randomUUID().replaceAll('-', '')}`;
const APPROVAL_IMMUTABLE = 'endodontics treatment attendance approvals are immutable';
const APPROVAL_GUARD = 'guard_endodontics_treatment_attendance_approval';
const APPROVAL_TRIGGER = 'endodontics_treatment_attendance_approval_immutable';
const APPROVAL_PRIMARY_KEY = 'endodontics_treatment_attendance_approvals_pkey';
const ALREADY_APPROVED = { status: 409, body: { error: { code: 'CONFLICT', message: 'attendance already has teacher approval' } } };
const REPORT_CLOSED = { status: 409, body: { error: { code: 'CONFLICT', message: 'treatment report changed or is closed; reload before saving' } } };

async function request(method, path, token, body) {
  const response = await fetch(`${base}${path}`, { method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(9000) });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  if (!selected) return;
  await verifyDisposableIntegrationTarget();
  assert.equal(process.env.DATABASE_URL, process.env.DISPOSABLE_INTEGRATION_DATABASE_URL);
  ({ default: config } = await import('../../src/config.ts'));
  ({ JwtTokenService } = await import('../../src/modules/auth/infrastructure/services/jwt-token.service.ts'));
  ({ cleanDb } = await import('./helpers/clean-db.js'));
  const { createApp } = await import('../../src/app.ts');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 6, connectionTimeoutMillis: 5000,
    options: '-c search_path=public,pg_temp -c statement_timeout=5000 -c lock_timeout=5000 -c idle_in_transaction_session_timeout=5000' });
  cleanupAuthorized = true;
  await cleanDb(pool);
  server = createApp(pool).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  base = `http://127.0.0.1:${server.address().port}`;
}, { timeout: 30000 });

after(async () => {
  try {
    if (pool && cleanupAuthorized) { await cleanDb(pool); await verifyDisposableIntegrationTarget(); }
  } finally {
    if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (pool) await pool.end();
  }
}, { timeout: 30000 });

// Synthetic actors, one odontology context, and direct habilitation/assignment rows, as sibling suites seed them.
async function fixture() {
  const actors = (await pool.query(`INSERT INTO users(username,password_hash,role) VALUES
    ($1,'unused','admin'),($2,'unused','teacher'),($3,'unused','estudiante') RETURNING id,username,role`,
  [name('admin'), name('teacher'), name('student')])).rows;
  const [admin, teacher, student] = actors;
  const career = (await pool.query("SELECT id FROM careers WHERE code = 'odontology'")).rows[0].id;
  const subject = (await pool.query('INSERT INTO subjects(name,career_id) VALUES ($1,$2) RETURNING id', [name('subject'), career])).rows[0].id;
  const group = (await pool.query('INSERT INTO academic_groups(academic_year,curriculum_semester,name,career_id) VALUES (2098,1,$1,$2) RETURNING id', [name('group'), career])).rows[0].id;
  await pool.query('INSERT INTO subject_academic_groups(subject_id,academic_group_id,career_id) VALUES ($1,$2,$3)', [subject, group, career]);
  const teacherId = (await pool.query(`INSERT INTO teachers(user_id,nombres,apellidos) VALUES ($1,'Teacher','Origin') RETURNING id`, [teacher.id])).rows[0].id;
  const studentId = (await pool.query(`INSERT INTO students(user_id,nombres,apellidos,codalumno) VALUES ($1,'Student','Author',$2) RETURNING id`, [student.id, name('STU')])).rows[0].id;
  const teacherPeriod = (await pool.query(`INSERT INTO teacher_academic_habilitations(teacher_id,subject_id,academic_group_id,activated_by,activated_at)
    VALUES ($1,$2,$3,$4,clock_timestamp()) RETURNING id`, [teacherId, subject, group, admin.id])).rows[0].id;
  const studentPeriod = (await pool.query(`INSERT INTO student_academic_habilitations(student_id,subject_id,academic_group_id,activated_by,activated_at)
    VALUES ($1,$2,$3,$4,clock_timestamp()) RETURNING id`, [studentId, subject, group, admin.id])).rows[0].id;
  const patient = (await pool.query(`INSERT INTO patients(documento,nombres,apellidos,fecha_nacimiento,email,celular,sexo,direccion)
    VALUES ($1,'Fixture','Patient','2000-01-01',$2,'00000000','F','Fixture') RETURNING id`,
  [name('document'), `${name('patient')}@example.test`])).rows[0].id;
  await pool.query('INSERT INTO patient_assignments(patient_id,student_habilitation_id,subject_id,assigned_by) VALUES ($1,$2,$3,$4)',
    [patient, studentPeriod, subject, teacher.id]);
  const tokenService = new JwtTokenService({ secret: config.jwtSecret, secretKid: config.jwtSecretKid,
    previousSecrets: config.jwtPreviousSecrets, expiresIn: config.jwtExpiresIn });
  const [adminToken, teacherToken, studentToken] = await Promise.all(actors.map(actor =>
    tokenService.sign({ sub: actor.id, role: actor.role, username: actor.username })));
  const enabled = await request('POST', '/endodontics-subjects', adminToken, { subject_id: subject });
  assert.equal(enabled.status, 201, JSON.stringify(enabled.body));
  return { admin, teacher, student, teacherPeriod, subject, group, patient,
    tokens: { admin: adminToken, teacher: teacherToken, student: studentToken } };
}

// Public routes only: one draft, its open report, and one registered visit.
async function openReportWithVisit(f) {
  const draft = await request('POST', '/endodontics-drafts', f.tokens.student,
    { patient_id: f.patient, subject_id: f.subject, academic_group_id: f.group, content: {} });
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  const draftUrl = `/endodontics-drafts/${draft.body.id}`;
  const report = await request('POST', `${draftUrl}/treatment-report`, f.tokens.student, { content: {} });
  assert.equal(report.status, 201, JSON.stringify(report.body));
  const visit = await request('POST', `${draftUrl}/treatment-report/attendance`, f.tokens.student,
    { session_date: '2026-02-10', interventions: [{ tooth: '16', treatment: 'Recorded treatment' }] });
  assert.equal(visit.status, 201, JSON.stringify(visit.body));
  return { draftId: draft.body.id, draftUrl, attendanceId: visit.body.id };
}

test('patient history excludes open reports and shows discharge without duplicating the closed report',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const { draftId, draftUrl } = await openReportWithVisit(f);
    const url = `/odontology-patient-history/${f.patient}`;
    assert.deepEqual(await request('GET', url, f.tokens.student), { status: 200, body: { items: [] } });
    const before = await observe(f, draftUrl);
    const reportUrl = `${draftUrl}/treatment-report`;
    const close = await request('POST', `${reportUrl}/close`, f.tokens.teacher, {
      expected_draft_version: before.draftVersion, expected_version: before.reportVersion,
    });
    assert.equal(close.status, 200, JSON.stringify(close.body));
    const item = { kind: 'endodontics', id: draftId, draft_id: draftId,
      status: 'closed', finalized_at: close.body.closed_at };
    assert.deepEqual(await request('GET', url, f.tokens.student), { status: 200, body: { items: [item] } });
    const discharge = await request('POST', `${reportUrl}/discharge`, f.tokens.teacher, { discharge_date: '2026-03-10' });
    assert.equal(discharge.status, 201, JSON.stringify(discharge.body));
    assert.deepEqual(await request('GET', url, f.tokens.student), {
      status: 200, body: { items: [{ ...item, status: 'discharged' }] },
    });
    assert.deepEqual(await request('GET', `/odontology-patient-history/${randomUUID()}`, f.tokens.admin),
      { status: 200, body: { items: [] } });
  });

// Version and listing state read only through public GETs (admin reads are global).
async function observe(f, draftUrl) {
  const draft = await request('GET', draftUrl, f.tokens.admin);
  const report = await request('GET', `${draftUrl}/treatment-report`, f.tokens.admin);
  const attendance = await request('GET', `${draftUrl}/treatment-report/attendance`, f.tokens.admin);
  assert.equal(draft.status, 200); assert.equal(report.status, 200); assert.equal(attendance.status, 200);
  return { draftVersion: draft.body.version, reportVersion: report.body.version, reportStatus: report.body.status,
    items: attendance.body.items };
}

// Raw SQL probe used only for the direct-write checks; text columns keep comparisons exact.
const approvalRows = async draftId => (await pool.query(`SELECT attendance_id::text, draft_id::text, approved_by::text,
  approved_at::text, teacher_habilitation_id::text FROM endodontics_treatment_attendance_approvals
  WHERE draft_id = $1 ORDER BY attendance_id`, [draftId])).rows;

async function rejectionOf(statement) {
  try { await statement; } catch (error) { return error; }
  return assert.fail('database accepted a statement that must be rejected');
}

test('S3: direct UPDATE, DELETE and a duplicate approval are rejected by the database and leave the approved visit unchanged',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const { draftId, draftUrl, attendanceId } = await openReportWithVisit(f);
    const approvalUrl = `${draftUrl}/treatment-report/attendance/${attendanceId}/approve`;
    const approved = await request('POST', approvalUrl, f.tokens.teacher);
    assert.equal(approved.status, 201, JSON.stringify(approved.body));
    assert.equal(approved.body.id, attendanceId);
    assert.equal(approved.body.draft_id, draftId);
    assert.equal(approved.body.approved_by, f.teacher.id);
    assert.equal(approved.body.teacher_habilitation_id, f.teacherPeriod);
    assert.ok(Number.isFinite(Date.parse(approved.body.approved_at)));

    // Public second approval for the same visit: the repository's existing-row check.
    assert.deepEqual(await request('POST', approvalUrl, f.tokens.teacher), ALREADY_APPROVED);
    assert.equal((await observe(f, draftUrl)).items[0].teacher_approval.approved_by, f.teacher.id);

    // Trigger identity: one user trigger, enabled, row-level BEFORE INSERT/UPDATE/DELETE, calling the guard function.
    // tgtype bits: ROW=1, BEFORE=2, INSERT=4, DELETE=8, UPDATE=16.
    const triggers = (await pool.query(`SELECT t.tgname, t.tgenabled, p.proname,
        (t.tgtype & 1) = 1 AS row_level, (t.tgtype & 2) = 2 AS before_event, (t.tgtype & 28) = 28 AS insert_update_delete
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = 'endodontics_treatment_attendance_approvals'::regclass AND NOT t.tgisinternal ORDER BY t.tgname`)).rows;
    assert.deepEqual(triggers, [{ tgname: APPROVAL_TRIGGER, tgenabled: 'O', proname: APPROVAL_GUARD,
      row_level: true, before_event: true, insert_update_delete: true }]);

    const before = await approvalRows(draftId);
    assert.equal(before.length, 1);
    assert.equal(before[0].approved_by, f.teacher.id);

    const update = await rejectionOf(pool.query(
      'UPDATE endodontics_treatment_attendance_approvals SET approved_at = clock_timestamp() WHERE attendance_id = $1', [attendanceId]));
    assert.equal(update.code, '23514');
    assert.equal(update.message, APPROVAL_IMMUTABLE);
    assert.match(String(update.where), /guard_endodontics_treatment_attendance_approval\(\)/);
    assert.deepEqual(await approvalRows(draftId), before);

    const remove = await rejectionOf(pool.query(
      'DELETE FROM endodontics_treatment_attendance_approvals WHERE attendance_id = $1', [attendanceId]));
    assert.equal(remove.code, '23514');
    assert.equal(remove.message, APPROVAL_IMMUTABLE);
    assert.match(String(remove.where), /guard_endodontics_treatment_attendance_approval\(\)/);
    assert.deepEqual(await approvalRows(draftId), before);

    // A second INSERT passes the BEFORE trigger (teacher context and open report still hold), then the primary key rejects it.
    const duplicate = await rejectionOf(pool.query(
      `INSERT INTO endodontics_treatment_attendance_approvals (attendance_id, draft_id, approved_by, teacher_habilitation_id)
       VALUES ($1, $2, $3, $4)`, [attendanceId, draftId, f.teacher.id, f.teacherPeriod]));
    assert.equal(duplicate.code, '23505');
    assert.equal(duplicate.constraint, APPROVAL_PRIMARY_KEY);
    assert.deepEqual(await approvalRows(draftId), before);
    assert.equal((await observe(f, draftUrl)).items[0].teacher_approval.teacher_habilitation_id, f.teacherPeriod);
  });

test('S2: approval after the report closes returns the documented conflict and creates no row',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const { draftId, draftUrl, attendanceId } = await openReportWithVisit(f);
    const before = await observe(f, draftUrl);
    assert.equal(before.items.length, 1);
    assert.equal(before.items[0].teacher_approval, null);
    const closed = await request('POST', `${draftUrl}/treatment-report/close`, f.tokens.teacher,
      { expected_version: before.reportVersion, expected_draft_version: before.draftVersion });
    assert.equal(closed.status, 200, JSON.stringify(closed.body));
    assert.equal(closed.body.status, 'closed');
    assert.equal(closed.body.closed_by, f.teacher.id);

    assert.deepEqual(await request('POST', `${draftUrl}/treatment-report/attendance/${attendanceId}/approve`, f.tokens.teacher),
      REPORT_CLOSED);
    assert.deepEqual(await approvalRows(draftId), []);
    const after = await observe(f, draftUrl);
    assert.deepEqual(after.items, before.items);
    assert.equal(after.draftVersion, before.draftVersion);
    assert.equal(after.reportVersion, String(Number(before.reportVersion) + 1));
    assert.equal(after.reportStatus, 'closed');
  });

test('S2 race: an approval and the teacher close of one open report stay consistent under concurrent HTTP requests',
  { skip: !selected, timeout: 180000 }, async () => {
    // Bounded concurrency check: a few rounds of simultaneous requests. It does not enumerate every interleaving.
    const f = await fixture();
    const rounds = 4;
    for (let round = 0; round < rounds; round += 1) {
      const { draftUrl, attendanceId } = await openReportWithVisit(f);
      const before = await observe(f, draftUrl);
      assert.equal(before.reportStatus, 'draft');
      assert.deepEqual(before.items.map(item => item.teacher_approval), [null]);
      const approvalUrl = `${draftUrl}/treatment-report/attendance/${attendanceId}/approve`;
      const [approval, close] = await Promise.all([
        request('POST', approvalUrl, f.tokens.teacher),
        request('POST', `${draftUrl}/treatment-report/close`, f.tokens.teacher,
          { expected_version: before.reportVersion, expected_draft_version: before.draftVersion }),
      ]);

      // Approval outcomes: 201 when the approval committed first, or the documented 409 when the close committed first.
      assert.ok([201, 409].includes(approval.status), `approval returned ${approval.status}`);
      if (approval.status === 201) {
        assert.equal(approval.body.id, attendanceId);
        assert.equal(approval.body.approved_by, f.teacher.id);
        assert.equal(approval.body.teacher_habilitation_id, f.teacherPeriod);
        assert.ok(Number.isFinite(Date.parse(approval.body.approved_at)));
      } else {
        assert.deepEqual(approval, REPORT_CLOSED);
      }
      // Close has no competing writer that changes its versions, so it must commit.
      assert.equal(close.status, 200, JSON.stringify(close.body));
      assert.equal(close.body.status, 'closed');
      assert.equal(close.body.closed_by, f.teacher.id);
      assert.ok(Number.isFinite(Date.parse(close.body.closed_at)));

      const after = await observe(f, draftUrl);
      assert.equal(after.reportStatus, 'closed');
      assert.equal(after.reportVersion, String(Number(before.reportVersion) + 1));
      assert.equal(after.draftVersion, before.draftVersion);
      assert.deepEqual(after.items.map(({ teacher_approval, ...visit }) => visit),
        before.items.map(({ teacher_approval, ...visit }) => visit));
      if (approval.status === 201) {
        // The approval committed before the close: the approval precedes the closure, and the listing shows it.
        assert.ok(Date.parse(approval.body.approved_at) <= Date.parse(close.body.closed_at));
        assert.deepEqual(after.items.map(item => item.teacher_approval?.approved_by), [f.teacher.id]);
        assert.deepEqual(after.items.map(item => item.teacher_approval?.teacher_habilitation_id), [f.teacherPeriod]);
      } else {
        assert.deepEqual(after.items.map(item => item.teacher_approval), [null]);
      }
      // After closure, any approval attempt conflicts and creates no row.
      assert.deepEqual(await request('POST', approvalUrl, f.tokens.teacher), REPORT_CLOSED);
      assert.deepEqual((await observe(f, draftUrl)).items, after.items);
    }
  });
