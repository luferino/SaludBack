import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { verifyDisposableIntegrationTarget } from '../helpers/disposable-integration-target.js';

const selected = process.env.DISPOSABLE_INTEGRATION_TARGET === 'true';
let pool, server, base, config, JwtTokenService, cleanDb;
let cleanupAuthorized = false;
const name = prefix => `${prefix}${randomUUID().replaceAll('-', '')}`;
const hidden = { status: 404, body: { error: { code: 'NOT_FOUND', message: 'oral surgery draft was not found' } } };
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
  return { admin, student, teacher, students, periods, teacherPeriods, patient, origin, other, foreign, tokens };
}

test('Oral Surgery draft policies round-trip through the real public API on the verified disposable target',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const [admin, teacher, otherTeacher, author, otherStudent] = f.tokens;
    const endpoint = '/oral-surgery-drafts';
    const input = { patient_id: f.patient, subject_id: f.origin.subject, academic_group_id: f.origin.group };
    const list = token => request('GET', `${endpoint}?patient_id=${f.patient}`, token);
    const before = await list(admin);
    assert.deepEqual(before, { status: 200, body: { items: [] } });
    const disabled = await request('POST', endpoint, author, input);
    assert.equal(disabled.status, 403);
    assert.deepEqual(await list(admin), before);
    assert.equal((await request('POST', '/oral-surgery-subjects', admin, { subject_id: f.foreign.subject })).status, 404);
    assert.equal((await request('POST', '/oral-surgery-subjects', admin, { subject_id: f.origin.subject })).status, 201);
    const duplicate = await request('POST', '/oral-surgery-subjects', admin, { subject_id: f.origin.subject });
    assert.deepEqual(duplicate, { status: 409, body: { error: { code: 'CONFLICT', message: 'subject is already enabled for oral surgery' } } });
    assert.equal((await request('POST', '/oral-surgery-subjects', admin, { subject_id: f.other.subject })).status, 201);

    const content = { medical_history: { hospitalized: null, taking_medication: false }, treatment_plan: { procedure: 'Pending' } };
    const first = await request('POST', endpoint, author, { ...input, content });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const id = first.body.id;
    assert.deepEqual(first.body.content, content);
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
    const snapshot = await list(admin);
    for (const token of [teacher, admin]) {
      assert.equal((await request('PATCH', url, token, { expected_version: '1', content: {} })).status, 403);
      assert.deepEqual(await list(admin), snapshot);
    }
    for (const body of [{ content: { medical_history: { hospitalized: 'No' } } }, { author_id: f.admin.id }]) {
      assert.equal((await request('POST', endpoint, author, { ...input, ...body })).status, 400);
      assert.deepEqual(await list(admin), snapshot);
    }
    const parallel = await Promise.all([false, null].map(answer => request('PATCH', url, author,
      { expected_version: '1', content: { medical_history: { hospitalized: answer } } })));
    assert.deepEqual(parallel.map(result => result.status).sort(), [200, 409]);
    const winner = parallel.find(result => result.status === 200).body;
    assert.equal(winner.version, '2');
    assert.deepEqual(await request('GET', url, author), { status: 200, body: winner });
    assert.equal((await request('GET', `${endpoint}/${second.body.id}`, author)).body.version, '1');

    // Public revocation ends the old assignment; a fresh valid period and assignment restore the author.
    const revoked = await request('POST', `/student-habilitations/${f.periods[0].id}/revoke`, teacher, {});
    assert.equal(revoked.status, 200, JSON.stringify(revoked.body));
    assert.deepEqual(await request('GET', url, author), hidden);
    assert.deepEqual(await list(author), { status: 200, body: { items: [] } });
    assert.deepEqual(await request('PATCH', url, author, { expected_version: '2', content: {} }), hidden);
    assert.deepEqual(await request('GET', url, admin), { status: 200, body: winner });
    const period = (await pool.query(`INSERT INTO student_academic_habilitations(student_id,subject_id,academic_group_id,activated_by,activated_at)
      VALUES ($1,$2,$3,$4,clock_timestamp()) RETURNING id`, [f.students[0].id, f.origin.subject, f.origin.group, f.teacher.id])).rows[0].id;
    await pool.query('INSERT INTO patient_assignments(patient_id,student_habilitation_id,subject_id,assigned_by) VALUES ($1,$2,$3,$4)',
      [f.patient, period, f.origin.subject, f.teacher.id]);
    const restored = await request('PATCH', url, author, { expected_version: '2', content: { medical_history: { hospitalized: null } } });
    assert.equal(restored.status, 200); assert.equal(restored.body.version, '3');
    assert.equal(restored.body.origin_student_habilitation_id, f.periods[0].id);
    assert.deepEqual(restored.body.content, { medical_history: { hospitalized: null } });
    assert.equal((await list(admin)).body.items.length, 2);
  });

