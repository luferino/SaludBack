import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { verifyDisposableIntegrationTarget } from '../helpers/disposable-integration-target.js';

const selected = process.env.DISPOSABLE_INTEGRATION_TARGET === 'true';
let pool, server, base, config, JwtTokenService, cleanDb;
let cleanupAuthorized = false;
const name = prefix => `${prefix}${randomUUID().replaceAll('-', '')}`;
const hidden = { status: 404, body: { error: { code: 'NOT_FOUND', message: 'hygiene preventive draft was not found' } } };
const paperConsent = { paper_signed: true, signer: 'parent', signer_name: 'Madre Fixture', signer_document: '12345678' };
async function request(method, path, token, body) {
  const response = await fetch(`${base}${path}`, { method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(9000) });
  const text = await response.text();
  return { status: response.status, body: text === '' ? null : JSON.parse(text) };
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

async function fixture() {
  const actors = (await pool.query(`INSERT INTO users(username,password_hash,role) VALUES
    ($1,'unused','admin'),($2,'unused','teacher'),($3,'unused','teacher'),
    ($4,'unused','estudiante'),($5,'unused','estudiante') RETURNING id,username,role`,
  [name('admin'), name('teacher'), name('otherteacher'), name('student'), name('otherstudent')])).rows;
  const [admin, teacher, otherTeacher, student, otherStudent] = actors;
  const careers = Object.fromEntries((await pool.query('SELECT code,id FROM careers')).rows.map(row => [row.code, row.id]));
  const context = async career => {
    const subject = (await pool.query('INSERT INTO subjects(name,career_id) VALUES ($1,$2) RETURNING id', [name('subject'), career])).rows[0].id;
    const group = (await pool.query('INSERT INTO academic_groups(academic_year,curriculum_semester,name,career_id) VALUES (2098,1,$1,$2) RETURNING id', [name('group'), career])).rows[0].id;
    await pool.query('INSERT INTO subject_academic_groups(subject_id,academic_group_id,career_id) VALUES ($1,$2,$3)', [subject, group, career]);
    return { subject, group };
  };
  const origin = await context(careers.odontology), other = await context(careers.odontology);
  const foreign = await context(careers.kinesiology);
  const teachers = (await pool.query(`INSERT INTO teachers(user_id,nombres,apellidos) VALUES
    ($1,'Teacher','Origin'),($2,'Teacher','Other') RETURNING id`, [teacher.id, otherTeacher.id])).rows;
  const students = (await pool.query(`INSERT INTO students(user_id,nombres,apellidos,codalumno) VALUES
    ($1,'Student','Author',$2),($3,'Student','Other',$4) RETURNING id`, [student.id, name('STU'), otherStudent.id, name('STU')])).rows;
  const teacherPeriods = (await pool.query(`INSERT INTO teacher_academic_habilitations(teacher_id,subject_id,academic_group_id,activated_by,activated_at)
    VALUES ($1,$2,$3,$4,clock_timestamp()),($5,$6,$7,$4,clock_timestamp()) RETURNING id`,
  [teachers[0].id, origin.subject, origin.group, admin.id, teachers[1].id, other.subject, other.group])).rows;
  const periods = (await pool.query(`INSERT INTO student_academic_habilitations(student_id,subject_id,academic_group_id,activated_by,activated_at)
    VALUES ($1,$2,$3,$4,clock_timestamp()),($5,$2,$3,$4,clock_timestamp()) RETURNING id`,
  [students[0].id, origin.subject, origin.group, admin.id, students[1].id])).rows;
  const patient = (await pool.query(`INSERT INTO patients(documento,nombres,apellidos,fecha_nacimiento,email,celular,sexo,direccion)
    VALUES ($1,'Fixture','Patient','2000-01-01',$2,'00000000','F','Fixture') RETURNING id`,
  [name('document'), `${name('patient')}@example.test`])).rows[0].id;
  await pool.query('INSERT INTO patient_assignments(patient_id,student_habilitation_id,subject_id,assigned_by) VALUES ($1,$2,$3,$4)',
    [patient, periods[0].id, origin.subject, teacher.id]);
  const tokenService = new JwtTokenService({ secret: config.jwtSecret, secretKid: config.jwtSecretKid,
    previousSecrets: config.jwtPreviousSecrets, expiresIn: config.jwtExpiresIn });
  const tokens = await Promise.all(actors.map(actor => tokenService.sign({ sub: actor.id, role: actor.role, username: actor.username })));
  return { admin, student, teacher, students, periods, teacherPeriods, patient, origin, other, foreign, tokens, teachers };
}

test('Hygiene admin name lookup returns unique options for patients with drafts, not the registry',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const [admin, teacher, , author] = f.tokens;
    const endpoint = '/hygiene-preventive-drafts';
    const insertPatient = async (first, last) => {
      const document = name('document');
      const result = await pool.query(`INSERT INTO patients(documento,nombres,apellidos,fecha_nacimiento,email,celular,sexo,direccion)
        VALUES ($1,$2,$3,'2000-01-01',$4,'00000000','F','Fixture') RETURNING id`,
      [document, first, last, `${name('patient')}@example.test`]);
      return { patient_id: result.rows[0].id, nombres: first, apellidos: last, document };
    };
    const { document, ...first } = await insertPatient('Ana Lookup%_', 'Alpha');
    const { document: _, ...second } = await insertPatient('Ana LookupXY', 'Zulu');
    await insertPatient('Ana Lookup%_', 'Excluded');
    assert.equal((await request('POST', '/hygiene-preventive-subjects', admin, { subject_id: f.origin.subject })).status, 201);
    for (const item of [first, second]) {
      await pool.query('INSERT INTO patient_assignments(patient_id,student_habilitation_id,subject_id,assigned_by) VALUES ($1,$2,$3,$4)',
        [item.patient_id, f.periods[0].id, f.origin.subject, f.teacher.id]);
    }
    for (const item of [first, first, second]) {
      assert.equal((await request('POST', endpoint, author, { patient_id: item.patient_id,
        subject_id: f.origin.subject, academic_group_id: f.origin.group })).status, 201);
    }
    const lookup = (q, token = admin, page = '') => request('GET', `${endpoint}/patient-options?q=${encodeURIComponent(q)}${page}`, token);
    const ok = (items, limit = 20, offset = 0) => ({ status: 200, body: { items, limit, offset } });
    assert.deepEqual(await lookup('ana LOOKUP'), ok([first, second]));
    assert.deepEqual(await lookup('ana lookup', admin, '&limit=1&offset=1'), ok([second], 1, 1));
    assert.deepEqual(await lookup('%_'), ok([first]));
    assert.deepEqual(await lookup('alpha'), ok([first]));
    assert.deepEqual(await lookup(document), ok([]));
    const denied = { status: 403, body: { error: { code: 'FORBIDDEN', message: 'Admin role required' } } };
    assert.deepEqual(await lookup('lookup', teacher), denied);
    assert.deepEqual(await lookup('lookup', author), denied);
    const filtered = await request('GET', `${endpoint}?patient_id=${first.patient_id}`, admin);
    assert.equal(filtered.status, 200);
    assert.deepEqual(filtered.body.items.map(item => item.patient_id), [first.patient_id, first.patient_id]);

    const { rowCount } = await pool.query("UPDATE users SET role = 'teacher' WHERE id = $1", [f.admin.id]);
    assert.equal(rowCount, 1);
    assert.deepEqual(await lookup('lookup'), {
      status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'Invalid or missing token' } },
    });
  });

