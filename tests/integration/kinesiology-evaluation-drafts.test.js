import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import dns from 'node:dns/promises';
import net from 'node:net';
import pg from 'pg';
import { verifyDisposableIntegrationTarget } from '../helpers/disposable-integration-target.js';

const APP_NAME = 'kinesiology-evaluation-drafts-integration';
const TIMEOUT = 5000;
const MIGRATIONS = [
  '001_create_users.sql','002_create_patients.sql','003_add_email_and_reset_tokens.sql','004_multi_role_and_audit.sql',
  '005_user_id_unique_profiles.sql','006_create_permission_matrix.sql','007_seed_permission_matrix.sql','008_create_clinical_records.sql',
  '009_create_academic_contexts.sql','010_create_academic_habilitations.sql','011_seed_subject_permissions.sql','012_seed_group_permissions.sql',
  '013_seed_subject_group_permissions.sql','014_seed_teacher_habilitation_permissions.sql','015_seed_teacher_habilitation_revocation_permission.sql',
  '016_seed_student_habilitation_permissions.sql','017_create_patient_assignments.sql','018_seed_patient_assignment_permissions.sql',
  '019_seed_student_habilitation_revocation_permission.sql','020_create_kinesiology_evaluations.sql','021_seed_kinesiology_evaluation_permissions.sql',
  '022_create_kinesiology_consent_attestations.sql','023_create_kinesiology_submissions.sql','024_create_kinesiology_correction_requests.sql','025_create_kinesiology_validation_reviews.sql','026_create_kinesiology_amendment_links.sql',
  '027_seed_profile_read_permissions.sql', '028_seed_habilitation_read_permissions.sql', '029_create_patient_context_availabilities.sql', '030_seed_patient_availability_permissions.sql','031_create_kinesiology_evolutions.sql','032_seed_kinesiology_evolution_permissions.sql',
   '033_create_kinesiology_evolution_reviews.sql','034_seed_kinesiology_evolution_review_permissions.sql','035_create_kinesiology_evolution_amendment_links.sql', '036_create_careers.sql', '037_seed_career_permissions.sql', '038_create_oral_surgery_subjects.sql', '039_seed_oral_surgery_subject_permissions.sql', '040_create_oral_surgery_drafts.sql', '041_seed_oral_surgery_draft_permissions.sql', '042_create_oral_surgery_consent_declarations.sql', '043_create_oral_surgery_authorizations.sql', '044_seed_oral_surgery_authorization_permission.sql','045_create_reception_access.sql','046_create_reception_patient_enrollments.sql','047_seed_reception_availability_permissions.sql','048_create_user_role_grants.sql','049_create_oral_surgery_operative_reports.sql','050_seed_oral_surgery_operative_report_permissions.sql','051_create_oral_surgery_practical_evaluations.sql','052_seed_oral_surgery_grade_permission.sql', '053_guard_clinical_history_deletes.sql', '054_create_hygiene_preventive_subjects.sql', '055_seed_hygiene_preventive_subject_permissions.sql', '056_create_hygiene_preventive_drafts.sql', '057_seed_hygiene_preventive_draft_permissions.sql', '058_create_hygiene_preventive_procedures.sql', '059_seed_hygiene_preventive_procedure_approval_permission.sql', '060_create_hygiene_preventive_consent_declarations.sql', '061_add_patient_personal_data.sql', '062_seed_patient_personal_data_permissions.sql', '063_seed_assignment_report_permission.sql', '064_seed_reception_availability_read_permission.sql', '065_create_endodontics_subjects.sql', '066_seed_endodontics_subject_permissions.sql', '067_create_endodontics_drafts.sql', '068_seed_endodontics_draft_permissions.sql', '069_create_endodontics_treatment_reports.sql', '070_seed_endodontics_treatment_report_permissions.sql', '071_create_endodontics_draft_create_keys.sql', '072_create_endodontics_attendance.sql', '073_create_endodontics_discharges.sql', '074_create_endodontics_attendance_approvals.sql', '075_create_oral_surgery_consent_attachments.sql',
];
const EXPECTED_PERMISSIONS = [
  'oral-surgery-drafts:authorize', 'oral-surgery-drafts:read', 'oral-surgery-drafts:write', 'oral-surgery-drafts:close', 'oral-surgery-drafts:grade',
  'oral-surgery-subjects:read', 'oral-surgery-subjects:write', 'hygiene-preventive-subjects:read', 'hygiene-preventive-subjects:write', 'endodontics-subjects:read', 'endodontics-subjects:write', 'hygiene-preventive-drafts:approve', 'hygiene-preventive-drafts:read', 'hygiene-preventive-drafts:write', 'endodontics-drafts:read', 'endodontics-drafts:write',
  'users:write','students:write','teachers:write','patients:write','profile:read','materias:read','turnos:read',
  'subjects:write','subjects:read','careers:read','groups:write','groups:read','subject-groups:write','subject-groups:read',
  'teacher-habilitations:write','teacher-habilitations:revoke','student-habilitations:write','student-habilitations:revoke',
  'patient-assignments:write','patient-assignments:read','patient-assignments:read-own',
  'kinesiology-evaluations:read','kinesiology-evaluations:write','kinesiology-evaluations:submit',
  'kinesiology-evaluations:verify-consent','kinesiology-evaluations:review',
  'teachers:read', 'students:read', 'teacher-habilitations:read', 'student-habilitations:read', 'patient-availabilities:manage', 'patient-availabilities:read', 'kinesiology-evolutions:write', 'kinesiology-evolutions:read', 'kinesiology-evolutions:submit', 'kinesiology-evolutions:review',
  'reception:accounts:write', 'reception:careers:write', 'reception:careers:read', 'reception:patients:manage', 'reception:availability:manage', 'reception:availability:read',
  'patient-personal-data:read', 'patient-personal-data:write',
  'assignment-reports:read',
  'endodontics-treatment-reports:close',
];
const EXPECTED_GRANTS = [
  'admin:oral-surgery-drafts:read', 'teacher:oral-surgery-drafts:authorize', 'teacher:oral-surgery-drafts:read', 'teacher:oral-surgery-drafts:close', 'teacher:oral-surgery-drafts:grade',
  'estudiante:oral-surgery-drafts:read', 'estudiante:oral-surgery-drafts:write',
  'admin:oral-surgery-subjects:read', 'admin:oral-surgery-subjects:write', 'admin:hygiene-preventive-subjects:read', 'admin:hygiene-preventive-subjects:write', 'admin:endodontics-subjects:read', 'admin:endodontics-subjects:write', 'admin:hygiene-preventive-drafts:read', 'admin:endodontics-drafts:read', 'estudiante:endodontics-drafts:read', 'estudiante:endodontics-drafts:write', 'teacher:endodontics-drafts:read', 'teacher:hygiene-preventive-drafts:approve', 'teacher:hygiene-preventive-drafts:read', 'estudiante:hygiene-preventive-drafts:read', 'estudiante:hygiene-preventive-drafts:write',
  'estudiante:profile:read','estudiante:materias:read','estudiante:turnos:read','teacher:profile:read','teacher:materias:read','teacher:turnos:read',
  'admin:users:write','admin:students:write','admin:teachers:write','admin:patients:write','admin:profile:read','admin:materias:read','admin:turnos:read',
  'admin:subjects:write','admin:subjects:read','admin:careers:read','admin:groups:write','admin:groups:read','admin:subject-groups:write','admin:subject-groups:read',
  'admin:teacher-habilitations:write','admin:teacher-habilitations:revoke','teacher:student-habilitations:write','teacher:student-habilitations:revoke',
  'teacher:patient-assignments:write','teacher:patient-assignments:read','estudiante:patient-assignments:read-own',
  'teacher:kinesiology-evaluations:read','estudiante:kinesiology-evaluations:read','estudiante:kinesiology-evaluations:write',
  'estudiante:kinesiology-evaluations:submit','teacher:kinesiology-evaluations:verify-consent','teacher:kinesiology-evaluations:review',
  'admin:teachers:read', 'admin:students:read', 'teacher:students:read', 'admin:teacher-habilitations:read', 'admin:student-habilitations:read', 'teacher:student-habilitations:read', 'admin:patient-availabilities:manage', 'teacher:patient-availabilities:read',
  'estudiante:kinesiology-evolutions:write', 'estudiante:kinesiology-evolutions:read', 'estudiante:kinesiology-evolutions:submit', 'teacher:kinesiology-evolutions:read', 'teacher:kinesiology-evolutions:review',
  'admin:reception:accounts:write', 'admin:reception:careers:write', 'admin:reception:careers:read',
  'reception:profile:read', 'reception:reception:careers:read', 'reception:reception:patients:manage', 'reception:reception:availability:manage', 'reception:reception:availability:read',
  'estudiante:patient-personal-data:read', 'estudiante:patient-personal-data:write', 'teacher:patient-personal-data:read',
  'admin:assignment-reports:read',
  'teacher:endodontics-treatment-reports:close',
];
const CLINICAL_PERMISSIONS = ['kinesiology-evaluations:read','kinesiology-evaluations:write','kinesiology-evaluations:submit','kinesiology-evaluations:verify-consent','kinesiology-evaluations:review'];
const CLINICAL_GRANTS = [
  'estudiante:kinesiology-evaluations:read','estudiante:kinesiology-evaluations:write','estudiante:kinesiology-evaluations:submit',
  'teacher:kinesiology-evaluations:read','teacher:kinesiology-evaluations:verify-consent','teacher:kinesiology-evaluations:review',
];
let pool, server, baseUrl, config, JwtTokenService, cleanDb;
let cleanupAuthorized = false;
let serial = 0;