const consentPdf = Buffer.from('%PDF-1.7\n% synthetic fixture, no personal data\n%%EOF\n');
const uploadConsentPdf = (path, token) => fetch(`${base}${path}`, { method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/pdf' },
  body: consentPdf, signal: AbortSignal.timeout(9000) });

test('S2/S3/S5: signed-paper declarations preserve history and require renewal after any treatment-plan change',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const [admin, teacher, outsider, author, otherStudent] = f.tokens;
    await request('POST', '/oral-surgery-subjects', admin, { subject_id: f.origin.subject });
    const created = await request('POST', '/oral-surgery-drafts', author, {
      patient_id: f.patient, subject_id: f.origin.subject, academic_group_id: f.origin.group,
      content: { treatment_plan: { procedure: 'Plan A' } },
    });
    assert.equal(created.status, 201);
    const draft = '/oral-surgery-drafts/' + created.body.id, url = draft + '/consent';
    const history = token => request('GET', url, token);
    const initial = await history(admin);
    assert.deepEqual(initial, { status: 200, body: {
      draft_version: '1', plan_revision: '1', current_declaration_id: null, declarations: [],
    } });
    for (const token of [teacher, admin]) {
      const denied = await request('POST', url, token, { expected_version: '1', paper_signed: true });
      assert.equal(denied.status, 403);
      assert.deepEqual(await history(admin), initial);
    }
    for (const token of [outsider, otherStudent]) {
      assert.deepEqual(await history(token), hidden);
    }
    assert.deepEqual(await request('POST', url, otherStudent, { expected_version: '1', paper_signed: true }), hidden);
    for (const body of [{ expected_version: '1', paper_signed: false },
      { expected_version: '1', paper_signed: true, declared_by: f.admin.id }]) {
      assert.equal((await request('POST', url, author, body)).status, 400);
      assert.deepEqual(await history(admin), initial);
    }
    assert.deepEqual(await request('POST', url, author, { expected_version: '2', paper_signed: true }),
      { status: 409, body: { error: { code: 'CONFLICT', message: 'draft version changed; reload before saving' } } });
    assert.deepEqual(await history(admin), initial);
    const declared = await request('POST', url, author, { expected_version: '1', paper_signed: true });
    assert.equal(declared.status, 201);
    assert.equal(declared.body.declared_by, f.student.id);
    assert.equal(declared.body.draft_version, '1'); assert.equal(declared.body.plan_revision, '1');
    assert.deepEqual(declared.body.treatment_plan, { procedure: 'Plan A' });
    assert.ok(Number.isFinite(Date.parse(declared.body.declared_at)));
    assert.deepEqual(await request('GET', draft, author), { status: 200, body: created.body });
    const stored = await history(teacher);
    assert.equal(stored.body.current_declaration_id, declared.body.id);
    assert.deepEqual(stored.body.declarations, [declared.body]);
    const save = (version, content) => request('PATCH', draft, author, { expected_version: version, content });
    assert.equal((await save('1', { treatment_plan: { procedure: 'Plan A' }, medical_history: { hospitalized: false } })).status, 200);
    assert.equal((await history(author)).body.current_declaration_id, declared.body.id);
    assert.equal((await save('2', { treatment_plan: { procedure: 'Plan B' } })).status, 200);
    let state = await history(author);
    assert.equal(state.body.current_declaration_id, null); assert.equal(state.body.plan_revision, '2');
    assert.deepEqual(state.body.declarations, [declared.body]);
    const obsoleteAttachment = await uploadConsentPdf(`${draft}/consent/${declared.body.id}/attachment`, author);
    assert.equal(obsoleteAttachment.status, 409);
    assert.deepEqual(await obsoleteAttachment.json(), { error: { code: 'CONFLICT', message: 'consent declaration is not for the current plan' } });
    assert.deepEqual(await history(author), state);
    assert.equal((await save('3', { treatment_plan: { procedure: 'Plan A' } })).status, 200);
    state = await history(author);
    assert.equal(state.body.current_declaration_id, null); assert.equal(state.body.plan_revision, '3');
    assert.deepEqual(state.body.declarations, [declared.body]);
    const renewed = await request('POST', url, author, { expected_version: '4', paper_signed: true });
    assert.equal(renewed.status, 201); assert.notEqual(renewed.body.id, declared.body.id);
    state = await history(author);
    assert.equal(state.body.current_declaration_id, renewed.body.id);
    assert.deepEqual(state.body.declarations, [declared.body, renewed.body]);
    assert.equal((await request('POST', '/student-habilitations/' + f.periods[0].id + '/revoke', teacher, {})).status, 200);
    const beforeDenied = await history(admin);
    assert.deepEqual(await history(author), hidden);
    assert.deepEqual(await request('POST', url, author, { expected_version: '4', paper_signed: true }), hidden);
    assert.deepEqual(await history(admin), beforeDenied);
  });