test('Hygiene and Preventive draft policies round-trip through the real public API on the verified disposable target',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const [admin, teacher, otherTeacher, author, otherStudent] = f.tokens;
    const endpoint = '/hygiene-preventive-drafts';
    const input = { patient_id: f.patient, subject_id: f.origin.subject, academic_group_id: f.origin.group };
    const list = token => request('GET', `${endpoint}?patient_id=${f.patient}`, token);
    const before = await list(admin);
    assert.deepEqual(before, { status: 200, body: { items: [] } });
    const disabled = await request('POST', endpoint, author, input);
    assert.equal(disabled.status, 403);
    assert.deepEqual(await list(admin), before);
    assert.equal((await request('POST', '/hygiene-preventive-subjects', admin, { subject_id: f.foreign.subject })).status, 404);
    assert.equal((await request('POST', '/hygiene-preventive-subjects', admin, { subject_id: f.origin.subject })).status, 201);
    const duplicate = await request('POST', '/hygiene-preventive-subjects', admin, { subject_id: f.origin.subject });
    assert.deepEqual(duplicate, { status: 409, body: { error: { code: 'CONFLICT', message: 'subject is already enabled for hygiene and preventive dentistry' } } });
    assert.equal((await request('POST', '/hygiene-preventive-subjects', admin, { subject_id: f.other.subject })).status, 201);

    const content = {
      medical_history: { diabetes: null, pregnant: false, taking_medication: true, taking_medication_detail: 'Enalapril' },
      odontogram: { 11: { state: 'present', surfaces: { occlusal: ['caries'], distal: ['caries', 'filled'] } }, 16: { state: 'absent' } },
      indices: { ceo_d: { c: 3, e: 1, o: 2 }, cpo_d: null },
    };
    const first = await request('POST', endpoint, author, { ...input, content });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const id = first.body.id;
    assert.deepEqual(first.body.content, { ...content, indices: { ceo_d: { c: 3, e: 1, o: 2, total: 6 }, cpo_d: null } });
    assert.equal(first.body.author_id, f.student.id);
    assert.equal(first.body.origin_student_habilitation_id, f.periods[0].id);
    assert.equal(first.body.status, 'draft');
    const second = await request('POST', endpoint, author, input);
    assert.equal(second.status, 201); assert.notEqual(second.body.id, id);
    assert.equal(second.body.clinical_record_id, first.body.clinical_record_id);
    assert.deepEqual(second.body.content, {});

    const url = `${endpoint}/${id}`;
    for (const token of [author, teacher, admin]) assert.deepEqual(await request('GET', url, token), { status: 200, body: first.body });
    for (const token of [otherTeacher, otherStudent]) {
      assert.deepEqual(await request('GET', url, token), hidden);
      assert.deepEqual(await list(token), { status: 200, body: { items: [] } });
    }
    assert.deepEqual(await request('GET', '/hygiene-preventive-subjects/mine', author),
      { status: 200, body: { items: [{ subject_id: f.origin.subject, academic_group_id: f.origin.group }] } });
    const snapshot = await list(admin);
    for (const token of [teacher, admin]) {
      assert.equal((await request('PATCH', url, token, { expected_version: '1', content: {} })).status, 403);
      assert.deepEqual(await list(admin), snapshot);
    }
    for (const body of [{ content: { indices: { ceo_d: { c: 10, e: 5, o: 6 } } } }, { author_id: f.admin.id }]) {
      assert.equal((await request('POST', endpoint, author, { ...input, ...body })).status, 400);
      assert.deepEqual(await list(admin), snapshot);
    }
    const parallel = await Promise.all([false, null].map(answer => request('PATCH', url, author,
      { expected_version: '1', content: { medical_history: { diabetes: answer } } })));
    assert.deepEqual(parallel.map(result => result.status).sort(), [200, 409]);
    const winner = parallel.find(result => result.status === 200).body;
    assert.equal(winner.version, '2');
    assert.deepEqual(await request('GET', url, author), { status: 200, body: winner });
    assert.equal((await request('GET', `${endpoint}/${second.body.id}`, author)).body.version, '1');

    // Public revocation ends the old assignment; a fresh valid period and assignment restore the author.
    const revoked = await request('POST', `/student-habilitations/${f.periods[0].id}/revoke`, teacher, {});
    assert.equal(revoked.status, 200, JSON.stringify(revoked.body));
    assert.deepEqual(await request('GET', url, author), hidden);
    assert.deepEqual(await request('GET', '/hygiene-preventive-subjects/mine', author), { status: 200, body: { items: [] } });
    assert.deepEqual(await request('PATCH', url, author, { expected_version: '2', content: {} }), hidden);
    assert.deepEqual(await request('GET', url, admin), { status: 200, body: winner });
    const period = (await pool.query(`INSERT INTO student_academic_habilitations(student_id,subject_id,academic_group_id,activated_by,activated_at)
      VALUES ($1,$2,$3,$4,clock_timestamp()) RETURNING id`, [f.students[0].id, f.origin.subject, f.origin.group, f.teacher.id])).rows[0].id;
    await pool.query('INSERT INTO patient_assignments(patient_id,student_habilitation_id,subject_id,assigned_by) VALUES ($1,$2,$3,$4)',
      [f.patient, period, f.origin.subject, f.teacher.id]);
    const restored = await request('PATCH', url, author, { expected_version: '2', content: { odontogram: { 11: { state: 'to_extract' } } } });
    assert.equal(restored.status, 200); assert.equal(restored.body.version, '3');
    assert.equal(restored.body.origin_student_habilitation_id, f.periods[0].id);
    assert.deepEqual(restored.body.content, { odontogram: { 11: { state: 'to_extract' } } });
    assert.equal((await list(admin)).body.items.length, 2);
  });