function safeMessage(error) {
  // Never serialize pg config/error objects: they may contain credentials or a URL.
  return error instanceof Error ? error.message.replace(/postgres(?:ql)?:\/\/[^\s'"),]+/gi, '[database-url]') : 'unknown error';
}
function ip(value) {
  const normalized = value?.replace(/^\[|\]$/g, '').split('/')[0].toLowerCase();
  return normalized?.startsWith('::ffff:') ? normalized.slice(7) : normalized;
}
function loopback(value) {
  const valueIp = ip(value);
  return Boolean(valueIp && (net.isIP(valueIp) === 4 ? valueIp.startsWith('127.') : valueIp === '::1'));
}
function exactTestUrl() {
  const raw = readFileSync('.env.test', 'utf8').match(/^\s*DATABASE_URL\s*=\s*(.*?)\s*$/m)?.[1];
  assert.ok(raw, '.env.test must define DATABASE_URL');
  const value = raw.replace(/^("|')(.*)\1$/, '$2');
  assert.equal(typeof process.env.DATABASE_URL === 'string' && process.env.DATABASE_URL === value, true,
    'effective DATABASE_URL must exactly match parsed .env.test DATABASE_URL');
  const url = new URL(value);
  assert.ok(['postgres:','postgresql:'].includes(url.protocol), 'test target must use PostgreSQL');
  assert.equal(url.hostname.toLowerCase(), 'localhost', 'only localhost is an accepted target host');
  assert.equal(url.port, '5432', 'only port 5432 is accepted');
  assert.equal(decodeURIComponent(url.pathname.slice(1)), 'saludback_test', 'only saludback_test is accepted');
  assert.ok(url.username && url.password && !url.search && !url.hash, 'plain URL with credentials and no options is required');
  assert.doesNotMatch(process.env.NODE_ENV ?? '', /production/i);
  assert.doesNotMatch(process.env.APP_ENV ?? '', /production/i);
  return { value, url };
}
async function readonlyPreflight() {
  if (process.env.DISPOSABLE_INTEGRATION_TARGET === 'true') {
    await verifyDisposableIntegrationTarget();
    return process.env.DATABASE_URL;
  }
  const { value, url } = exactTestUrl();
  const resolved = await dns.lookup('localhost', { all: true });
  assert.ok(resolved.length && resolved.every(row => loopback(row.address)), 'localhost must resolve only to loopback');
  const client = new pg.Client({ connectionString:value, connectionTimeoutMillis:TIMEOUT, statement_timeout:TIMEOUT,
    query_timeout:TIMEOUT + 1000, options:'-c default_transaction_read_only=on -c statement_timeout=5000 -c lock_timeout=5000' });
  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    const { rows } = await client.query(`SELECT current_database() db,current_user usr,inet_server_addr()::text server,
      inet_server_port() port,inet_client_addr()::text peer,current_setting('transaction_read_only') ro`);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].db, 'saludback_test');
    assert.equal(rows[0].usr, decodeURIComponent(url.username));
    assert.equal(Number(rows[0].port), 5432);
    assert.equal(rows[0].ro, 'on');
    assert.ok(resolved.some(row => ip(row.address) === ip(rows[0].server)), 'server address must match localhost resolution');
    for (const peer of [rows[0].server, rows[0].peer, client.connection.stream.remoteAddress, client.connection.stream.localAddress])
      assert.ok(loopback(peer), 'server, client and socket addresses must be loopback');
    assert.equal(ip(client.connection.stream.remoteAddress), ip(rows[0].server));
    await client.query('ROLLBACK');
    const { rows: ledger } = await client.query('SELECT name FROM public.schema_migrations ORDER BY name');
    assert.deepEqual(ledger.map(row => row.name), MIGRATIONS, 'exact migration ledger 001–075 required before cleanup');
    const { rows: permissions } = await client.query('SELECT permission,enforced FROM public.permissions ORDER BY permission');
    assert.equal(permissions.length, 62, 'exact 62-permission canonical baseline required');
    assert.deepEqual(permissions.map(row=>row.permission),[...EXPECTED_PERMISSIONS].sort(),'unknown or missing permissions are unsafe');
    assert.ok(permissions.every(row => row.enforced === true || ['materias:read','turnos:read'].includes(row.permission)));
    assert.deepEqual(permissions.filter(row => CLINICAL_PERMISSIONS.includes(row.permission)), CLINICAL_PERMISSIONS.map(permission => ({ permission, enforced:true })).sort((a,b) => a.permission.localeCompare(b.permission)));
    const { rows: grants } = await client.query('SELECT role,permission FROM public.role_permissions ORDER BY role,permission');
    assert.equal(grants.length, 81, 'exact 81-grant canonical baseline required');
    assert.deepEqual(grants.map(row=>`${row.role}:${row.permission}`),[...EXPECTED_GRANTS].sort(),'unknown or missing grants are unsafe');
    assert.deepEqual(grants.filter(row => row.permission.startsWith('kinesiology-evaluations:')).map(row => `${row.role}:${row.permission}`).sort(), [...CLINICAL_GRANTS].sort());
    assert.deepEqual(grants.filter(row => row.permission.startsWith('patient-assignments:')).map(row => `${row.role}:${row.permission}`).sort(), [
      'estudiante:patient-assignments:read-own','teacher:patient-assignments:read','teacher:patient-assignments:write',
    ]);
    assert.deepEqual(grants.filter(row => row.role === 'admin' && ['teacher-habilitations:write','teacher-habilitations:revoke'].includes(row.permission)).map(row => `${row.role}:${row.permission}`).sort(),
      ['admin:teacher-habilitations:revoke','admin:teacher-habilitations:write']);
    const { rows: baseline } = await client.query(`SELECT (SELECT count(*)::int FROM public.permissions) permissions,
      (SELECT count(*)::int FROM public.role_permissions) grants`);
    assert.deepEqual(baseline[0], { permissions: 62, grants: 81 });
  } finally { await client.end(); }
  return value;
}
function name(prefix) { serial++; return `${prefix}${process.pid}${serial}${randomUUID().replaceAll('-','').slice(0,8)}`; }
async function fixture() {
  const { rows: users } = await pool.query(`INSERT INTO users(username,password_hash,role) VALUES
    ($1,'unused','admin'),($2,'unused','teacher'),($3,'unused','teacher'),($4,'unused','estudiante'),($5,'unused','estudiante') RETURNING id,username,role`,
  [name('admin'),name('teacher'),name('otherteacher'),name('student'),name('otherstudent')]);
  const [admin, teacher, otherTeacher, student, otherStudent] = users;
  const { rows: teacherProfiles } = await pool.query('INSERT INTO teachers(user_id,nombres,apellidos) VALUES ($1,$2,$3),($4,$5,$6) RETURNING id,user_id',
    [teacher.id,'Teacher','Origin',otherTeacher.id,'Teacher','Other']);
  const { rows: studentProfiles } = await pool.query('INSERT INTO students(user_id,nombres,apellidos,codalumno) VALUES ($1,$2,$3,$4),($5,$6,$7,$8) RETURNING id,user_id',
    [student.id,'Student','Origin',name('STU'),otherStudent.id,'Student','Other',name('STU')]);
  const { rows: subjects } = await pool.query("INSERT INTO subjects(name,career_id) VALUES ($1,(SELECT id FROM careers WHERE code='kinesiology')),($2,(SELECT id FROM careers WHERE code='kinesiology')) RETURNING id", [name('subject'),name('subject')]);
  const { rows: groups } = await pool.query("INSERT INTO academic_groups(academic_year,curriculum_semester,name,career_id) VALUES (2098,1,$1,(SELECT id FROM careers WHERE code='kinesiology')), (2098,1,$2,(SELECT id FROM careers WHERE code='kinesiology')) RETURNING id", [name('group'),name('group')]);
  const origin = { subject:subjects[0].id, group:groups[0].id }, other = { subject:subjects[1].id, group:groups[1].id };
  for (const ctx of [origin,other]) await pool.query("INSERT INTO subject_academic_groups(subject_id,academic_group_id,career_id) VALUES ($1,$2,(SELECT id FROM careers WHERE code='kinesiology'))", [ctx.subject,ctx.group]);
  await pool.query(`INSERT INTO teacher_academic_habilitations(teacher_id,subject_id,academic_group_id,activated_by,activated_at)
    VALUES ($1,$2,$3,$4,clock_timestamp()),($5,$6,$7,$4,clock_timestamp())`, [teacherProfiles[0].id,origin.subject,origin.group,admin.id,teacherProfiles[1].id,other.subject,other.group]);
  const { rows: periods } = await pool.query(`INSERT INTO student_academic_habilitations(student_id,subject_id,academic_group_id,activated_by,activated_at)
    VALUES ($1,$2,$3,$4,clock_timestamp()),($5,$6,$7,$4,clock_timestamp()) RETURNING id,student_id`,
  [studentProfiles[0].id,origin.subject,origin.group,admin.id,studentProfiles[1].id,other.subject,other.group]);
  const { rows: patients } = await pool.query(`INSERT INTO patients(documento,nombres,apellidos,fecha_nacimiento,email,celular,sexo,direccion)
    VALUES ($1,'Current','Patient','2000-02-29',$2,'00000000','F','Current address') RETURNING id`,
  [String(10000000 + serial),`${name('patient')}@example.test`]);
  const { rows: assignments } = await pool.query(`INSERT INTO patient_assignments(patient_id,student_habilitation_id,subject_id,assigned_by)
    VALUES ($1,$2,$3,$4),($1,$5,$6,$7) RETURNING id,student_habilitation_id`,
  [patients[0].id,periods[0].id,origin.subject,teacher.id,periods[1].id,other.subject,otherTeacher.id]);
  return { admin,teacher,otherTeacher,student,otherStudent,patient:patients[0].id,origin,other,period:periods[0].id,otherPeriod:periods[1].id,assignments };
}
async function token(actor) {
  return new JwtTokenService({secret:config.jwtSecret,secretKid:config.jwtSecretKid,previousSecrets:config.jwtPreviousSecrets,expiresIn:config.jwtExpiresIn})
    .sign({role:actor.role,sub:actor.id,username:actor.username});
}
async function request(method,path,jwt,body) {
  const response = await fetch(`${baseUrl}${path}`, {method,headers:{...(jwt?{authorization:`Bearer ${jwt}`} : {}),...(body===undefined?{}:{'content-type':'application/json'})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(9000)});
  const text=await response.text(); return {status:response.status,body:text?JSON.parse(text):undefined};
}
const createBody = f => ({patient_id:f.patient,subject_id:f.origin.subject,academic_group_id:f.origin.group,content:{}});
const completeContent = (overrides = {}) => ({ admission_date:'2026-01-15', admission_status:'Stable', illness_history:'Pain began four weeks ago',
  objectives:'Restore mobility', proposed_treatment:'Therapeutic exercise', medical_diagnosis:null, kinesiology_diagnosis:'Pending',
  occupation:'Teacher', referring_physician:null, antecedents:{hta:null,dbt:false,diu:true},
  studies:[{type:'radiograph',description:'No acute findings',date:'2026-01-10'}], ...overrides });
async function countDocuments(patient) {
  const { rows } = await pool.query(`SELECT (SELECT count(*)::int FROM clinical_records WHERE patient_id=$1) histories,
    (SELECT count(*)::int FROM kinesiology_evaluations WHERE patient_id=$1) evaluations`, [patient]);
  return rows[0];
}
async function readyForSubmission(f, content = completeContent()) {
  const studentJwt = await token(f.student), teacherJwt = await token(f.teacher);
  const draft = await request('POST', '/kinesiology-evaluations', studentJwt, { ...createBody(f), content });
  assert.equal(draft.status, 201);
  const consent = await request('POST', `/kinesiology-evaluations/${draft.body.id}/consent`, teacherJwt, { paper_signature_date:'2026-01-12' });
  assert.equal(consent.status, 201);
  return { draft:draft.body, studentJwt, teacherJwt, consent:consent.body.evidence };
}

before(async () => {
  try {
    const databaseUrl = await readonlyPreflight();
    for (const key of Object.keys(process.env)) if (key.toUpperCase().startsWith('PG') || key.toUpperCase()==='NODE_PG_FORCE_NATIVE') delete process.env[key];
    const options='-c search_path=public,pg_temp -c statement_timeout=5000 -c lock_timeout=5000 -c idle_in_transaction_session_timeout=5000';
    process.env.DATABASE_URL=databaseUrl; process.env.PGOPTIONS=options; process.env.JWT_PREVIOUS_SECRETS??='[]'; process.env.PORT='0';
    ({default:config}=await import('../../src/config.ts'));
    ({JwtTokenService}=await import('../../src/modules/auth/infrastructure/services/jwt-token.service.ts'));
    ({cleanDb}=await import('./helpers/clean-db.js'));
    const {createApp}=await import('../../src/app.ts');
    pool=new pg.Pool({connectionString:databaseUrl,application_name:APP_NAME,max:12,connectionTimeoutMillis:TIMEOUT,statement_timeout:TIMEOUT,query_timeout:TIMEOUT+1000,
      lock_timeout:TIMEOUT,idle_in_transaction_session_timeout:TIMEOUT,options});
    const {rows}=await pool.query('SELECT name FROM public.schema_migrations ORDER BY name');
    assert.deepEqual(rows.map(row=>row.name),MIGRATIONS,'migration ledger changed after read-only preflight');
    cleanupAuthorized=true;
    await cleanDb(pool);
    server=createApp(pool).listen(0,'127.0.0.1');
    await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
    baseUrl=`http://127.0.0.1:${server.address().port}`;
  } catch (error) { throw new Error(`integration preflight/setup failed: ${safeMessage(error)}`); }
});
beforeEach(async()=>{if(cleanupAuthorized) await cleanDb(pool);});
after(async()=>{
  const errors=[];
  if(pool&&cleanupAuthorized) try { await cleanDb(pool); } catch(error) { errors.push(new Error(`fixture cleanup failed: ${safeMessage(error)}`)); }
  if(server) try { await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve())); } catch(error) { errors.push(new Error(`HTTP server close failed: ${safeMessage(error)}`)); }
  if(pool) try { await pool.end(); } catch(error) { errors.push(new Error(`pool close failed: ${safeMessage(error)}`)); }
  if(errors.length) throw new AggregateError(errors,'kinesiology integration teardown failed');
});