test('S1/S2/S3: operative report saves are versioned, visibility follows origin, and teacher closure is immutable',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const [admin, teacher, outsider, author, otherStudent] = f.tokens;
    await request('POST', '/oral-surgery-subjects', admin, { subject_id: f.origin.subject });
    const encounter = await request('POST', '/oral-surgery-drafts', author, {
      patient_id: f.patient, subject_id: f.origin.subject, academic_group_id: f.origin.group,
      content: { treatment_plan: { procedure: 'Independent preoperative plan' } },
    });
    assert.equal(encounter.status, 201);
    const url = `/oral-surgery-drafts/${encounter.body.id}`;
    const reportUrl = `${url}/operative-report`;
    const consent = await request('POST', `${url}/consent`, author, { expected_version: '1', paper_signed: true });
    assert.equal(consent.status, 201);
    const authorization = await request('POST', `${url}/authorizations`, teacher, {
      expected_version: '1', consent_declaration_id: consent.body.id, paper_consent_verified: true,
    });
    assert.equal(authorization.status, 201);
    const emptyReport = { status: 404, body: { error: { code: 'NOT_FOUND', message: 'oral surgery operative report was not found' } } };
    const initialDraft = await request('GET', url, admin);
    const initialConsentHistory = await request('GET', `${url}/consent`, admin);
    const initialAuthorizationHistory = await request('GET', `${url}/authorizations`, admin);
    assert.deepEqual(await request('POST', `${reportUrl}/close`, teacher, {
      expected_version: '1', expected_draft_version: '1',
    }), emptyReport);
    assert.deepEqual(await request('GET', reportUrl, admin), emptyReport);
    assert.deepEqual(await request('GET', url, admin), initialDraft);
    assert.deepEqual(await request('GET', `${url}/consent`, admin), initialConsentHistory);
    assert.deepEqual(await request('GET', `${url}/authorizations`, admin), initialAuthorizationHistory);
    const content = { asepsis: { extraoral: 'Recorded', intraoral: 'Recorded' },
      anesthesia: { technique: 'Local', drug: 'Recorded', dose: 'Recorded' },
      extraction: { teeth: '18', technique: 'Recorded', suture: 'Recorded' },
      prescription: { medications: 'Recorded', route: 'Oral', dose: 'Recorded', frequency: 'Recorded', duration: 'Recorded' },
      postoperative_instructions: 'Recorded', operative_incident: null };
    const save = (version, draftVersion, value) => request('PATCH', reportUrl, author, {
      expected_version: version, expected_draft_version: draftVersion, content: value,
    });
    const created = await request('POST', reportUrl, author, { expected_draft_version: '1', content: {} });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.status, 'draft'); assert.equal(created.body.version, '1');
    const patientHistory = `/odontology-patient-history/${f.patient}`;
    assert.deepEqual(await request('GET', patientHistory, author), { status: 200, body: { items: [] } });
    const attachmentUrl = `${url}/consent/${consent.body.id}/attachment`;
    const readAttachment = token => fetch(`${base}${attachmentUrl}`, {
      headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(9000) });
    const baselineConsent = await request('GET', `${url}/consent`, author);
    const uploaded = await uploadConsentPdf(attachmentUrl, author);
    assert.equal(uploaded.status, 201); assert.equal(await uploaded.text(), '');
    assert.deepEqual(await request('GET', `${url}/consent`, author), baselineConsent);
    for (const token of [author, teacher]) {
      const downloaded = await readAttachment(token);
      assert.equal(downloaded.status, 200);
      assert.equal(downloaded.headers.get('cache-control'), 'no-store');
      assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), consentPdf);
    }
    for (const token of [outsider, otherStudent]) {
      const denied = await readAttachment(token);
      assert.equal(denied.status, 404);
      assert.deepEqual(await denied.json(), { error: { code: 'NOT_FOUND', message: 'consent attachment was not found' } });
    }
    const deniedAdmin = await readAttachment(admin);
    assert.equal(deniedAdmin.status, 403);
    assert.deepEqual(await deniedAdmin.json(), { error: { code: 'FORBIDDEN', message: 'clinical consent attachment access required' } });
    const duplicateAttachment = await uploadConsentPdf(attachmentUrl, author);
    assert.equal(duplicateAttachment.status, 409);
    assert.deepEqual(await duplicateAttachment.json(), { error: { code: 'CONFLICT', message: 'consent attachment already exists' } });
    assert.equal((await request('GET', reportUrl, otherStudent)).status, 404);
    assert.deepEqual((await request('GET', reportUrl, admin)).body.content, {});
    assert.equal((await save('9', '1', content)).status, 409);
    assert.equal((await request('GET', reportUrl, admin)).body.version, '1');
    const updated = await save('1', '1', content);
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.equal(updated.body.version, '2'); assert.deepEqual(updated.body.content, content);
    assert.deepEqual((await request('GET', url, author)).body.content, encounter.body.content);
    const concurrent = await Promise.all([0, 1].map(() => save('2', '1', content)));
    assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 409]);
    const winner = concurrent.find(result => result.status === 200);
    assert.equal(winner.body.version, '3');
    const preoperativeEdit = await request('PATCH', url, author, {
      expected_version: '1', content: { treatment_plan: { procedure: 'Independent preoperative plan' }, medical_history: { hospitalized: false } },
    });
    assert.equal(preoperativeEdit.status, 200);
    assert.equal((await request('POST', `${reportUrl}/close`, teacher, {
      expected_version: '3', expected_draft_version: '1',
    })).status, 409);
    const currentAuthorization = await request('POST', `${url}/authorizations`, teacher, {
      expected_version: '2', consent_declaration_id: consent.body.id, paper_consent_verified: true,
    });
    assert.equal(currentAuthorization.status, 201);
    const reportBeforeRejectedClose = await request('GET', reportUrl, admin);
    const draftBeforeRejectedClose = await request('GET', url, admin);
    const authorizationsBeforeRejectedClose = await request('GET', `${url}/authorizations`, admin);
    const consentBeforeRejectedClose = await request('GET', `${url}/consent`, admin);
    assert.deepEqual(await request('POST', `${reportUrl}/close`, teacher, {
      expected_version: '3', expected_draft_version: '2',
    }), { status: 409, body: { error: { code: 'CONFLICT',
      message: 'operative report does not match current clinical version; save it before closing' } } });
    assert.deepEqual(await request('GET', reportUrl, admin), reportBeforeRejectedClose);
    assert.deepEqual(await request('GET', url, admin), draftBeforeRejectedClose);
    assert.deepEqual(await request('GET', `${url}/authorizations`, admin), authorizationsBeforeRejectedClose);
    assert.deepEqual(await request('GET', `${url}/consent`, admin), consentBeforeRejectedClose);
    const resaved = await save('3', '2', content);
    assert.equal(resaved.status, 200); assert.equal(resaved.body.version, '4');
    const closed = await request('POST', `${reportUrl}/close`, teacher, {
      expected_version: '4', expected_draft_version: '2',
    });
    assert.equal(closed.status, 200, JSON.stringify(closed.body));
    assert.equal(closed.body.status, 'closed'); assert.equal(closed.body.closed_by, f.teacher.id);
    assert.ok(Number.isFinite(Date.parse(closed.body.closed_at)));
    const historyItem = { kind: 'oral_surgery', id: encounter.body.id, draft_id: encounter.body.id,
      status: 'closed', finalized_at: closed.body.closed_at };
    for (const token of [teacher, author, admin]) {
      assert.deepEqual(await request('GET', patientHistory, token), { status: 200, body: { items: [historyItem] } });
    }
    for (const token of [outsider, otherStudent]) {
      assert.deepEqual(await request('GET', patientHistory, token), { status: 200, body: { items: [] } });
    }
    assert.equal((await save('4', '2', content)).status, 409);
    const immutable = { status: 409, body: { error: { code: 'CONFLICT', message: 'closed oral surgery encounter is immutable' } } };
    const closedAttachment = await uploadConsentPdf(attachmentUrl, author);
    assert.equal(closedAttachment.status, 409);
    assert.deepEqual(await closedAttachment.json(), immutable.body);
    assert.deepEqual(await request('PATCH', url, author, {
      expected_version: '2', content: { treatment_plan: { procedure: 'Changed' } },
    }), immutable);
    const consents = await request('GET', `${url}/consent`, admin);
    const authorizations = await request('GET', `${url}/authorizations`, admin);
    assert.deepEqual(await request('POST', `${url}/consent`, author, { expected_version: '2', paper_signed: true }), immutable);
    assert.deepEqual(await request('POST', `${url}/authorizations`, teacher, {
      expected_version: '2', consent_declaration_id: consent.body.id, paper_consent_verified: true,
    }), immutable);
    assert.deepEqual(await request('GET', `${url}/consent`, admin), consents);
    assert.deepEqual(await request('GET', `${url}/authorizations`, admin), authorizations);
    assert.deepEqual(await request('GET', reportUrl, admin), { status: 200, body: closed.body });
  });