test('S6: the student author logs, edits and deletes a pending procedure entry through the public API; others get the draft-not-found answer',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const [admin, teacher, , author, otherStudent] = f.tokens;
    const endpoint = '/hygiene-preventive-drafts';
    const input = { patient_id: f.patient, subject_id: f.origin.subject, academic_group_id: f.origin.group };
    assert.equal((await request('POST', '/hygiene-preventive-subjects', admin, { subject_id: f.origin.subject })).status, 201);
    const draft = await request('POST', endpoint, author, input);
    assert.equal(draft.status, 201, JSON.stringify(draft.body));
    const procedures = `${endpoint}/${draft.body.id}/procedures`;
    const today = new Date().toISOString().slice(0, 10);
    assert.equal((await request('POST', `${endpoint}/${draft.body.id}/consent`, author, paperConsent)).status, 201);
    const added = await request('POST', procedures, author, { procedure_date: today, description: 'Profilaxis y topicación con flúor' });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    assert.equal(added.body.status, 'pending');
    assert.equal(added.body.draft_id, draft.body.id);
    assert.equal(added.body.procedure_date, today);
    assert.equal(added.body.student_name, 'Student Author');
    assert.equal(added.body.version, '1');
    assert.equal(added.body.approved_by, null);
    assert.equal(added.body.teacher_name, null);
    for (const token of [author, teacher, admin]) {
      assert.deepEqual(await request('GET', procedures, token), { status: 200, body: { items: [added.body] } });
    }
    assert.deepEqual(await request('GET', `${procedures}?status=pending`, author),
      { status: 400, body: { error: { code: 'BAD_REQUEST', message: 'query parameters are not supported' } } });
    const entry = `${procedures}/${added.body.id}`;
    const edited = await request('PATCH', entry, author, { expected_version: '1', procedure_date: today, description: 'Control de placa' });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    assert.equal(edited.body.status, 'pending');
    assert.equal(edited.body.version, '2');
    assert.equal(edited.body.description, 'Control de placa');
    const stale = await request('PATCH', entry, author, { expected_version: '1', procedure_date: today, description: 'Stale' });
    assert.deepEqual(stale, { status: 409, body: { error: { code: 'CONFLICT', message: 'procedure entry version changed; reload before saving' } } });
    assert.deepEqual(await request('GET', procedures, author), { status: 200, body: { items: [edited.body] } });
    assert.deepEqual(await request('POST', procedures, otherStudent, { procedure_date: today, description: 'x' }), hidden);
    assert.deepEqual(await request('GET', procedures, otherStudent), hidden);
    assert.deepEqual(await request('PATCH', entry, otherStudent, { expected_version: '2', procedure_date: today, description: 'x' }), hidden);
    assert.deepEqual(await request('DELETE', `${entry}?expected_version=2`, otherStudent), hidden);
    assert.equal((await request('POST', procedures, teacher, { procedure_date: today, description: 'x' })).status, 403);
    assert.equal((await request('POST', procedures, author, { procedure_date: today, description: '   ' })).status, 400);
    assert.deepEqual(await request('DELETE', `${entry}?expected_version=2`, author), { status: 204, body: null });
    assert.deepEqual(await request('GET', procedures, author), { status: 200, body: { items: [] } });
  });