test('public draft create/edit/detail/list preserve context, audit, current demographics and reuse one longitudinal history',async()=>{
  const f=await fixture(), jwt=await token(f.student);
  assert.deepEqual(await countDocuments(f.patient),{histories:0,evaluations:0},'reads/fixture setup do not create clinical history');
  const initial=await Promise.all([
    request('POST','/kinesiology-evaluations',jwt,createBody(f)),
    request('POST','/kinesiology-evaluations',jwt,createBody(f)),
  ]);
  assert.deepEqual(initial.map(result=>result.status),[201,201]);
  assert.notEqual(initial[0].body.id,initial[1].body.id);
  assert.equal(initial[0].body.clinical_record_id,initial[1].body.clinical_record_id);
  const first=initial[0];
  assert.equal(first.status,201); assert.equal(typeof first.body.id,'string'); assert.match(first.body.id,/^[1-9][0-9]*$/);
  assert.equal(first.body.author_id,f.student.id); assert.equal(first.body.patient_id,f.patient);
  assert.equal(first.body.origin_student_habilitation_id,f.period); assert.equal(first.body.origin_subject_id,f.origin.subject); assert.equal(first.body.origin_group_id,f.origin.group);
  assert.match(first.body.clinical_record_id,/^[1-9][0-9]*$/); assert.equal(first.body.status,'draft'); assert.deepEqual(first.body.content,{});
  assert.deepEqual(first.body.patient,{id:f.patient,documento:first.body.patient.documento,nombres:'Current',apellidos:'Patient',fecha_nacimiento:'2000-02-29',email:first.body.patient.email,celular:'00000000',sexo:'F',direccion:'Current address'});
  const originalAudit=(await pool.query('SELECT id::text id,patient_id,created_by,created_at FROM clinical_records WHERE patient_id=$1',[f.patient])).rows;
  assert.equal(originalAudit.length,1); assert.equal(originalAudit[0].id,first.body.clinical_record_id); assert.equal(originalAudit[0].created_by,f.student.id);
  const patchContent={illness_history:'incomplete draft',antecedents:{hta:null,dbt:false,diu:true},studies:[{type:'image',description:'pending'}]};
  const patched=await request('PATCH',`/kinesiology-evaluations/${first.body.id}`,jwt,{content:patchContent});
  assert.equal(patched.status,200); assert.deepEqual(patched.body.content,patchContent); assert.deepEqual(patched.body.patient,first.body.patient);
  const [detail,list]=await Promise.all([request('GET',`/kinesiology-evaluations/${first.body.id}`,jwt),request('GET',`/kinesiology-evaluations?patient_id=${f.patient}`,jwt)]);
  assert.equal(detail.status,200); assert.deepEqual(detail.body,patched.body);
  assert.deepEqual(list.body.items.map(row=>row.id).sort(),initial.map(result=>result.body.id).sort());
  const second=await request('POST','/kinesiology-evaluations',jwt,createBody(f));
  assert.equal(second.status,201); assert.notEqual(second.body.id,first.body.id); assert.equal(second.body.clinical_record_id,first.body.clinical_record_id);
  const afterAudit=(await pool.query('SELECT id::text id,patient_id,created_by,created_at FROM clinical_records WHERE patient_id=$1',[f.patient])).rows;
  assert.deepEqual(afterAudit,originalAudit,'reused history must retain original creation audit');
  const concurrent=await Promise.all([
    request('POST','/kinesiology-evaluations',jwt,createBody(f)),
    request('POST','/kinesiology-evaluations',jwt,createBody(f)),
  ]);
  assert.deepEqual(concurrent.map(result=>result.status),[201,201]);
  assert.ok(concurrent.every(result=>result.body.clinical_record_id===first.body.clinical_record_id));
  assert.notEqual(concurrent[0].body.id,concurrent[1].body.id);
  assert.deepEqual(await countDocuments(f.patient),{histories:1,evaluations:5});
});