test('S3/S4/S5: instructor verification authorizes exact snapshots, preserves history and never survives edits',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const [admin, teacher, outsider, author] = f.tokens;
    assert.equal((await request('POST', '/oral-surgery-subjects', admin, { subject_id: f.origin.subject })).status, 201);
    const create = content => request('POST', '/oral-surgery-drafts', author, {
      patient_id: f.patient, subject_id: f.origin.subject, academic_group_id: f.origin.group, content,
    });
    const content = { treatment_plan: { procedure: 'Plan A' } };
    const first = await create(content); assert.equal(first.status, 201);
    const draft = '/oral-surgery-drafts/' + first.body.id;
    const url = draft + '/authorizations';
    const history = () => request('GET', url, admin);
    const authorize = (version, consent, token = teacher, extra = {}) => request('POST', url, token,
      { expected_version: version, consent_declaration_id: consent, paper_consent_verified: true, ...extra });
    const declare = version => request('POST', draft + '/consent', author, { expected_version: version, paper_signed: true });
    const save = (version, value) => request('PATCH', draft, author, { expected_version: version, content: value });
    const empty = { status: 200, body: { draft_version: '1', current_authorization_id: null, authorizations: [] } };
    assert.deepEqual(await history(), empty);
    for (const token of [admin, author]) {
      assert.equal((await authorize('1', '1', token)).status, 403); assert.deepEqual(await history(), empty);
    }
    assert.deepEqual(await request('GET', url, outsider), hidden);
    assert.deepEqual(await authorize('1', '1', outsider), hidden); assert.deepEqual(await history(), empty);
    const missingConsent = { status: 409, body: { error: { code: 'CONFLICT', message: 'current signed paper consent declaration is required' } } };
    assert.deepEqual(await authorize('1', '9223372036854775807'), missingConsent);
    assert.deepEqual(await history(), empty);
    const consent = await declare('1'); assert.equal(consent.status, 201);
    const otherDraft = await create(content); assert.equal(otherDraft.status, 201);
    const otherConsent = await request('POST', '/oral-surgery-drafts/' + otherDraft.body.id + '/consent', author,
      { expected_version: '1', paper_signed: true }); assert.equal(otherConsent.status, 201);
    assert.deepEqual(await authorize('1', otherConsent.body.id), missingConsent);
    assert.deepEqual(await history(), empty);
    assert.equal((await authorize('1', consent.body.id, teacher, { paper_consent_verified: false })).status, 400);
    assert.deepEqual(await history(), empty);
    const approved = await authorize('1', consent.body.id); assert.equal(approved.status, 201, JSON.stringify(approved));
    assert.equal(approved.body.authorized_by, f.teacher.id);
    assert.equal(approved.body.teacher_habilitation_id, f.teacherPeriods[0].id);
    assert.equal(approved.body.draft_version, '1'); assert.equal(approved.body.consent_declaration_id, consent.body.id);
    assert.deepEqual(approved.body.reviewed_content, content); assert.ok(Number.isFinite(Date.parse(approved.body.authorized_at)));
    const active = await history();
    assert.deepEqual(active, { status: 200, body: { draft_version: '1', current_authorization_id: approved.body.id, authorizations: [approved.body] } });
    for (const token of [author, teacher]) assert.deepEqual(await request('GET', url, token), active);
    assert.deepEqual(await request('GET', draft, author), { status: 200, body: first.body });
    // Even a no-op save advances the clinical version and requires fresh authorization.
    assert.equal((await save('1', content)).status, 200);
    let state = await history();
    assert.deepEqual(state.body, { draft_version: '2', current_authorization_id: null, authorizations: [approved.body] });
    const snapshot = state;
    assert.deepEqual(await authorize('1', consent.body.id), {
      status: 409, body: { error: { code: 'CONFLICT', message: 'draft version changed; reload before saving' } },
    });
    assert.deepEqual(await history(), snapshot);
    const renewed = await authorize('2', consent.body.id); assert.equal(renewed.status, 201);
    assert.equal((await history()).body.current_authorization_id, renewed.body.id);
    assert.equal((await save('2', { treatment_plan: { procedure: 'Plan B' } })).status, 200);
    state = await history();
    assert.equal(state.body.current_authorization_id, null);
    assert.deepEqual(state.body.authorizations, [approved.body, renewed.body]);
    assert.deepEqual(await authorize('3', consent.body.id), missingConsent);
    assert.deepEqual(await history(), state);
    const freshConsent = await declare('3'); assert.equal(freshConsent.status, 201);
    const fresh = await authorize('3', freshConsent.body.id); assert.equal(fresh.status, 201);
    assert.equal((await history()).body.current_authorization_id, fresh.body.id);

    // Race the independent statement against a clinical edit on another encounter.
    const raceDraft = await create(content); assert.equal(raceDraft.status, 201);
    const raceUrl = '/oral-surgery-drafts/' + raceDraft.body.id;
    const changed = { treatment_plan: { procedure: 'Changed' } };
    const declarationRace = await Promise.all([
      request('POST', raceUrl + '/consent', author, { expected_version: '1', paper_signed: true }),
      request('PATCH', raceUrl, author, { expected_version: '1', content: changed }),
    ]);
    assert.ok([201, 409].includes(declarationRace[0].status)); assert.equal(declarationRace[1].status, 200);
    const raceConsent = await request('GET', raceUrl + '/consent', author);
    assert.equal(raceConsent.body.current_declaration_id, null);
    assert.equal(raceConsent.body.declarations.length, declarationRace[0].status === 201 ? 1 : 0);
    const validConsent = await request('POST', raceUrl + '/consent', author, { expected_version: '2', paper_signed: true });
    assert.equal(validConsent.status, 201);
    const authorizationRace = await Promise.all([
      request('POST', raceUrl + '/authorizations', teacher, {
        expected_version: '2', consent_declaration_id: validConsent.body.id, paper_consent_verified: true,
      }),
      request('PATCH', raceUrl, author, { expected_version: '2', content: changed }),
    ]);
    assert.ok([201, 409].includes(authorizationRace[0].status)); assert.equal(authorizationRace[1].status, 200);
    const raceState = await request('GET', raceUrl + '/authorizations', admin);
    assert.equal(raceState.body.current_authorization_id, null);
    assert.equal(raceState.body.authorizations.length, authorizationRace[0].status === 201 ? 1 : 0);
    for (const item of raceState.body.authorizations) {
      assert.equal(item.draft_version, '2'); assert.deepEqual(item.reviewed_content, changed);
    }
    const revoke = await request('POST', '/teacher-habilitations/' + f.teacherPeriods[0].id + '/revoke', admin, {});
    assert.equal(revoke.status, 200, JSON.stringify(revoke));
    const beforeDenied = await history();
    assert.deepEqual(await request('GET', url, teacher), hidden);
    assert.deepEqual(await authorize('3', freshConsent.body.id), hidden);
    assert.deepEqual(await history(), beforeDenied);
  });