test('S5: the teacher of the draft context approves a pending procedure entry; approved entries are final',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const [admin, teacher, otherTeacher, author] = f.tokens;
    const endpoint = '/hygiene-preventive-drafts';
    const input = { patient_id: f.patient, subject_id: f.origin.subject, academic_group_id: f.origin.group };
    const permissionDenied = { status: 403, body: { error: { code: 'FORBIDDEN', message: "Permission 'hygiene-preventive-drafts:approve' required" } } };
    const changedRejected = { status: 409, body: { error: { code: 'CONFLICT', message: 'approved procedure entries cannot be changed' } } };
    assert.equal((await request('POST', '/hygiene-preventive-subjects', admin, { subject_id: f.origin.subject })).status, 201);
    const draft = await request('POST', endpoint, author, input);
    assert.equal(draft.status, 201, JSON.stringify(draft.body));
    const procedures = `${endpoint}/${draft.body.id}/procedures`;
    const today = new Date().toISOString().slice(0, 10);
    assert.equal((await request('POST', `${endpoint}/${draft.body.id}/consent`, author, paperConsent)).status, 201);
    const added = await request('POST', procedures, author, { procedure_date: today, description: 'Profilaxis y topicación con flúor' });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const entry = `${procedures}/${added.body.id}`;
    const approval = `${entry}/approval`;
    const historyUrl = `/odontology-patient-history/${f.patient}`;
    const firstPage = `${historyUrl}?limit=50&offset=0`;
    for (const token of [author, teacher]) {
      assert.deepEqual(await request('GET', firstPage, token), { status: 200, body: { items: [] } });
    }
    const anonymous = await fetch(`${base}${firstPage}`, { signal: AbortSignal.timeout(9000) });
    assert.equal(anonymous.status, 401);
    // Students and admins never approve, even when the approve permission is present in the request.
    assert.deepEqual(await request('POST', approval, author, { expected_version: '1' }), permissionDenied);
    assert.deepEqual(await request('POST', approval, admin, { expected_version: '1' }), permissionDenied);
    // A teacher of another group cannot see the origin draft, so the answer is the draft-not-found body.
    assert.deepEqual(await request('POST', approval, otherTeacher, { expected_version: '1' }), hidden);
    assert.deepEqual(await request('POST', `${procedures}/999999999/approval`, teacher, { expected_version: '1' }),
      { status: 404, body: { error: { code: 'NOT_FOUND', message: 'procedure entry was not found' } } });
    assert.deepEqual(await request('POST', approval, teacher, { expected_version: '1', approved_by: f.teacher.id }),
      { status: 400, body: { error: { code: 'BAD_REQUEST', message: 'allowed fields: expected_version' } } });
    const approved = await request('POST', approval, teacher, { expected_version: '1' });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.status, 'approved');
    assert.equal(approved.body.approved_by, f.teacher.id);
    assert.equal(approved.body.teacher_name, 'Teacher Origin');
    assert.equal(approved.body.version, '2');
    assert.match(approved.body.approved_at, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(approved.body.student_name, 'Student Author');
    // Approval is final: a second approval, or any student edit or delete, is rejected before any write.
    assert.deepEqual(await request('POST', approval, teacher, { expected_version: '2' }),
      { status: 409, body: { error: { code: 'CONFLICT', message: 'procedure entry is already approved' } } });
    assert.deepEqual(await request('PATCH', entry, author, { expected_version: '2', procedure_date: today, description: 'Cambio' }), changedRejected);
    assert.deepEqual(await request('DELETE', `${entry}?expected_version=2`, author), changedRejected);
    assert.deepEqual(await request('GET', procedures, author), { status: 200, body: { items: [approved.body] } });
    assert.deepEqual(await request('GET', procedures, teacher), { status: 200, body: { items: [approved.body] } });
    // A pending entry with a stale version must reload before approval; approval does not bump the draft version.
    const second = await request('POST', procedures, author, { procedure_date: today, description: 'Sellado de fosas y fisuras' });
    assert.equal(second.status, 201, JSON.stringify(second.body));
    assert.deepEqual(await request('POST', `${procedures}/${second.body.id}/approval`, teacher, { expected_version: '2' }),
      { status: 409, body: { error: { code: 'CONFLICT', message: 'procedure entry version changed; reload before saving' } } });
    const secondApproved = await request('POST', `${procedures}/${second.body.id}/approval`, teacher, { expected_version: '1' });
    assert.equal(secondApproved.status, 200, JSON.stringify(secondApproved.body));
    assert.equal(secondApproved.body.status, 'approved');
    const historyItem = item => ({ kind: 'hygiene_procedure', id: item.id, draft_id: draft.body.id,
      status: 'approved', finalized_at: item.approved_at });
    const summary = [historyItem(secondApproved.body), historyItem(approved.body)];
    for (const token of [author, teacher]) {
      const page = await request('GET', firstPage, token);
      assert.deepEqual(page, { status: 200, body: { items: summary } });
      for (const item of page.body.items) {
        assert.match(item.id, /^[1-9]\d*$/);
        assert.match(item.draft_id, /^[1-9]\d*$/);
      }
    }
    assert.deepEqual(await request('GET', `${historyUrl}?limit=1&offset=1`, teacher),
      { status: 200, body: { items: [summary[1]] } });
    assert.deepEqual(await request('GET', historyUrl, otherTeacher), { status: 200, body: { items: [] } });
    assert.equal((await request('GET', `${endpoint}/${draft.body.id}`, author)).body.version, '1');
  });