test('actual SQL authorization protects private drafts across students and requires origin teacher context and fresh grants',async()=>{
  const f=await fixture(), studentJwt=await token(f.student), otherJwt=await token(f.otherStudent), teacherJwt=await token(f.teacher), otherTeacherJwt=await token(f.otherTeacher), adminJwt=await token(f.admin);
  const created=await request('POST','/kinesiology-evaluations',studentJwt,createBody(f)); assert.equal(created.status,201);
  const forbiddenRead=await request('GET',`/kinesiology-evaluations/${created.body.id}`,otherJwt);
  assert.equal(forbiddenRead.status,404); assert.deepEqual(forbiddenRead.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
  const forbiddenList=await request('GET',`/kinesiology-evaluations?patient_id=${f.patient}`,otherJwt);
  assert.equal(forbiddenList.status,200); assert.deepEqual(forbiddenList.body,{items:[]});
  const beforeHiddenPatch=(await pool.query('SELECT id::text id,content,updated_at FROM kinesiology_evaluations WHERE id=$1',[created.body.id])).rows;
  const hiddenPatch=await request('PATCH',`/kinesiology-evaluations/${created.body.id}`,otherJwt,{content:{illness_history:'intrusion'}});
  assert.equal(hiddenPatch.status,404); assert.deepEqual(hiddenPatch.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
  const afterHiddenPatch=(await pool.query('SELECT id::text id,content,updated_at FROM kinesiology_evaluations WHERE id=$1',[created.body.id])).rows;
  assert.deepEqual(afterHiddenPatch,beforeHiddenPatch,'hidden foreign PATCH must not change clinical content or timestamps');
  const originRead=await request('GET',`/kinesiology-evaluations/${created.body.id}`,teacherJwt); assert.equal(originRead.status,200);
  assert.deepEqual((await request('GET',`/kinesiology-evaluations?patient_id=${f.patient}`,teacherJwt)).body.items.map(row=>row.id),[created.body.id]);
  assert.equal((await request('GET',`/kinesiology-evaluations/${created.body.id}`,otherTeacherJwt)).status,404);
  assert.equal((await request('PATCH',`/kinesiology-evaluations/${created.body.id}`,teacherJwt,{content:{illness_history:'teacher rewrite'}})).status,403);
  assert.equal((await request('POST','/kinesiology-evaluations',adminJwt,createBody(f))).status,403);
  const before=(await pool.query('SELECT id::text id,content,updated_at FROM kinesiology_evaluations WHERE id=$1',[created.body.id])).rows;
  await pool.query("DELETE FROM role_permissions WHERE role='estudiante' AND permission IN ('kinesiology-evaluations:read','kinesiology-evaluations:write')");
  try {
    assert.equal((await request('GET',`/kinesiology-evaluations/${created.body.id}`,studentJwt)).status,403);
    assert.equal((await request('PATCH',`/kinesiology-evaluations/${created.body.id}`,studentJwt,{content:{illness_history:'blocked'}})).status,403);
    const unchanged=(await pool.query('SELECT id::text id,content,updated_at FROM kinesiology_evaluations WHERE id=$1',[created.body.id])).rows;
    assert.deepEqual(unchanged,before);
  } finally {
    await pool.query("INSERT INTO role_permissions(role,permission) SELECT 'estudiante',permission FROM unnest(ARRAY['kinesiology-evaluations:read','kinesiology-evaluations:write']) permission ON CONFLICT DO NOTHING");
  }
  assert.equal((await request('PATCH',`/kinesiology-evaluations/${created.body.id}`,studentJwt,{content:{illness_history:'restored'}})).status,200);
  const after=(await pool.query('SELECT author_id,content FROM kinesiology_evaluations WHERE id=$1',[created.body.id])).rows[0];
  assert.equal(after.author_id,f.student.id); assert.deepEqual(after.content,{illness_history:'restored'});
  await pool.query('UPDATE patient_assignments SET ended_at=clock_timestamp(),ended_by=$2 WHERE patient_id=$1 AND ended_at IS NULL',[f.patient,f.teacher.id]);
  assert.equal((await request('GET',`/kinesiology-evaluations/${created.body.id}`,studentJwt)).status,404);
  assert.equal((await countDocuments(f.patient)).evaluations,1,'assignment loss removes access but preserves clinical history');
  await pool.query('UPDATE student_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2 WHERE id=$1',[f.period,f.teacher.id]);
  const {rows:replacement}=await pool.query(`INSERT INTO student_academic_habilitations(student_id,subject_id,academic_group_id,activated_by,activated_at)
    SELECT id,$2,$3,$4,clock_timestamp() FROM students WHERE user_id=$1 RETURNING id`,[f.student.id,f.origin.subject,f.origin.group,f.admin.id]);
  await pool.query('INSERT INTO patient_assignments(patient_id,student_habilitation_id,subject_id,assigned_by) VALUES ($1,$2,$3,$4)',[f.patient,replacement[0].id,f.origin.subject,f.teacher.id]);
  assert.equal((await request('GET',`/kinesiology-evaluations/${created.body.id}`,studentJwt)).status,200,'explicit current reassignment restores author read access');
});

test('teacher consent records server-owned attestation and exposes only latest evidence without changing draft prose',async()=>{
  const f=await fixture(), studentJwt=await token(f.student), teacherJwt=await token(f.teacher), otherTeacherJwt=await token(f.otherTeacher);
  const created=await request('POST','/kinesiology-evaluations',studentJwt,{...createBody(f),content:{illness_history:'student-authored clinical prose'}});
  assert.equal(created.status,201);
  const path=`/kinesiology-evaluations/${created.body.id}/consent`;
  const pending=await request('GET',path,studentJwt);
  assert.equal(pending.status,200); assert.deepEqual(pending.body,{evaluation_id:created.body.id,status:'pending',evidence:null});
  assert.deepEqual((await request('GET',path,teacherJwt)).body,{evaluation_id:created.body.id,status:'pending',evidence:null});
  assert.equal((await request('GET',path,otherTeacherJwt)).status,404,'a teacher in another context cannot inspect an unsubmitted draft');
  const before=(await pool.query('SELECT content,updated_at FROM kinesiology_evaluations WHERE id=$1',[created.body.id])).rows[0];
  const first=await request('POST',path,teacherJwt,{paper_signature_date:'2026-03-08'});
  assert.equal(first.status,201); assert.equal(first.body.status,'verified');
  assert.equal(first.body.evidence.paper_signature_date,'2026-03-08');
  assert.equal(first.body.evidence.verified_by,f.teacher.id);
  assert.match(first.body.evidence.id,/^[1-9][0-9]*$/);
  const firstRow=(await pool.query(`SELECT id::text id,evaluation_id::text evaluation_id,paper_signature_date::text paper_signature_date,
    verified_by,teacher_habilitation_id,verified_at FROM kinesiology_consent_attestations WHERE evaluation_id=$1`,[created.body.id])).rows[0];
  assert.deepEqual(first.body.evidence,{id:firstRow.id,paper_signature_date:firstRow.paper_signature_date,verified_by:firstRow.verified_by,verified_at:firstRow.verified_at.toISOString()});
  assert.deepEqual((await pool.query('SELECT content,updated_at FROM kinesiology_evaluations WHERE id=$1',[created.body.id])).rows[0],before);
  const second=await request('POST',path,teacherJwt,{paper_signature_date:'2026-03-09'});
  assert.equal(second.status,201); assert.notEqual(second.body.evidence.id,first.body.evidence.id);
  const rows=(await pool.query(`SELECT id::text id,paper_signature_date::text paper_signature_date,verified_by,verified_at
    FROM kinesiology_consent_attestations WHERE evaluation_id=$1 ORDER BY id`,[created.body.id])).rows;
  assert.equal(rows.length,2); assert.equal(rows[0].paper_signature_date,'2026-03-08'); assert.equal(rows[0].verified_by,f.teacher.id);
  assert.equal(rows[1].paper_signature_date,'2026-03-09');
  assert.deepEqual((await request('GET',path,studentJwt)).body,{evaluation_id:created.body.id,status:'verified',evidence:{id:rows[1].id,paper_signature_date:rows[1].paper_signature_date,verified_by:rows[1].verified_by,verified_at:rows[1].verified_at.toISOString()}});
  const detail=await request('GET',`/kinesiology-evaluations/${created.body.id}`,teacherJwt);
  assert.equal(detail.body.content.illness_history,'student-authored clinical prose');
  assert.deepEqual((await pool.query('SELECT content,updated_at FROM kinesiology_evaluations WHERE id=$1',[created.body.id])).rows[0],before);
  await pool.query('UPDATE patient_assignments SET ended_at=clock_timestamp(),ended_by=$2 WHERE patient_id=$1 AND student_habilitation_id=$3 AND ended_at IS NULL',[f.patient,f.teacher.id,f.period]);
  assert.equal((await request('GET',path,studentJwt)).status,404,'former author loses live access without deleting authorship or evidence');
  assert.equal((await request('GET',path,teacherJwt)).body.evidence.id,rows[1].id);
  assert.deepEqual((await pool.query('SELECT content,updated_at FROM kinesiology_evaluations WHERE id=$1',[created.body.id])).rows[0],before);
});

test('consent verification requires a fresh teacher grant and active origin context',async()=>{
  const f=await fixture(), jwt=await token(f.teacher);
  const created=await request('POST','/kinesiology-evaluations',await token(f.student),createBody(f)); assert.equal(created.status,201);
  const path=`/kinesiology-evaluations/${created.body.id}/consent`;
  await pool.query("DELETE FROM role_permissions WHERE role='teacher' AND permission='kinesiology-evaluations:verify-consent'");
  try {
    assert.equal((await request('POST',path,jwt,{paper_signature_date:'2026-01-01'})).status,403);
    assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_consent_attestations WHERE evaluation_id=$1',[created.body.id])).rows[0].n,0);
  } finally {
    await pool.query("INSERT INTO role_permissions(role,permission) VALUES ('teacher','kinesiology-evaluations:verify-consent') ON CONFLICT DO NOTHING");
  }
  await pool.query('UPDATE teacher_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2 WHERE teacher_id=(SELECT id FROM teachers WHERE user_id=$1) AND subject_id=$3 AND academic_group_id=$4 AND revoked_at IS NULL',[f.teacher.id,f.admin.id,f.origin.subject,f.origin.group]);
  const denied=await request('POST',path,jwt,{paper_signature_date:'2026-01-01'});
  assert.equal(denied.status,404);
  assert.deepEqual(denied.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
  const missing=await request('POST','/kinesiology-evaluations/9223372036854775807/consent',jwt,{paper_signature_date:'2026-01-01'});
  assert.deepEqual(missing,denied,'revoked teacher cannot distinguish a private target from a missing one');
  const foreign=await request('POST',path,await token(f.otherTeacher),{paper_signature_date:'2026-01-01'});
  assert.deepEqual(foreign,denied,'non-origin teacher gets the same private response');
  assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_consent_attestations WHERE evaluation_id=$1',[created.body.id])).rows[0].n,0);
});

async function waitForWaiter(fragment) {
  const deadline=Date.now()+4000;
  while(Date.now()<deadline) {
    const {rows}=await pool.query(`SELECT pid FROM pg_catalog.pg_stat_activity WHERE datname=current_database() AND application_name=$1
      AND state='active' AND wait_event_type='Lock' AND query ILIKE $2 LIMIT 1`,[APP_NAME,`%${fragment}%`]);
    if(rows.length) return;
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  assert.fail(`timed out observing application connection waiting on ${fragment}`);
}
test('teacher consent waits on origin-period lock and rejects after revocation wins',async()=>{
  const f=await fixture(), teacherJwt=await token(f.teacher), studentJwt=await token(f.student), blocker=await pool.connect();
  const created=await request('POST','/kinesiology-evaluations',studentJwt,createBody(f)); assert.equal(created.status,201);
  const path=`/kinesiology-evaluations/${created.body.id}/consent`;
  let transaction=false,pending;
  try {
    await blocker.query('BEGIN'); transaction=true;
    await blocker.query(`UPDATE teacher_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2
      WHERE teacher_id=(SELECT id FROM teachers WHERE user_id=$1) AND subject_id=$3 AND academic_group_id=$4 AND revoked_at IS NULL`,[f.teacher.id,f.admin.id,f.origin.subject,f.origin.group]);
    pending=request('POST',path,teacherJwt,{paper_signature_date:'2026-01-01'});
    await waitForWaiter('teacher_academic_habilitations th ON th.teacher_id = t.id');
    await blocker.query('COMMIT'); transaction=false;
    const rejected=await pending;
    assert.equal(rejected.status,404);
    assert.deepEqual(rejected.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
    assert.deepEqual((await pool.query('SELECT count(*)::int n FROM kinesiology_consent_attestations WHERE evaluation_id=$1',[created.body.id])).rows[0],{n:0});
    assert.deepEqual((await pool.query('SELECT content FROM kinesiology_evaluations WHERE id=$1',[created.body.id])).rows[0].content,{});
  } finally {
    if(transaction) try { await blocker.query('ROLLBACK'); } catch {}
    if(pending) await Promise.race([pending.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,6000))]);
    blocker.release();
  }
});

test('initial submission freezes public snapshot and GET returns it unchanged after demographics and consent change',async()=>{
  const f=await fixture(), {draft,studentJwt,teacherJwt,consent}=await readyForSubmission(f);
  const path=`/kinesiology-evaluations/${draft.id}/submissions`;
  const submitted=await request('POST',path,studentJwt,{});
  assert.equal(submitted.status,201);
  assert.equal(submitted.body.evaluation_id,draft.id);
  assert.match(submitted.body.id,/^[1-9][0-9]*$/); assert.equal(typeof submitted.body.ordinal,'string'); assert.equal(submitted.body.ordinal,'1');
  assert.equal(submitted.body.submitted_by,f.student.id); assert.ok(Number.isFinite(Date.parse(submitted.body.submitted_at)));
  assert.equal(submitted.body.status,'pending_validation');
  assert.deepEqual(submitted.body.clinical_content,completeContent());
  assert.deepEqual(submitted.body.studies,completeContent().studies);
  assert.deepEqual(submitted.body.patient,{id:f.patient,documento:submitted.body.patient.documento,nombres:'Current',apellidos:'Patient',fecha_nacimiento:'2000-02-29',email:submitted.body.patient.email,celular:'00000000',sexo:'F',direccion:'Current address'});
  assert.equal(submitted.body.age_at_admission,25);
  assert.deepEqual(submitted.body.consent,{...consent,verified_at:new Date(consent.verified_at).toISOString()});
  const [row]= (await pool.query(`SELECT id::text id,evaluation_id::text evaluation_id,ordinal::text ordinal,submitted_by,submitted_at,
    clinical_content,patient_snapshot,age_at_admission,verified_consent_snapshot FROM kinesiology_evaluation_submissions WHERE evaluation_id=$1`,[draft.id])).rows;
  assert.equal(row.id,submitted.body.id); assert.equal(row.evaluation_id,draft.id); assert.equal(row.ordinal,'1'); assert.equal(row.submitted_by,f.student.id);
  assert.equal(row.submitted_at.toISOString(),submitted.body.submitted_at); assert.deepEqual(row.clinical_content,completeContent());
  const studies=(await pool.query('SELECT study_type,description,study_date::text study_date FROM kinesiology_evaluation_submission_studies WHERE submission_id=$1',[row.id])).rows;
  assert.deepEqual(studies,[{study_type:'radiograph',description:'No acute findings',study_date:'2026-01-10'}]);
  const detail=await request('GET',`/kinesiology-evaluations/${draft.id}`,studentJwt);
  assert.equal(detail.status,200); assert.equal(detail.body.status,'submitted'); assert.equal(detail.body.validation_status,'pending_validation');
  const edit=await request('PATCH',`/kinesiology-evaluations/${draft.id}`,studentJwt,{content:completeContent({illness_history:'rewritten'})});
  assert.equal(edit.status,409); assert.deepEqual(edit.body,{error:{code:'CONFLICT',message:'evaluation is not an editable draft'}});
  const repeated=await request('POST',path,studentJwt,{});
  assert.equal(repeated.status,409); assert.deepEqual(repeated.body,{error:{code:'CONFLICT',message:'evaluation has already been submitted'}});
  const beforeState=(await pool.query('SELECT content,status,updated_at FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0];
  assert.equal(beforeState.status,'submitted');
  await pool.query("UPDATE patients SET nombres='Changed',direccion='Changed address' WHERE id=$1",[f.patient]);
  const laterConsent=await request('POST',`/kinesiology-evaluations/${draft.id}/consent`,teacherJwt,{paper_signature_date:'2026-01-13'});
  assert.equal(laterConsent.status,201); assert.notEqual(laterConsent.body.evidence.id,consent.id);
  const read=await request('GET',path,studentJwt);
  assert.equal(read.status,200); assert.deepEqual(read.body.items,[submitted.body]);
  const afterState=(await pool.query('SELECT content,status,updated_at FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0];
  assert.deepEqual(afterState,beforeState,'rejected edit/repeat and later snapshot reads leave the submitted document unchanged');
});

test('cross-context readers see only the last submitted snapshot while current patient care access remains active',async()=>{
  const f=await fixture(), {draft,studentJwt,teacherJwt,consent}=await readyForSubmission(f);
  const otherStudentJwt=await token(f.otherStudent), otherTeacherJwt=await token(f.otherTeacher);
  const detailPath=`/kinesiology-evaluations/${draft.id}`;
  const historyPath=`${detailPath}/submissions`;
  assert.equal((await request('GET',detailPath,otherStudentJwt)).status,404,'a current patient assignment does not reveal a never-submitted draft');
  assert.deepEqual((await request('GET',`/kinesiology-evaluations?patient_id=${f.patient}`,otherStudentJwt)).body,{items:[]});
  const submitted=await request('POST',historyPath,studentJwt,{});
  assert.equal(submitted.status,201);
  const snapshot=submitted.body;
  const detail=await request('GET',detailPath,otherStudentJwt);
  assert.equal(detail.status,200); assert.equal(detail.body.status,'submitted');
  assert.equal(detail.body.validation_status,'pending_validation');
  assert.deepEqual(detail.body.content,completeContent());
  assert.deepEqual(detail.body.patient,snapshot.patient); assert.equal(detail.body.age,snapshot.age_at_admission);
  assert.deepEqual(detail.body.consent,snapshot.consent);
  assert.equal(detail.body.submission_id,snapshot.id); assert.equal(detail.body.submitted_by,f.student.id);
  const listing=await request('GET',`/kinesiology-evaluations?patient_id=${f.patient}&subject_id=${f.origin.subject}&academic_group_id=${f.origin.group}`,otherStudentJwt);
  assert.equal(listing.status,200); assert.deepEqual(listing.body.items,[detail.body]);
  assert.deepEqual((await request('GET',historyPath,otherStudentJwt)).body.items,[snapshot]);
  const teacherRead=await request('GET',detailPath,otherTeacherJwt);
  assert.equal(teacherRead.status,200); assert.deepEqual(teacherRead.body,detail.body);
  assert.deepEqual((await request('GET',historyPath,otherTeacherJwt)).body.items,[snapshot]);
  assert.equal((await request('GET',`${detailPath}/consent`,otherTeacherJwt)).status,404,'cross-context access never widens latest-working-consent GET');
  const before=(await pool.query('SELECT content,status,updated_at FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0];
  const deniedEdit=await request('PATCH',detailPath,otherStudentJwt,{content:completeContent({illness_history:'unauthorized'})});
  assert.equal(deniedEdit.status,404); assert.deepEqual((await pool.query('SELECT content,status,updated_at FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0],before);
  await pool.query("UPDATE patients SET nombres='Later name',direccion='Later address' WHERE id=$1",[f.patient]);
  const laterConsent=await request('POST',`${detailPath}/consent`,teacherJwt,{paper_signature_date:'2026-01-13'});
  assert.equal(laterConsent.status,201);
  assert.deepEqual((await request('GET',detailPath,otherStudentJwt)).body,detail.body,'later demographics and consent do not change the cross-context snapshot');
  assert.deepEqual((await request('GET',historyPath,otherTeacherJwt)).body.items,[snapshot]);
  await pool.query('UPDATE patient_assignments SET ended_at=clock_timestamp(),ended_by=$2 WHERE patient_id=$1 AND student_habilitation_id=$3 AND ended_at IS NULL',[f.patient,f.teacher.id,f.otherPeriod]);
  assert.equal((await request('GET',detailPath,otherStudentJwt)).status,404,'revoked student care assignment removes cross-context access');
  assert.equal((await request('GET',detailPath,otherTeacherJwt)).status,404,'an active teacher habilitation without a matching current patient assignment is insufficient');
  const revokedHistory=await request('GET',historyPath,otherStudentJwt);
  assert.equal(revokedHistory.status,404);
  assert.deepEqual(revokedHistory.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
  assert.deepEqual(await request('GET','/kinesiology-evaluations/9223372036854775807/submissions',otherStudentJwt),revokedHistory);
  assert.equal((await request('GET',detailPath,studentJwt)).status,200,'origin author retains current origin access');
  const adminDenied=await request('GET',detailPath,await token(f.admin));
  assert.equal(adminDenied.status,403,'administrator without a fresh read grant is denied before contextual lookup');
  assert.deepEqual(adminDenied.body,{error:{code:'FORBIDDEN',message:"Permission 'kinesiology-evaluations:read' required"}});
  assert.deepEqual(consent,snapshot.consent);
});

test('submission content, consent, fresh grant, and private target denials preserve documents and versions',async()=>{
  const f=await fixture(), studentJwt=await token(f.student), teacherJwt=await token(f.teacher);
  const created=await request('POST','/kinesiology-evaluations',studentJwt,{...createBody(f),content:completeContent()});
  assert.equal(created.status,201);
  const draft=created.body, path=`/kinesiology-evaluations/${draft.id}/submissions`;
  const unchanged=async()=> (await pool.query('SELECT content,status,updated_at FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0];
  let before=await unchanged();
  // Consent history is append-only (migration 053), so missing consent is exercised before it is ever recorded.
  const missingConsent=await request('POST',path,studentJwt,{});
  assert.equal(missingConsent.status,409); assert.deepEqual(missingConsent.body,{error:{code:'CONFLICT',message:'verified paper consent is required before submission'}});
  assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_consent_attestations WHERE evaluation_id=$1',[draft.id])).rows[0].n,0);
  assert.deepEqual(await unchanged(),before);
  assert.equal((await request('POST',`/kinesiology-evaluations/${draft.id}/consent`,teacherJwt,{paper_signature_date:'2026-01-12'})).status,201);
  const incomplete=await request('PATCH',`/kinesiology-evaluations/${draft.id}`,studentJwt,{content:completeContent({illness_history:'   '})});
  assert.equal(incomplete.status,200);
  before=await unchanged();
  const invalid=await request('POST',path,studentJwt,{});
  assert.equal(invalid.status,400); assert.deepEqual(invalid.body,{error:{code:'BAD_REQUEST',message:'illness_history is required for submission'}});
  assert.deepEqual(await unchanged(),before);
  const completed=await request('PATCH',`/kinesiology-evaluations/${draft.id}`,studentJwt,{content:completeContent()});
  assert.equal(completed.status,200);
  before=await unchanged();
  await pool.query("DELETE FROM role_permissions WHERE role='estudiante' AND permission='kinesiology-evaluations:submit'");
  try {
    const staleGrant=await request('POST',path,studentJwt,{});
    assert.equal(staleGrant.status,403); assert.deepEqual(staleGrant.body,{error:{code:'FORBIDDEN',message:"Permission 'kinesiology-evaluations:submit' required"}});
  } finally {
    await pool.query("INSERT INTO role_permissions(role,permission) VALUES ('estudiante','kinesiology-evaluations:submit') ON CONFLICT DO NOTHING");
  }
  const foreignJwt=await token(f.otherStudent);
  const hidden=await request('POST',path,foreignJwt,{}), missing=await request('POST',`/kinesiology-evaluations/9223372036854775807/submissions`,foreignJwt,{});
  assert.deepEqual(hidden,missing); assert.equal(hidden.status,404);
  assert.deepEqual(hidden.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
  assert.deepEqual(await unchanged(),before);
  assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_submissions WHERE evaluation_id=$1',[draft.id])).rows[0].n,0);
});

test('submission requires the author profile, live origin period, and own active assignment',async()=>{
  for(const revoke of ['profile','period','assignment']){
    const f=await fixture(), {draft,studentJwt}=await readyForSubmission(f);
    if(revoke==='profile') await pool.query('UPDATE students SET user_id=$2 WHERE user_id=$1',[f.student.id,f.admin.id]);
    if(revoke==='period') await pool.query('UPDATE student_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2 WHERE id=$1',[f.period,f.teacher.id]);
    if(revoke==='assignment') await pool.query('UPDATE patient_assignments SET ended_at=clock_timestamp(),ended_by=$2 WHERE patient_id=$1 AND student_habilitation_id=$3',[f.patient,f.teacher.id,f.period]);
    const before=(await pool.query('SELECT content,status,updated_at FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0];
    const denied=await request('POST',`/kinesiology-evaluations/${draft.id}/submissions`,studentJwt,{});
    assert.equal(denied.status,404,revoke); assert.deepEqual(denied.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
    assert.deepEqual((await pool.query('SELECT content,status,updated_at FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0],before);
    assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_submissions WHERE evaluation_id=$1',[draft.id])).rows[0].n,0);
  }
});

test('two concurrent initial submissions serialize to one immutable version',async()=>{
  const f=await fixture(), {draft,studentJwt}=await readyForSubmission(f);
  const path=`/kinesiology-evaluations/${draft.id}/submissions`;
  const results=await Promise.all([request('POST',path,studentJwt,{}),request('POST',path,studentJwt,{})]);
  assert.deepEqual(results.map(result=>result.status).sort(),[201,409]);
  assert.deepEqual(results.find(result=>result.status===409).body,{error:{code:'CONFLICT',message:'evaluation has already been submitted'}});
  assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_submissions WHERE evaluation_id=$1',[draft.id])).rows[0].n,1);
  assert.equal((await pool.query('SELECT status FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0].status,'submitted');
});

test('submission and edit race serialize without losing the winning draft content',async()=>{
  const f=await fixture(), initial=completeContent(), {draft,studentJwt}=await readyForSubmission(f,initial);
  const editContent=completeContent({illness_history:'concurrent edit won'});
  const [submitted,edited]=await Promise.all([
    request('POST',`/kinesiology-evaluations/${draft.id}/submissions`,studentJwt,{}),
    request('PATCH',`/kinesiology-evaluations/${draft.id}`,studentJwt,{content:editContent}),
  ]);
  assert.equal(submitted.status,201);
  assert.ok([200,409].includes(edited.status));
  if(edited.status===409) assert.deepEqual(edited.body,{error:{code:'CONFLICT',message:'evaluation is not an editable draft'}});
  if(edited.status===200) assert.deepEqual(submitted.body.clinical_content,editContent);
  else assert.deepEqual(submitted.body.clinical_content,initial);
  const stored=(await pool.query('SELECT content,status FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0];
  assert.equal(stored.status,'submitted'); assert.deepEqual(stored.content,submitted.body.clinical_content);
  assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_submissions WHERE evaluation_id=$1',[draft.id])).rows[0].n,1);
});

test('submission waits on student-period lock and rejects after revocation wins',async()=>{
  const f=await fixture(), {draft,studentJwt}=await readyForSubmission(f), blocker=await pool.connect();
  let transaction=false,pending;
  try{
    await blocker.query('BEGIN'); transaction=true;
    await blocker.query('UPDATE student_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2 WHERE id=$1',[f.period,f.teacher.id]);
    pending=request('POST',`/kinesiology-evaluations/${draft.id}/submissions`,studentJwt,{});
    await waitForWaiter('FROM student_academic_habilitations');
    await blocker.query('COMMIT'); transaction=false;
    const denied=await pending;
    assert.equal(denied.status,404); assert.deepEqual(denied.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
    assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_submissions WHERE evaluation_id=$1',[draft.id])).rows[0].n,0);
    assert.deepEqual((await pool.query('SELECT content,status FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0],{content:completeContent(),status:'draft'});
  }finally{
    if(transaction)try{await blocker.query('ROLLBACK');}catch{}
    if(pending)await Promise.race([pending.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,6000))]);
    blocker.release();
  }
});

test('draft creation waits on student-period lock and revalidates revocation before commit',async()=>{
  const f=await fixture(), jwt=await token(f.student), blocker=await pool.connect();
  let transaction=false, pending;
  try {
    await blocker.query('BEGIN'); transaction=true;
    await blocker.query('UPDATE student_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2 WHERE id=$1',[f.period,f.teacher.id]);
    pending=request('POST','/kinesiology-evaluations',jwt,createBody(f));
    await waitForWaiter('FROM student_academic_habilitations');
    await blocker.query('COMMIT'); transaction=false;
    const rejected=await pending;
    assert.equal(rejected.status,403);
    assert.deepEqual(await countDocuments(f.patient),{histories:0,evaluations:0});
  } finally {
    if(transaction) try { await blocker.query('ROLLBACK'); } catch {}
    if(pending) await Promise.race([pending.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,6000))]);
    blocker.release();
  }
});

test('origin teacher correction request preserves submission and resubmission reuses its snapshot and verified consent',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt,consent}=await readyForSubmission(f);
  const evaluationPath=`/kinesiology-evaluations/${draft.id}`, historyPath=`${evaluationPath}/submissions`;
  const first=await request('POST',historyPath,studentJwt,{}); assert.equal(first.status,201);
  const immutableFirst=first.body;
  const requested=await request('POST',`${evaluationPath}/corrections`,teacherJwt,{submission_id:immutableFirst.id,reason:'  Please clarify the history.  '});
  assert.equal(requested.status,201);
  assert.deepEqual(requested.body,{evaluation_id:draft.id,submission_id:immutableFirst.id,status:'draft',correction_request_id:requested.body.correction_request_id,requested_at:requested.body.requested_at});
  assert.match(requested.body.correction_request_id,/^[1-9][0-9]*$/); assert.ok(Number.isFinite(Date.parse(requested.body.requested_at)));
  const reasons=await request('GET',`${evaluationPath}/corrections`,teacherJwt);
  assert.equal(reasons.status,200); assert.deepEqual(reasons.body,{evaluation_id:draft.id,items:[{submission_id:immutableFirst.id,reason:'Please clarify the history.',reviewed_by:f.teacher.id,requested_at:requested.body.requested_at}]});
  const editContent=completeContent({illness_history:'Clarified after correction',studies:[{type:'ultrasound',description:'Follow-up findings',date:'2026-01-20'}]});
  const edited=await request('PATCH',evaluationPath,studentJwt,{content:editContent}); assert.equal(edited.status,200);
  assert.deepEqual(edited.body.content,editContent);
  const unchangedHistory=await request('GET',historyPath,studentJwt); assert.deepEqual(unchangedHistory.body.items,[immutableFirst]);
  assert.deepEqual(immutableFirst.clinical_content,completeContent()); assert.deepEqual(immutableFirst.studies,completeContent().studies);
  assert.deepEqual(immutableFirst.consent,consent);
  const repeatedRequest=await request('POST',`${evaluationPath}/corrections`,teacherJwt,{submission_id:immutableFirst.id,reason:'Again'});
  assert.equal(repeatedRequest.status,409); assert.deepEqual(repeatedRequest.body,{error:{code:'CONFLICT',message:'evaluation is not awaiting correction'}});
  const resubmitted=await request('POST',historyPath,studentJwt,{}); assert.equal(resubmitted.status,201);
  assert.equal(resubmitted.body.ordinal,'2'); assert.notEqual(resubmitted.body.id,immutableFirst.id);
  assert.equal(resubmitted.body.submitted_by,f.student.id); assert.deepEqual(resubmitted.body.clinical_content,editContent);
  assert.deepEqual(resubmitted.body.studies,editContent.studies); assert.deepEqual(resubmitted.body.consent,consent);
  assert.deepEqual((await request('GET',historyPath,studentJwt)).body.items,[immutableFirst,resubmitted.body]);
  assert.deepEqual((await request('GET',`${evaluationPath}/corrections`,teacherJwt)).body.items,[reasons.body.items[0]]);
});

test('correction requests reject malformed, foreign, stale, ungranted and non-origin targets without changing public state',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt}=await readyForSubmission(f);
  const path=`/kinesiology-evaluations/${draft.id}`, corrections=`${path}/corrections`, history=`${path}/submissions`;
  const first=(await request('POST',history,studentJwt,{})).body;
  const secondDraft=await request('POST','/kinesiology-evaluations',await token(f.student),{...createBody(f),content:completeContent()});
  assert.equal(secondDraft.status,201);
  await request('POST',`/kinesiology-evaluations/${secondDraft.body.id}/consent`,teacherJwt,{paper_signature_date:'2026-01-12'});
  const second=(await request('POST',`/kinesiology-evaluations/${secondDraft.body.id}/submissions`,studentJwt,{})).body;
  const before=async()=>({detail:await request('GET',path,teacherJwt),history:await request('GET',history,teacherJwt),reasons:await request('GET',corrections,teacherJwt)});
  const original=await before();
  for(const [body,message] of [
    [{submission_id:first.id,reason:'   '},'reason must be a non-empty string'],
    [{submission_id:first.id,reason:'valid',reviewed_by:f.teacher.id},'body may contain only submission_id and reason'],
    [{submission_id:first.id,reason:'valid',requested_at:'2020-01-01T00:00:00Z'},'body may contain only submission_id and reason'],
    [{submission_id:'9223372036854775808',reason:'valid'},'submission_id must be a positive BIGINT decimal string'],
  ]){
    const denied=await request('POST',corrections,teacherJwt,body);
    assert.equal(denied.status,400); assert.deepEqual(denied.body,{error:{code:'BAD_REQUEST',message}});
    assert.deepEqual(await before(),original);
  }
  const foreign=await request('POST',corrections,teacherJwt,{submission_id:second.id,reason:'Review'});
  assert.equal(foreign.status,404); assert.deepEqual(foreign.body,{error:{code:'NOT_FOUND',message:'submission was not found'}});
  assert.deepEqual(await before(),original);
  await pool.query("DELETE FROM role_permissions WHERE role='teacher' AND permission='kinesiology-evaluations:review'");
  try{
    const denied=await request('POST',corrections,teacherJwt,{submission_id:first.id,reason:'Review'});
    assert.equal(denied.status,403); assert.deepEqual(denied.body,{error:{code:'FORBIDDEN',message:'Permission \'kinesiology-evaluations:review\' required'}});
  }finally{await pool.query("INSERT INTO role_permissions(role,permission) VALUES ('teacher','kinesiology-evaluations:review') ON CONFLICT DO NOTHING");}
  assert.deepEqual(await before(),original);
  const otherTeacherJwt=await token(f.otherTeacher);
  const nonOrigin=await request('POST',corrections,otherTeacherJwt,{submission_id:first.id,reason:'Review'});
  assert.equal(nonOrigin.status,404); assert.deepEqual(nonOrigin.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
  await pool.query('UPDATE teachers SET user_id=$2 WHERE user_id=$1',[f.teacher.id,f.admin.id]);
  const noProfile=await request('POST',corrections,teacherJwt,{submission_id:first.id,reason:'Review'});
  assert.equal(noProfile.status,404); assert.deepEqual(noProfile.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
  await pool.query('UPDATE teachers SET user_id=$2 WHERE user_id=$1',[f.admin.id,f.teacher.id]);
  await pool.query('UPDATE students SET user_id=$2 WHERE user_id=$1',[f.student.id,f.admin.id]);
  const profileDeniedEdit=await request('PATCH',path,studentJwt,{content:completeContent()});
  assert.deepEqual(profileDeniedEdit,{status:403,body:{error:{code:'FORBIDDEN',message:'an active patient assignment is required'}}});
  const profileDeniedSubmission=await request('POST',history,studentJwt,{});
  assert.deepEqual(profileDeniedSubmission,{status:404,body:{error:{code:'NOT_FOUND',message:'evaluation was not found'}}});
  await pool.query('UPDATE students SET user_id=$2 WHERE user_id=$1',[f.admin.id,f.student.id]);
  assert.deepEqual(await before(),original,'profile-loss denials preserve documents, versions and correction events');
  for(const role of ['estudiante','admin']) await pool.query("INSERT INTO role_permissions(role,permission) VALUES ($1,'kinesiology-evaluations:review') ON CONFLICT DO NOTHING",[role]);
  try{
    for(const jwt of [studentJwt,await token(f.admin)]){
      const roleDenied=await request('POST',corrections,jwt,{submission_id:first.id,reason:'Review'});
      assert.equal(roleDenied.status,404); assert.deepEqual(roleDenied.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
    }
  }finally{await pool.query("DELETE FROM role_permissions WHERE role IN ('estudiante','admin') AND permission='kinesiology-evaluations:review'");}
  assert.deepEqual(await before(),original);
  const requested=await request('POST',corrections,teacherJwt,{submission_id:first.id,reason:'Review'}); assert.equal(requested.status,201);
  const edited=await request('PATCH',path,studentJwt,{content:completeContent({illness_history:'Second version'})}); assert.equal(edited.status,200);
  const resubmitted=await request('POST',history,studentJwt,{}); assert.equal(resubmitted.status,201);
  const beforeStale={detail:await request('GET',path,teacherJwt),history:await request('GET',history,teacherJwt),reasons:await request('GET',corrections,teacherJwt)};
  const stale=await request('POST',corrections,teacherJwt,{submission_id:first.id,reason:'Stale'});
  assert.equal(stale.status,409); assert.deepEqual(stale.body,{error:{code:'CONFLICT',message:'submission is not the latest version'}});
  assert.deepEqual({detail:await request('GET',path,teacherJwt),history:await request('GET',history,teacherJwt),reasons:await request('GET',corrections,teacherJwt)},beforeStale);
});

test('working correction remains origin-only and former authors need explicit current reassignment to edit and resubmit',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt}=await readyForSubmission(f);
  const path=`/kinesiology-evaluations/${draft.id}`,history=`${path}/submissions`,corrections=`${path}/corrections`;
  const first=(await request('POST',history,studentJwt,{})).body;
  await request('POST',corrections,teacherJwt,{submission_id:first.id,reason:'Clarify'});
  const changed=completeContent({illness_history:'Working correction draft'});
  assert.equal((await request('PATCH',path,studentJwt,{content:changed})).status,200);
  const otherStudentJwt=await token(f.otherStudent),otherTeacherJwt=await token(f.otherTeacher);
  const crossDetail=await request('GET',path,otherStudentJwt),crossList=await request('GET',`/kinesiology-evaluations?patient_id=${f.patient}&subject_id=${f.origin.subject}&academic_group_id=${f.origin.group}`,otherStudentJwt),crossHistory=await request('GET',history,otherStudentJwt);
  assert.equal(crossDetail.status,200); assert.deepEqual(crossDetail.body.content,first.clinical_content);
  assert.equal(crossList.status,200); assert.deepEqual(crossList.body.items,[crossDetail.body]);
  assert.deepEqual(crossHistory.body.items,[first]);
  const teacherDetail=await request('GET',path,otherTeacherJwt),teacherList=await request('GET',`/kinesiology-evaluations?patient_id=${f.patient}&subject_id=${f.origin.subject}&academic_group_id=${f.origin.group}`,otherTeacherJwt),teacherHistory=await request('GET',history,otherTeacherJwt);
  assert.deepEqual(teacherDetail.body.content,first.clinical_content); assert.deepEqual(teacherList.body.items,[teacherDetail.body]); assert.deepEqual(teacherHistory.body.items,[first]);
  for(const actor of [otherStudentJwt,otherTeacherJwt]){
    const hidden=await request('GET',corrections,actor); assert.equal(hidden.status,404); assert.deepEqual(hidden.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
  }
  assert.deepEqual((await request('GET',corrections,teacherJwt)).body.items[0].reason,'Clarify');
  await pool.query('UPDATE patient_assignments SET ended_at=clock_timestamp(),ended_by=$2 WHERE patient_id=$1 AND student_habilitation_id=$3 AND ended_at IS NULL',[f.patient,f.teacher.id,f.period]);
  for(const denied of [await request('PATCH',path,studentJwt,{content:changed}),await request('POST',history,studentJwt,{})]){
    assert.equal(denied.status,404); assert.deepEqual(denied.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
  }
  const replacementEdit=await request('PATCH',path,await token(f.otherStudent),{content:changed});
  assert.equal(replacementEdit.status,404); assert.deepEqual(replacementEdit.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
  assert.equal((await request('GET',corrections,teacherJwt)).status,200,'origin teacher retains correction-read access after author assignment loss');
  await pool.query('UPDATE student_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2 WHERE id=$1',[f.period,f.teacher.id]);
  const beforePeriodDenials={detail:await request('GET',path,teacherJwt),history:await request('GET',history,teacherJwt),reasons:await request('GET',corrections,teacherJwt)};
  const periodDeniedEdit=await request('PATCH',path,studentJwt,{content:changed});
  assert.deepEqual(periodDeniedEdit,{status:403,body:{error:{code:'FORBIDDEN',message:'an active patient assignment is required'}}});
  const periodDeniedSubmission=await request('POST',history,studentJwt,{});
  assert.deepEqual(periodDeniedSubmission,{status:404,body:{error:{code:'NOT_FOUND',message:'evaluation was not found'}}});
  assert.deepEqual({detail:await request('GET',path,teacherJwt),history:await request('GET',history,teacherJwt),reasons:await request('GET',corrections,teacherJwt)},beforePeriodDenials);
  const {rows:newPeriod}=await pool.query(`INSERT INTO student_academic_habilitations(student_id,subject_id,academic_group_id,activated_by,activated_at)
    SELECT id,$2,$3,$4,clock_timestamp() FROM students WHERE user_id=$1 RETURNING id`,[f.student.id,f.origin.subject,f.origin.group,f.admin.id]);
  await pool.query('INSERT INTO patient_assignments(patient_id,student_habilitation_id,subject_id,assigned_by) VALUES ($1,$2,$3,$4)',[f.patient,newPeriod[0].id,f.origin.subject,f.teacher.id]);
  const restoredEdit=await request('PATCH',path,studentJwt,{content:changed}); assert.equal(restoredEdit.status,200);
  assert.deepEqual(restoredEdit.body.content,changed);
  const restoredSubmission=await request('POST',history,studentJwt,{}); assert.equal(restoredSubmission.status,201);
  assert.equal(restoredSubmission.body.ordinal,'2');
});

test('competing correction requests observe the PostgreSQL evaluation lock and only one succeeds',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt}=await readyForSubmission(f);
  const first=(await request('POST',`/kinesiology-evaluations/${draft.id}/submissions`,studentJwt,{})).body;
  const path=`/kinesiology-evaluations/${draft.id}/corrections`,blocker=await pool.connect();
  let transaction=false,requests=[];
  try{
    await blocker.query('BEGIN'); transaction=true;
    await blocker.query('SELECT id FROM kinesiology_evaluations WHERE id=$1 FOR UPDATE',[draft.id]);
    requests=[request('POST',path,teacherJwt,{submission_id:first.id,reason:'One'}),request('POST',path,teacherJwt,{submission_id:first.id,reason:'Two'})];
    await waitForWaiter('FROM kinesiology_evaluations e');
    await blocker.query('COMMIT'); transaction=false;
    const results=await Promise.all(requests);
    assert.deepEqual(results.map(result=>result.status).sort(),[201,409]);
    const conflict=results.find(result=>result.status===409);
    assert.deepEqual(conflict.body,{error:{code:'CONFLICT',message:'evaluation is not awaiting correction'}});
    assert.equal((await request('GET',`/kinesiology-evaluations/${draft.id}/corrections`,teacherJwt)).body.items.length,1);
  }finally{
    if(transaction)try{await blocker.query('ROLLBACK');}catch{}
    if(requests.length)await Promise.all(requests.map(p=>Promise.race([p.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,6000))])));
    blocker.release();
  }
});

test('correction request waits for origin-teacher lock and denies after revocation commits',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt}=await readyForSubmission(f);
  const submitted=await request('POST',`/kinesiology-evaluations/${draft.id}/submissions`,studentJwt,{}); assert.equal(submitted.status,201);
  const path=`/kinesiology-evaluations/${draft.id}/corrections`,blocker=await pool.connect();
  let transaction=false,pending;
  try{
    await blocker.query('BEGIN'); transaction=true;
    await blocker.query(`UPDATE teacher_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2
      WHERE teacher_id=(SELECT id FROM teachers WHERE user_id=$1) AND subject_id=$3 AND academic_group_id=$4 AND revoked_at IS NULL`,[f.teacher.id,f.admin.id,f.origin.subject,f.origin.group]);
    pending=request('POST',path,teacherJwt,{submission_id:submitted.body.id,reason:'Revocation race'});
    await waitForWaiter('teacher_academic_habilitations th ON th.teacher_id = t.id');
    await blocker.query('COMMIT'); transaction=false;
    const denied=await pending;
    assert.equal(denied.status,404); assert.deepEqual(denied.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
    assert.deepEqual((await request('GET',`/kinesiology-evaluations/${draft.id}/submissions`,studentJwt)).body.items,[submitted.body]);
    assert.equal((await request('GET',`/kinesiology-evaluations/${draft.id}/corrections`,await token(f.admin))).status,403);
  }finally{
    if(transaction)try{await blocker.query('ROLLBACK');}catch{}
    if(pending)await Promise.race([pending.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,6000))]);
    blocker.release();
  }
});

test('resubmission waits for author-period lock and preserves the correction draft when revocation wins',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt}=await readyForSubmission(f);
  const path=`/kinesiology-evaluations/${draft.id}`,history=`${path}/submissions`;
  const first=await request('POST',history,studentJwt,{}); assert.equal(first.status,201);
  await request('POST',`${path}/corrections`,teacherJwt,{submission_id:first.body.id,reason:'Revocation race'});
  const correctionContent=completeContent({illness_history:'Unsaved after revoked access'});
  assert.equal((await request('PATCH',path,studentJwt,{content:correctionContent})).status,200);
  const blocker=await pool.connect();let transaction=false,pending;
  try{
    await blocker.query('BEGIN');transaction=true;
    await blocker.query('UPDATE student_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2 WHERE id=$1',[f.period,f.teacher.id]);
    pending=request('POST',history,studentJwt,{});
    await waitForWaiter('FROM student_academic_habilitations');
    await blocker.query('COMMIT');transaction=false;
    const denied=await pending;
    assert.equal(denied.status,404);assert.deepEqual(denied.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
    assert.deepEqual((await request('GET',history,teacherJwt)).body.items,[first.body]);
    assert.deepEqual((await request('GET',path,teacherJwt)).body.content,correctionContent);
    assert.equal((await request('GET',`${path}/corrections`,teacherJwt)).body.items.length,1);
  }finally{
    if(transaction)try{await blocker.query('ROLLBACK');}catch{}
    if(pending)await Promise.race([pending.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,6000))]);
    blocker.release();
  }
});

test('validation serializes against a competing correction so only one submitted-version transition wins',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt}=await readyForSubmission(f);
  const submitted=await request('POST',`/kinesiology-evaluations/${draft.id}/submissions`,studentJwt,{}); assert.equal(submitted.status,201);
  const blocker=await pool.connect();let transaction=false,requests=[];
  let validation,correction;
  try{
    await blocker.query('BEGIN');transaction=true;
    await blocker.query('SELECT id FROM kinesiology_evaluations WHERE id=$1 FOR UPDATE',[draft.id]);
    requests=[
      request('POST',`/kinesiology-evaluations/${draft.id}/validations`,teacherJwt,{submission_id:submitted.body.id}),
      request('POST',`/kinesiology-evaluations/${draft.id}/corrections`,teacherJwt,{submission_id:submitted.body.id,reason:'Competing correction'}),
    ];
    await waitForWaiter('FROM kinesiology_evaluations e');
    await blocker.query('COMMIT');transaction=false;
    [validation,correction]=await Promise.all(requests);
  }finally{
    if(transaction)try{await blocker.query('ROLLBACK');}catch{}
    if(requests.length)await Promise.all(requests.map(p=>Promise.race([p.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,6000))])));
    blocker.release();
  }
  assert.deepEqual([validation.status,correction.status].sort(),[201,409]);
  assert.deepEqual((validation.status===409?validation:correction).body,{error:{code:'CONFLICT',message:validation.status===409?'evaluation is not awaiting validation':'evaluation is not awaiting correction'}});
  const row=(await pool.query('SELECT status FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0];
  const reviews=(await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_validation_reviews WHERE evaluation_id=$1',[draft.id])).rows[0].n;
  const corrections=(await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_correction_requests WHERE evaluation_id=$1',[draft.id])).rows[0].n;
  assert.equal(reviews+corrections,1);
  assert.equal(row.status,validation.status===201?'validated':'draft');
});

test('teacher context revocation that holds the origin lock rejects waiting validation without event or status change',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt}=await readyForSubmission(f), blocker=await pool.connect();
  const submitted=await request('POST',`/kinesiology-evaluations/${draft.id}/submissions`,studentJwt,{}); assert.equal(submitted.status,201);
  let transaction=false,pending;
  try{
    await blocker.query('BEGIN');transaction=true;
    await blocker.query(`UPDATE teacher_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2
      WHERE teacher_id=(SELECT id FROM teachers WHERE user_id=$1) AND subject_id=$3 AND academic_group_id=$4 AND revoked_at IS NULL`,
    [f.teacher.id,f.admin.id,f.origin.subject,f.origin.group]);
    pending=request('POST',`/kinesiology-evaluations/${draft.id}/validations`,teacherJwt,{submission_id:submitted.body.id});
    await waitForWaiter('teacher_academic_habilitations th ON th.teacher_id = t.id');
    await blocker.query('COMMIT');transaction=false;
    const denied=await pending;
    assert.equal(denied.status,404);assert.deepEqual(denied.body,{error:{code:'NOT_FOUND',message:'evaluation was not found'}});
    assert.equal((await pool.query('SELECT status FROM kinesiology_evaluations WHERE id=$1',[draft.id])).rows[0].status,'submitted');
    assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_validation_reviews WHERE evaluation_id=$1',[draft.id])).rows[0].n,0);
  }finally{
    if(transaction)try{await blocker.query('ROLLBACK');}catch{}
    if(pending)await Promise.race([pending.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,6000))]);
    blocker.release();
  }
});

test('teacher validation marks only the latest immutable submission for origin and current-care readers',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt}=await readyForSubmission(f,completeContent({kinesiology_diagnosis:null}));
  const base=`/kinesiology-evaluations/${draft.id}`;
  const first=await request('POST',`${base}/submissions`,studentJwt,{}); assert.equal(first.status,201);
  const beforeFirst=(await pool.query('SELECT clinical_content,patient_snapshot,verified_consent_snapshot FROM kinesiology_evaluation_submissions WHERE id=$1',[first.body.id])).rows[0];
  assert.equal((await request('POST',`${base}/corrections`,teacherJwt,{submission_id:first.body.id,reason:'Clarify the reported course'})).status,201);
  const corrected=completeContent({illness_history:'Clarified course',kinesiology_diagnosis:null});
  assert.equal((await request('PATCH',base,studentJwt,{content:corrected})).status,200);
  const latest=await request('POST',`${base}/submissions`,studentJwt,{}); assert.equal(latest.status,201);
  const stale=await request('POST',`${base}/validations`,teacherJwt,{submission_id:first.body.id});
  assert.equal(stale.status,409); assert.deepEqual(stale.body,{error:{code:'CONFLICT',message:'submission is not the latest version'}});
  const validated=await request('POST',`${base}/validations`,teacherJwt,{submission_id:latest.body.id});
  assert.equal(validated.status,201); assert.equal(validated.body.status,'validated');
  assert.equal(validated.body.reviewed_by,f.teacher.id); assert.ok(Number.isFinite(Date.parse(validated.body.reviewed_at)));
  const event=(await pool.query(`SELECT id::text id,evaluation_id::text evaluation_id,submission_id::text submission_id,reviewed_by,teacher_habilitation_id,reviewed_at
    FROM kinesiology_evaluation_validation_reviews WHERE evaluation_id=$1`,[draft.id])).rows[0];
  assert.equal(event.submission_id,latest.body.id); assert.equal(event.reviewed_by,f.teacher.id);
  assert.equal(event.teacher_habilitation_id, (await pool.query(`SELECT id FROM teacher_academic_habilitations WHERE teacher_id=(SELECT id FROM teachers WHERE user_id=$1)
    AND subject_id=$2 AND academic_group_id=$3`,[f.teacher.id,f.origin.subject,f.origin.group])).rows[0].id);
  const afterFirst=(await pool.query('SELECT clinical_content,patient_snapshot,verified_consent_snapshot FROM kinesiology_evaluation_submissions WHERE id=$1',[first.body.id])).rows[0];
  assert.deepEqual(afterFirst,beforeFirst);
  assert.deepEqual((await pool.query('SELECT clinical_content FROM kinesiology_evaluation_submissions WHERE id=$1',[latest.body.id])).rows[0].clinical_content,corrected);
  const originDetail=await request('GET',base,teacherJwt); assert.equal(originDetail.body.validation_status,'validated');
  const originHistory=await request('GET',`${base}/submissions`,teacherJwt); assert.equal(originHistory.body.items.at(-1).status,'validated');
  const crossJwt=await token(f.otherTeacher);
  const crossDetail=await request('GET',base,crossJwt); assert.equal(crossDetail.body.validation_status,'validated');
  assert.equal(crossDetail.body.content.illness_history,'Clarified course');
  const crossHistory=await request('GET',`${base}/submissions`,crossJwt);
  assert.deepEqual(crossHistory.body.items.map(item=>item.id),[latest.body.id]); assert.equal(crossHistory.body.items[0].status,'validated');
  assert.equal(Object.hasOwn(crossHistory.body.items[0],'reason'),false);
  const repeat=await request('POST',`${base}/validations`,teacherJwt,{submission_id:latest.body.id});
  assert.equal(repeat.status,409);
  assert.deepEqual(repeat.body,{error:{code:'CONFLICT',message:'evaluation is not awaiting validation'}});
  assert.equal((await request('PATCH',base,studentJwt,{content:completeContent()})).status,409);
  assert.equal((await request('POST',`${base}/corrections`,teacherJwt,{submission_id:latest.body.id,reason:'after validation'})).status,409);
  const second=await readyForSubmission(f);
  const secondSubmission=await request('POST',`/kinesiology-evaluations/${second.draft.id}/submissions`,second.studentJwt,{});
  assert.equal(secondSubmission.status,201);
  const foreign=await request('POST',`/kinesiology-evaluations/${second.draft.id}/validations`,teacherJwt,{submission_id:latest.body.id});
  assert.equal(foreign.status,404); assert.deepEqual(foreign.body,{error:{code:'NOT_FOUND',message:'submission was not found'}});
  const noGrant=await pool.query("DELETE FROM role_permissions WHERE role='teacher' AND permission='kinesiology-evaluations:review'");
  try {
    const denied=await request('POST',`/kinesiology-evaluations/${second.draft.id}/validations`,second.teacherJwt,{submission_id:secondSubmission.body.id});
    assert.equal(denied.status,403);
  } finally {
    await pool.query("INSERT INTO role_permissions(role,permission) VALUES ('teacher','kinesiology-evaluations:review') ON CONFLICT DO NOTHING");
  }
  assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_validation_reviews WHERE evaluation_id=$1',[second.draft.id])).rows[0].n,0);
  assert.equal((await pool.query('SELECT status FROM kinesiology_evaluations WHERE id=$1',[second.draft.id])).rows[0].status,'submitted');
});

test('a replacement student creates and validates a linked amendment without altering the validated original or re-verifying consent',async()=>{
  const f=await fixture();
  const original=await readyForSubmission(f,completeContent({ illness_history:'validated source history' }));
  const submitted=await request('POST',`/kinesiology-evaluations/${original.draft.id}/submissions`,original.studentJwt,{});
  assert.equal(submitted.status,201);
  const validated=await request('POST',`/kinesiology-evaluations/${original.draft.id}/validations`,original.teacherJwt,{submission_id:submitted.body.id});
  assert.equal(validated.status,201);
  const frozen=(await pool.query(`SELECT id::text id,patient_id,author_id,origin_student_habilitation_id,origin_subject_id,origin_group_id,content,status,updated_at
    FROM kinesiology_evaluations WHERE id=$1`,[original.draft.id])).rows[0];
  const frozenSubmission=(await pool.query(`SELECT id::text id,evaluation_id::text evaluation_id,clinical_content,patient_snapshot,verified_consent_snapshot
    FROM kinesiology_evaluation_submissions WHERE id=$1`,[submitted.body.id])).rows[0];
  const frozenReview=(await pool.query(`SELECT submission_id::text submission_id,reviewed_by,teacher_habilitation_id,reviewed_at
    FROM kinesiology_evaluation_validation_reviews WHERE evaluation_id=$1`,[original.draft.id])).rows[0];

  await pool.query(`UPDATE patient_assignments SET ended_at=clock_timestamp(),ended_by=$3
    WHERE patient_id=$1 AND student_habilitation_id=$2 AND ended_at IS NULL`,[f.patient,f.period,f.teacher.id]);
  const {rows:replacementPeriod}=await pool.query(`INSERT INTO student_academic_habilitations(student_id,subject_id,academic_group_id,activated_by,activated_at)
    VALUES ((SELECT id FROM students WHERE user_id=$1),$2,$3,$4,clock_timestamp()) RETURNING id`,
  [f.otherStudent.id,f.origin.subject,f.origin.group,f.admin.id]);
  await pool.query(`INSERT INTO patient_assignments(patient_id,student_habilitation_id,subject_id,assigned_by)
    VALUES ($1,$2,$3,$4)`,[f.patient,replacementPeriod[0].id,f.origin.subject,f.teacher.id]);
  const replacementJwt=await token(f.otherStudent);
  assert.equal((await request('GET',`/kinesiology-evaluations/${original.draft.id}`,original.studentJwt)).status,404,
    'the original author does not regain access from historical authorship');
  const amendment=await request('POST',`/kinesiology-evaluations/${original.draft.id}/amendments`,replacementJwt,{});
  assert.equal(amendment.status,201,JSON.stringify(amendment.body));
  assert.notEqual(amendment.body.id,original.draft.id);
  assert.equal(amendment.body.author_id,f.otherStudent.id);
  assert.equal(amendment.body.origin_student_habilitation_id,replacementPeriod[0].id);
  assert.equal(amendment.body.amendment_of_evaluation_id,original.draft.id);
  assert.equal(amendment.body.content.illness_history,'validated source history');
  assert.equal((await request('GET',`/kinesiology-evaluations/${amendment.body.id}`,original.studentJwt)).status,404);
  const foreignContext=await request('GET',`/kinesiology-evaluations/${amendment.body.id}`,await token(f.otherTeacher));
  assert.equal(foreignContext.status,404,'a working amendment remains private outside its live origin context');

  const edited=await request('PATCH',`/kinesiology-evaluations/${amendment.body.id}`,replacementJwt,
    {content:completeContent({illness_history:'amended history',studies:[{type:'image',description:'amended study'}]})});
  assert.equal(edited.status,200);
  const amendedSubmission=await request('POST',`/kinesiology-evaluations/${amendment.body.id}/submissions`,replacementJwt,{});
  assert.equal(amendedSubmission.status,201,JSON.stringify(amendedSubmission.body));
  assert.equal(amendedSubmission.body.consent.id,original.consent.id,'verified original evidence is reused without another consent gate');
  assert.equal(amendedSubmission.body.consent.verified_by,f.teacher.id);
  const crossTeacherJwt=await token(f.otherTeacher);
  const correction=await request('POST',`/kinesiology-evaluations/${amendment.body.id}/corrections`,original.teacherJwt,
    {submission_id:amendedSubmission.body.id,reason:'Refine the amendment'});
  assert.equal(correction.status,201);
  const hiddenReason=await request('GET',`/kinesiology-evaluations/${amendment.body.id}/corrections`,crossTeacherJwt);
  assert.equal(hiddenReason.status,404);
  const workingCorrection=await request('PATCH',`/kinesiology-evaluations/${amendment.body.id}`,replacementJwt,
    {content:completeContent({illness_history:'private working correction'})});
  assert.equal(workingCorrection.status,200);
  const crossContext=await request('GET',`/kinesiology-evaluations/${amendment.body.id}`,crossTeacherJwt);
  assert.equal(crossContext.status,200);
  assert.equal(crossContext.body.content.illness_history,'amended history');
  assert.equal(crossContext.body.amendment_of_evaluation_id,original.draft.id);
  assert.equal(crossContext.body.status,'submitted');
  const crossList=await request('GET',`/kinesiology-evaluations?patient_id=${f.patient}&subject_id=${f.origin.subject}&academic_group_id=${f.origin.group}`,crossTeacherJwt);
  assert.equal(crossList.status,200);
  const listedAmendment=crossList.body.items.find(item=>item.id===amendment.body.id);
  assert.equal(listedAmendment.amendment_of_evaluation_id,original.draft.id);
  assert.equal(listedAmendment.content.illness_history,'amended history');
  const history=await request('GET',`/kinesiology-evaluations/${amendment.body.id}/submissions`,crossTeacherJwt);
  assert.equal(history.status,200);
  assert.equal(history.body.amendment_of_evaluation_id,original.draft.id);
  assert.deepEqual(history.body.items.map(item=>item.id),[amendedSubmission.body.id]);
  assert.equal((await request('POST',`/kinesiology-evaluations/${amendment.body.id}/submissions`,replacementJwt,{})).status,201);
  const finalVersion=await request('GET',`/kinesiology-evaluations/${amendment.body.id}/submissions`,replacementJwt);
  assert.equal(finalVersion.body.items[1].clinical_content.illness_history,'private working correction');
  assert.equal(finalVersion.body.items[1].consent.id,original.consent.id);
  const finalReview=await request('POST',`/kinesiology-evaluations/${amendment.body.id}/validations`,original.teacherJwt,
    {submission_id:finalVersion.body.items[1].id});
  assert.equal(finalReview.status,201);
  const reviewed=await request('GET',`/kinesiology-evaluations/${amendment.body.id}/submissions`,replacementJwt);
  assert.equal(reviewed.body.items[1].status,'validated');
  assert.equal(reviewed.body.items[1].evaluation_id,amendment.body.id);

  const actualOriginal=(await pool.query(`SELECT id::text id,patient_id,author_id,origin_student_habilitation_id,origin_subject_id,origin_group_id,content,status,updated_at
    FROM kinesiology_evaluations WHERE id=$1`,[original.draft.id])).rows[0];
  const actualSubmission=(await pool.query(`SELECT id::text id,evaluation_id::text evaluation_id,clinical_content,patient_snapshot,verified_consent_snapshot
    FROM kinesiology_evaluation_submissions WHERE id=$1`,[submitted.body.id])).rows[0];
  const actualReview=(await pool.query(`SELECT submission_id::text submission_id,reviewed_by,teacher_habilitation_id,reviewed_at
    FROM kinesiology_evaluation_validation_reviews WHERE evaluation_id=$1`,[original.draft.id])).rows[0];
  assert.deepEqual(actualOriginal,frozen);
  assert.deepEqual(actualSubmission,frozenSubmission);
  assert.deepEqual(actualReview,frozenReview);
  assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_amendment_links WHERE original_evaluation_id=$1 AND amendment_evaluation_id=$2',[original.draft.id,amendment.body.id])).rows[0].n,1);
  const unlinked=await request('POST','/kinesiology-evaluations',replacementJwt,createBody(f));
  assert.equal(unlinked.status,201);
  const beforeRejectedLink=(await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_amendment_links')).rows[0].n;
  await assert.rejects(pool.query(`INSERT INTO kinesiology_evaluation_amendment_links
    (original_evaluation_id,amendment_evaluation_id,patient_id,origin_subject_id,origin_group_id,created_by)
    VALUES ($1,$2,$3,$4,$5,$6)`,[original.draft.id,unlinked.body.id,f.patient,f.origin.subject,f.other.group,f.otherStudent.id]),
    error=>error.code==='23503'&&['kinesiology_evaluation_amendments_original_fk','kinesiology_evaluation_amendments_child_fk'].includes(error.constraint));
  assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_amendment_links')).rows[0].n,beforeRejectedLink);
});

test('amendment creation waits on the author period and preserves the validated original when revocation wins',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt}=await readyForSubmission(f);
  const path=`/kinesiology-evaluations/${draft.id}`;
  const submitted=await request('POST',`${path}/submissions`,studentJwt,{});assert.equal(submitted.status,201);
  assert.equal((await request('POST',`${path}/validations`,teacherJwt,{submission_id:submitted.body.id})).status,201);
  const before={detail:await request('GET',path,teacherJwt),history:await request('GET',`${path}/submissions`,teacherJwt),list:await request('GET',`/kinesiology-evaluations?patient_id=${f.patient}`,teacherJwt)};
  const blocker=await pool.connect();let transaction=false,pending;
  try{
    await blocker.query('BEGIN');transaction=true;
    await blocker.query('UPDATE student_academic_habilitations SET revoked_at=clock_timestamp(),revoked_by=$2 WHERE id=$1',[f.period,f.teacher.id]);
    pending=request('POST',`${path}/amendments`,studentJwt,{});
    await waitForWaiter('FROM student_academic_habilitations');
    await blocker.query('COMMIT');transaction=false;
    assert.deepEqual(await pending,{status:404,body:{error:{code:'NOT_FOUND',message:'evaluation was not found'}}});
    assert.deepEqual({detail:await request('GET',path,teacherJwt),history:await request('GET',`${path}/submissions`,teacherJwt),list:await request('GET',`/kinesiology-evaluations?patient_id=${f.patient}`,teacherJwt)},before);
  }finally{
    if(transaction)try{await blocker.query('ROLLBACK');}catch{}
    if(pending)await Promise.race([pending.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,6000))]);
    blocker.release();
  }
});

test('cleanDb clears clinical child rows and leaves all twenty-eight fixture tables empty',async()=>{
  const f=await fixture(),{draft,studentJwt,teacherJwt}=await readyForSubmission(f);
  const submitted=await request('POST',`/kinesiology-evaluations/${draft.id}/submissions`,studentJwt,{}); assert.equal(submitted.status,201);
  const correction=await request('POST',`/kinesiology-evaluations/${draft.id}/corrections`,teacherJwt,{submission_id:submitted.body.id,reason:'Cleanup cycle fixture'}); assert.equal(correction.status,201);
  const {rows:link}=await pool.query('SELECT correction_from_submission_id::text id FROM kinesiology_evaluations WHERE id=$1',[draft.id]);
  assert.equal(link[0].id,submitted.body.id,'public correction request established the backlink cleanup must clear');
  const validated=await readyForSubmission(f);
  const validationSubmission=await request('POST',`/kinesiology-evaluations/${validated.draft.id}/submissions`,validated.studentJwt,{}); assert.equal(validationSubmission.status,201);
  assert.equal((await request('POST',`/kinesiology-evaluations/${validated.draft.id}/validations`,validated.teacherJwt,{submission_id:validationSubmission.body.id})).status,201);
  assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_validation_reviews')).rows[0].n,1);
  const amendment=await request('POST',`/kinesiology-evaluations/${validated.draft.id}/amendments`,validated.studentJwt,{});
  assert.equal(amendment.status,201);
  assert.equal((await pool.query('SELECT count(*)::int n FROM kinesiology_evaluation_amendment_links')).rows[0].n,1);
  await cleanDb(pool);
  const {rows:counts}=await pool.query(`SELECT (SELECT count(*)::int FROM users) users,(SELECT count(*)::int FROM patients) patients,
    (SELECT count(*)::int FROM clinical_records) clinical_records,(SELECT count(*)::int FROM kinesiology_evaluations) evaluations,
    (SELECT count(*)::int FROM kinesiology_evolutions) evolutions,
    (SELECT count(*)::int FROM kinesiology_evolution_submissions) evolution_submissions,
    (SELECT count(*)::int FROM kinesiology_evolution_validation_reviews) evolution_validation_reviews,
    (SELECT count(*)::int FROM kinesiology_evolution_correction_requests) evolution_correction_requests,
    (SELECT count(*)::int FROM kinesiology_evolution_amendment_links) evolution_amendment_links,
    (SELECT count(*)::int FROM kinesiology_evaluation_submissions) submissions,(SELECT count(*)::int FROM kinesiology_evaluation_submission_studies) studies,
    (SELECT count(*)::int FROM kinesiology_evaluation_correction_requests) correction_requests,(SELECT count(*)::int FROM kinesiology_evaluation_validation_reviews) validation_reviews,(SELECT count(*)::int FROM kinesiology_evaluation_amendment_links) amendment_links,(SELECT count(*)::int FROM kinesiology_consent_attestations) consents,
    (SELECT count(*)::int FROM patient_assignments) assignments,(SELECT count(*)::int FROM patient_context_availabilities) availabilities,(SELECT count(*)::int FROM student_academic_habilitations) student_periods,
    (SELECT count(*)::int FROM teacher_academic_habilitations) teacher_periods,(SELECT count(*)::int FROM students) students,
    (SELECT count(*)::int FROM teachers) teachers,(SELECT count(*)::int FROM subject_academic_groups) subject_groups,
    (SELECT count(*)::int FROM academic_groups) groups,(SELECT count(*)::int FROM subjects) subjects,
    (SELECT count(*)::int FROM oral_surgery_subjects) oral_surgery_subjects,(SELECT count(*)::int FROM endodontics_subjects) endodontics_subjects,(SELECT count(*)::int FROM endodontics_treatment_reports) endodontics_treatment_reports,(SELECT count(*)::int FROM endodontics_treatment_attendance_approvals) endodontics_treatment_attendance_approvals,(SELECT count(*)::int FROM endodontics_treatment_attendance) endodontics_treatment_attendance,(SELECT count(*)::int FROM endodontics_treatment_discharges) endodontics_treatment_discharges,(SELECT count(*)::int FROM hygiene_preventive_subjects) hygiene_preventive_subjects,(SELECT count(*)::int FROM hygiene_preventive_consent_declarations) hygiene_preventive_consent_declarations,(SELECT count(*)::int FROM hygiene_preventive_procedures) hygiene_preventive_procedures,(SELECT count(*)::int FROM hygiene_preventive_drafts) hygiene_preventive_drafts,(SELECT count(*)::int FROM endodontics_drafts) endodontics_drafts,(SELECT count(*)::int FROM oral_surgery_drafts) oral_surgery_drafts,
    (SELECT count(*)::int FROM oral_surgery_consent_declarations) oral_surgery_consents,(SELECT count(*)::int FROM oral_surgery_authorizations) oral_surgery_authorizations,(SELECT count(*)::int FROM oral_surgery_operative_reports) oral_surgery_operative_reports,(SELECT count(*)::int FROM oral_surgery_practical_evaluations) oral_surgery_practical_evaluations,
    (SELECT count(*)::int FROM reception_career_grants) reception_career_grants,
    (SELECT count(*)::int FROM reception_patient_enrollments) reception_patient_enrollments,
    (SELECT count(*)::int FROM password_reset_tokens) reset_tokens,(SELECT count(*)::int FROM permissions) permissions,(SELECT count(*)::int FROM role_permissions) grants`);
  assert.deepEqual(counts[0],{users:0,patients:0,clinical_records:0,evaluations:0,evolutions:0,evolution_submissions:0,evolution_validation_reviews:0,evolution_correction_requests:0,evolution_amendment_links:0,submissions:0,studies:0,correction_requests:0,validation_reviews:0,amendment_links:0,consents:0,assignments:0,availabilities:0,student_periods:0,teacher_periods:0,students:0,teachers:0,subject_groups:0,groups:0,subjects:0,oral_surgery_subjects:0,endodontics_subjects:0,endodontics_treatment_reports:0,endodontics_treatment_attendance_approvals:0,endodontics_treatment_attendance:0,endodontics_treatment_discharges:0,hygiene_preventive_subjects:0,hygiene_preventive_consent_declarations:0,hygiene_preventive_procedures:0,hygiene_preventive_drafts:0,endodontics_drafts:0,oral_surgery_drafts:0,oral_surgery_consents:0,oral_surgery_authorizations:0,oral_surgery_operative_reports:0,oral_surgery_practical_evaluations:0,reception_career_grants:0,reception_patient_enrollments:0,reset_tokens:0,permissions:62,grants:81});
});