test('S1-S6: practical evaluation is graded only after closure, corrected with history and shown by role',
  { skip: !selected, timeout: 120000 }, async () => {
    const f = await fixture();
    const [admin, teacher, otherTeacher, author, otherStudent] = f.tokens;
    const perfect = { hand_washing: 1, barrier_elements: 1, waste_disposal: 1, clinical_table_setup: 2, asepsis: 1,
      anamnesis_questionnaire: 3, anesthetic_technique: 2, sindesmotomy_elevators: 2, surgical_procedure: 3,
      curettage_suture: 2, record_and_equipment: 1, relationship: 1 };
    const failing = { ...perfect, surgical_procedure: 0, anamnesis_questionnaire: 0 };
    const passing = { ...perfect, surgical_procedure: 0, anamnesis_questionnaire: 2, relationship: 0 };
    const notGraded = { status: 404, body: { error: { code: 'NOT_FOUND', message: 'oral surgery practical evaluation was not found' } } };
    const notClosed = { status: 409, body: { error: { code: 'CONFLICT', message: 'operative report must be closed before practical evaluation' } } };
    const gradePermission = { status: 403, body: { error: { code: 'FORBIDDEN', message: "Permission 'oral-surgery-drafts:grade' required" } } };
    await request('POST', '/oral-surgery-subjects', admin, { subject_id: f.origin.subject });
    const encounter = await request('POST', '/oral-surgery-drafts', author, {
      patient_id: f.patient, subject_id: f.origin.subject, academic_group_id: f.origin.group,
      content: { treatment_plan: { procedure: 'Practical plan' } },
    });
    assert.equal(encounter.status, 201);
    const url = `/oral-surgery-drafts/${encounter.body.id}`;
    const gradeUrl = `${url}/practical-evaluation`;
    const correctionUrl = `${gradeUrl}/corrections`;

    // Grading waits for a closed operative report, with or without a report on file (S1).
    assert.deepEqual(await request('POST', gradeUrl, teacher, { items: failing }), notClosed);
    assert.deepEqual(await request('GET', gradeUrl, author), notGraded);
    const consent = await request('POST', `${url}/consent`, author, { expected_version: '1', paper_signed: true });
    assert.equal(consent.status, 201);
    const authorization = await request('POST', `${url}/authorizations`, teacher, {
      expected_version: '1', consent_declaration_id: consent.body.id, paper_consent_verified: true,
    });
    assert.equal(authorization.status, 201);
    assert.equal((await request('POST', `${url}/operative-report`, author, { expected_draft_version: '1', content: {} })).status, 201);
    assert.deepEqual(await request('POST', gradeUrl, teacher, { items: failing }), notClosed);
    const closed = await request('POST', `${url}/operative-report/close`, teacher, { expected_version: '1', expected_draft_version: '1' });
    assert.equal(closed.status, 200, JSON.stringify(closed.body));

    // Only the origin teacher holding the grade permission grades; everyone else is refused before any write (S4).
    assert.deepEqual(await request('POST', gradeUrl, admin, { items: passing }), gradePermission);
    assert.deepEqual(await request('POST', gradeUrl, author, { items: passing }), gradePermission);
    assert.deepEqual(await request('POST', gradeUrl, otherTeacher, { items: passing }),
      { status: 404, body: { error: { code: 'NOT_FOUND', message: 'oral surgery draft was not found' } } });
    const incomplete = { ...failing };
    delete incomplete.relationship;
    assert.deepEqual(await request('POST', gradeUrl, teacher, { items: incomplete }),
      { status: 400, body: { error: { code: 'BAD_REQUEST', message: 'missing practical item: relationship' } } });
    assert.deepEqual(await request('GET', gradeUrl, author), notGraded);

    const graded = await request('POST', gradeUrl, teacher, { items: failing });
    assert.equal(graded.status, 201, JSON.stringify(graded.body));
    const { graded_at: gradedAt, ...gradedRow } = graded.body;
    assert.ok(Number.isFinite(Date.parse(gradedAt)));
    assert.deepEqual(gradedRow, {
      revision: '1', items: failing, total: 14, outcome: 'annulled', reason: null,
      graded_by: f.teacher.id, teacher_habilitation_id: f.teacherPeriods[0].id,
    });
    assert.deepEqual(await request('POST', gradeUrl, teacher, { items: passing }),
      { status: 409, body: { error: { code: 'CONFLICT', message: 'practical evaluation already exists; reload before grading' } } });

    // Students see only the current grade; other students stay hidden (S6).
    assert.deepEqual(await request('GET', gradeUrl, author),
      { status: 200, body: { current: { items: failing, total: 14, outcome: 'annulled', graded_at: gradedAt } } });
    assert.deepEqual(await request('GET', gradeUrl, otherStudent),
      { status: 404, body: { error: { code: 'NOT_FOUND', message: 'oral surgery draft was not found' } } });

    // Stale revisions, blank reasons and nonteacher corrections change nothing (S3).
    const beforeRejected = await request('GET', gradeUrl, teacher);
    assert.deepEqual(await request('POST', correctionUrl, teacher, { expected_revision: '2', reason: 'Loaded wrong item', items: passing }),
      { status: 409, body: { error: { code: 'CONFLICT', message: 'practical evaluation changed; reload before correcting' } } });
    assert.equal((await request('POST', correctionUrl, teacher, { expected_revision: '1', reason: '   ', items: passing })).status, 400);
    assert.equal((await request('POST', correctionUrl, admin, { expected_revision: '1', reason: 'Loaded wrong item', items: passing })).status, 403);
    assert.deepEqual(await request('GET', gradeUrl, teacher), beforeRejected);

    const corrected = await request('POST', correctionUrl, teacher, { expected_revision: '1', reason: 'Loaded wrong item', items: passing });
    assert.equal(corrected.status, 201, JSON.stringify(corrected.body));
    assert.equal(corrected.body.revision, '2'); assert.equal(corrected.body.total, 15);
    assert.equal(corrected.body.outcome, 'approved'); assert.equal(corrected.body.reason, 'Loaded wrong item');
    assert.equal(corrected.body.graded_by, f.teacher.id);

    // Teachers and admins read the full history with reasons and actors; students keep the current grade only.
    const instructor = await request('GET', gradeUrl, teacher);
    assert.equal(instructor.status, 200);
    assert.equal(instructor.body.current.revision, '2');
    assert.deepEqual(instructor.body.history.map(row => [row.revision, row.total, row.outcome, row.reason, row.graded_by]),
      [['1', 14, 'annulled', null, f.teacher.id], ['2', 15, 'approved', 'Loaded wrong item', f.teacher.id]]);
    assert.equal(instructor.body.history[1].teacher_habilitation_id, f.teacherPeriods[0].id);
    assert.deepEqual(await request('GET', gradeUrl, admin), instructor);
    assert.deepEqual(await request('GET', gradeUrl, author),
      { status: 200, body: { current: { items: passing, total: 15, outcome: 'approved', graded_at: corrected.body.graded_at } } });

    // Grading never touches the clinical draft or the closed operative report.
    const draft = await request('GET', url, author);
    assert.equal(draft.body.version, '1');
    assert.deepEqual(draft.body.content, encounter.body.content);
    assert.equal((await request('GET', `${url}/operative-report`, author)).body.status, 'closed');

    // Migration 053: a direct DELETE on the graded history is rejected and every revision stays readable.
    await assert.rejects(pool.query('DELETE FROM oral_surgery_practical_evaluations WHERE draft_id = $1', [encounter.body.id]),
      error => error.code === '23514' && error.message === 'clinical history rows cannot be deleted from oral_surgery_practical_evaluations');
    assert.deepEqual(await request('GET', gradeUrl, teacher), instructor);
  });