test('S7: the paper consent gates procedure entries; the parent or an adult patient declares it, the history keeps every declaration, and a minor patient cannot sign for themself',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const [admin, teacher, otherTeacher, author, otherStudent] = f.tokens;
    const endpoint = '/hygiene-preventive-drafts';
    const input = { patient_id: f.patient, subject_id: f.origin.subject, academic_group_id: f.origin.group };
    const today = new Date().toISOString().slice(0, 10);
    const entry = { procedure_date: today, description: 'Profilaxis y topicación con flúor' };
    const gate = { status: 409, body: { error: { code: 'CONFLICT', message: 'signed paper consent is required before logging procedures' } } };
    const writeDenied = { status: 403, body: { error: { code: 'FORBIDDEN', message: "Permission 'hygiene-preventive-drafts:write' required" } } };
    assert.equal((await request('POST', '/hygiene-preventive-subjects', admin, { subject_id: f.origin.subject })).status, 201);
    const draft = await request('POST', endpoint, author, input);
    assert.equal(draft.status, 201, JSON.stringify(draft.body));
    const consent = `${endpoint}/${draft.body.id}/consent`;
    const procedures = `${endpoint}/${draft.body.id}/procedures`;

    // Entries are gated by a declaration; the rejected entry leaves no row behind.
    assert.deepEqual(await request('POST', procedures, author, entry), gate);
    assert.deepEqual(await request('GET', procedures, author), { status: 200, body: { items: [] } });
    assert.deepEqual(await request('GET', consent, author), { status: 200, body: { current_declaration_id: null, declarations: [] } });
    assert.deepEqual(await request('POST', consent, teacher, paperConsent), writeDenied);
    assert.deepEqual(await request('POST', consent, otherStudent, paperConsent), hidden);
    assert.deepEqual(await request('GET', consent, otherStudent), hidden);
    assert.deepEqual(await request('GET', consent, otherTeacher), hidden);

    const patient = (await pool.query('SELECT nombres, apellidos, documento FROM patients WHERE id = $1', [f.patient])).rows[0];
    const first = await request('POST', consent, author, paperConsent);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.deepEqual(Object.keys(first.body).sort(), ['declared_at', 'declared_by', 'draft_id', 'id', 'signer', 'signer_document', 'signer_name']);
    assert.equal(first.body.signer, 'parent');
    assert.equal(first.body.signer_name, 'Madre Fixture');
    assert.equal(first.body.signer_document, '12345678');
    assert.equal(first.body.declared_by, f.student.id);
    assert.equal(first.body.draft_id, draft.body.id);
    // Adult patient: the server copies the patient's name and documento; the request sends neither.
    const second = await request('POST', consent, author, { paper_signed: true, signer: 'patient' });
    assert.equal(second.status, 201, JSON.stringify(second.body));
    assert.equal(second.body.signer, 'patient');
    assert.equal(second.body.signer_name, `${patient.nombres} ${patient.apellidos}`);
    assert.equal(second.body.signer_document, patient.documento);
    assert.equal((await request('GET', `${endpoint}/${draft.body.id}`, author)).body.version, '1');

    // Oldest first; the current declaration is the latest one, and every reader in the draft context sees the same history.
    const history = { current_declaration_id: second.body.id, declarations: [first.body, second.body] };
    for (const token of [author, teacher, admin]) assert.deepEqual(await request('GET', consent, token), { status: 200, body: history });
    assert.equal((await request('POST', procedures, author, entry)).status, 201);

    // A minor patient cannot be the signer; a parent may sign for them. The rejected request persists nothing.
    const minor = (await pool.query(`INSERT INTO patients(documento,nombres,apellidos,fecha_nacimiento,email,celular,sexo,direccion)
      VALUES ($1,'Minor','Fixture',$2,$3,'00000000','F','Fixture') RETURNING id`,
    [String(Math.floor(10000000 + Math.random() * 90000000)), `${new Date().getUTCFullYear() - 10}-01-01`, `${name('minor')}@example.test`])).rows[0].id;
    await pool.query('INSERT INTO patient_assignments(patient_id,student_habilitation_id,subject_id,assigned_by) VALUES ($1,$2,$3,$4)',
      [minor, f.periods[0].id, f.origin.subject, f.teacher.id]);
    const minorDraft = await request('POST', endpoint, author, { ...input, patient_id: minor });
    assert.equal(minorDraft.status, 201, JSON.stringify(minorDraft.body));
    const minorConsent = `${endpoint}/${minorDraft.body.id}/consent`;
    assert.deepEqual(await request('POST', minorConsent, author, { paper_signed: true, signer: 'patient' }),
      { status: 400, body: { error: { code: 'BAD_REQUEST', message: 'a parent must sign for a patient under 18' } } });
    assert.deepEqual(await request('GET', minorConsent, author), { status: 200, body: { current_declaration_id: null, declarations: [] } });
    const minorParent = await request('POST', minorConsent, author, paperConsent);
    assert.equal(minorParent.status, 201, JSON.stringify(minorParent.body));
    assert.equal((await request('GET', minorConsent, author)).body.declarations.length, 1);
  });
