import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const suffix = () => crypto.randomBytes(4).toString('hex').toUpperCase();
const password = () => `E2e${crypto.randomBytes(6).toString('hex')}x1`;
// Require only grants seeded for setup, Reception operations, assignment, and the Oral Surgery C2-C4 actions.
const ROLE_PERMISSIONS = Object.freeze({
  admin: ['profile:read', 'reception:accounts:write', 'reception:careers:write', 'subjects:write', 'groups:write', 'subject-groups:write', 'subject-groups:read', 'teacher-habilitations:write', 'teacher-habilitations:read', 'student-habilitations:read', 'oral-surgery-subjects:read', 'oral-surgery-subjects:write'],
  reception: ['profile:read', 'reception:careers:read', 'reception:patients:manage', 'reception:availability:manage', 'reception:availability:read'],
  teacher: ['profile:read', 'student-habilitations:write', 'patient-assignments:write', 'patient-assignments:read', 'oral-surgery-drafts:read', 'oral-surgery-drafts:authorize', 'oral-surgery-drafts:close', 'oral-surgery-drafts:grade'],
  estudiante: ['profile:read', 'oral-surgery-drafts:read', 'oral-surgery-drafts:write', 'patient-assignments:read-own'],
});

function claimsOf(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}

function requirePermissions(token, role) {
  const claims = claimsOf(token);
  assert.equal(claims.role, role, `${role} login returned an unexpected role`);
  const missing = ROLE_PERMISSIONS[role].filter((permission) => !(claims.permissions ?? []).includes(permission));
  assert.equal(missing.length, 0, `${role} token lacks required permissions: ${missing.join(', ')}`);
}

function loopbackBase(api) {
  const target = new URL(api);
  assert.match(target.origin, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
  assert.equal(target.href, `${target.origin}/`);
  return target.origin;
}

async function request(base, method, route, { token, body, fetchImpl } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetchImpl(`${base}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  if (response.redirected || response.status >= 300 && response.status < 400) {
    throw new Error(`unexpected redirect from ${method} ${route}`);
  }
  if (response.url && response.url !== `${base}${route}`) throw new Error(`unexpected response destination for ${method} ${route}`);
  let result;
  try { result = await response.json(); } catch { result = undefined; }
  if (response.status < 200 || response.status > 299) throw new Error(`HTTP_${response.status} from ${method} ${route}`);
  return result;
}

export async function seedOralSurgeryPrereqs({ api, adminUser, adminPassword, fetchImpl = fetch }) {
  const base = loopbackBase(api);
  const send = (method, route, options = {}) => request(base, method, route, { ...options, fetchImpl });
  const login = async ({ username, password: secret }) => (await send('POST', '/auth/login', { body: { username, password: secret } })).token;
  const admin = await login({ username: adminUser, password: adminPassword });
  requirePermissions(admin, 'admin');

  const accountSuffix = suffix();
  const accounts = {
    admin: { username: adminUser, password: adminPassword },
    reception: { username: `QASUR${accountSuffix}`, password: password(), email: `qa.surgery.${accountSuffix.toLowerCase()}@example.invalid` },
    teacher: { username: `QASUT${accountSuffix}`, password: password() },
    student: { username: `QASUS${accountSuffix}`, password: password() },
  };
  const reception = await send('POST', '/auth/accounts', { token: admin, body: accounts.reception });
  assert.ok(reception.id, 'Reception account creation did not return an id');
  assert.equal(reception.username, accounts.reception.username, 'Reception creation did not return the generated account');
  assert.equal(reception.role, 'reception', 'Reception account was not created with the reception role');
  assert.equal(reception.email, accounts.reception.email, 'Reception creation did not return its generated email');
  assert.ok(reception.createdAt, 'Reception creation did not return the public createdAt field');
  await send('POST', `/auth/accounts/${reception.id}/careers`, { token: admin, body: { career: 'odontology' } });

  const careers = await send('GET', '/careers', { token: admin });
  const odontology = careers.items?.find(({ code }) => code === 'odontology');
  assert.ok(odontology?.id, 'Odontology career was not returned by the public API');
  const subject = await send('POST', '/subjects', {
    token: admin,
    body: { name: `QA Oral Surgery ${suffix()}`, career_id: odontology.id },
  });
  const group = await send('POST', '/groups', {
    token: admin,
    body: { academic_year: 2026, curriculum_semester: 1, name: `QA Oral Surgery ${suffix()}`, career_id: odontology.id },
  });
  assert.ok(subject.id && group.id, 'Subject or group creation did not return an id');
  await send('POST', '/subject-groups', { token: admin, body: { subject_id: subject.id, academic_group_id: group.id } });
  await send('POST', '/oral-surgery-subjects', { token: admin, body: { subject_id: subject.id } });

  const teacherProfile = await send('POST', '/teachers', {
    token: admin,
    body: { username: accounts.teacher.username, password: accounts.teacher.password, nombres: 'QA', apellidos: 'Teacher' },
  });
  const studentProfile = await send('POST', '/students', {
    token: admin,
    body: { username: accounts.student.username, password: accounts.student.password, nombres: 'QA', apellidos: 'Student', codalumno: `QA${suffix()}` },
  });
  assert.ok(teacherProfile.id && studentProfile.id, 'Teacher or student profile creation did not return an id');
  const teacherHabilitation = await send('POST', '/teacher-habilitations', {
    token: admin,
    body: { teacher_id: teacherProfile.id, subject_id: subject.id, academic_group_id: group.id },
  });
  const teacher = await login(accounts.teacher);
  requirePermissions(teacher, 'teacher');
  const studentHabilitation = await send('POST', '/student-habilitations', {
    token: teacher,
    body: { student_id: studentProfile.id, subject_id: subject.id, academic_group_id: group.id },
  });
  const student = await login(accounts.student);
  requirePermissions(student, 'estudiante');
  const receptionToken = await login(accounts.reception);
  requirePermissions(receptionToken, 'reception');

  const fixture = {
    accounts,
    receptionId: String(reception.id),
    teacherId: String(teacherProfile.id),
    studentId: String(studentProfile.id),
    subjectId: String(subject.id),
    groupId: String(group.id),
    careerId: String(odontology.id),
    teacherHabilitationId: String(teacherHabilitation.id),
    studentHabilitationId: String(studentHabilitation.id),
    tokens: { admin, reception: receptionToken, teacher, student },
  };
  await verifyOralSurgeryPrereqsReadback(fixture, send);
  return fixture;
}

async function verifyOralSurgeryPrereqsReadback(fixture, send) {
  const { tokens, receptionId, teacherId, studentId, subjectId, groupId, careerId, teacherHabilitationId, studentHabilitationId } = fixture;
  const receptionGrant = await send('GET', `/auth/accounts/${receptionId}/careers`, { token: tokens.admin });
  assert.ok(receptionGrant.items?.some((item) => item.career === 'odontology' && item.revoked_at === null), 'Reception Odontology career grant was not active');
  const receptionCareers = await send('GET', '/reception/careers', { token: tokens.reception });
  assert.ok(receptionCareers.careers?.includes('odontology'), 'Reception login cannot read its Odontology grant');

  const subjectGroups = await send('GET', `/subject-groups?subject_id=${encodeURIComponent(subjectId)}`, { token: tokens.admin });
  assert.ok(subjectGroups.items?.some((item) => item.subject_id === subjectId && item.academic_group_id === groupId), 'Subject/group association readback failed');
  const subjectLinks = await send('GET', '/oral-surgery-subjects', { token: tokens.admin });
  assert.ok(subjectLinks.items?.some((item) => item.subject_id === subjectId && item.career_id === careerId), 'Oral Surgery subject is not enabled for Odontology');
  for (const role of ['teacher', 'student']) {
    const mine = await send('GET', '/oral-surgery-subjects/mine', { token: tokens[role] });
    assert.ok(mine.items?.some((item) => item.subject_id === subjectId && item.academic_group_id === groupId), `${role} cannot read the Oral Surgery context`);
  }
  const teacherHabilitations = await send('GET', `/teacher-habilitations?teacher_id=${encodeURIComponent(teacherId)}&subject_id=${encodeURIComponent(subjectId)}&academic_group_id=${encodeURIComponent(groupId)}`, { token: tokens.admin });
  assert.ok(teacherHabilitations.items?.some((item) => item.id === teacherHabilitationId && item.teacher_id === teacherId && item.subject_id === subjectId && item.academic_group_id === groupId && item.revoked_at === null), 'Teacher habilitation readback failed');
  const studentHabilitations = await send('GET', `/student-habilitations?student_id=${encodeURIComponent(studentId)}&subject_id=${encodeURIComponent(subjectId)}&academic_group_id=${encodeURIComponent(groupId)}`, { token: tokens.admin });
  assert.ok(studentHabilitations.items?.some((item) => item.id === studentHabilitationId && item.student_id === studentId && item.subject_id === subjectId && item.academic_group_id === groupId && item.revoked_at === null), 'Student habilitation readback failed');
}

export function handoffText(accounts) {
  return ['admin', 'reception', 'teacher', 'student'].map((role) =>
    `Role: ${role === 'student' ? 'estudiante' : role}\nUsername: ${accounts[role].username}\nPassword: ${accounts[role].password}\n`,
  ).join('\n');
}

export function printableSummary({ receptionId, teacherId, studentId, subjectId, groupId }) {
  return [
    `QA_ORAL_SURGERY reception id=${receptionId} career=odontology`,
    `QA_ORAL_SURGERY teacher id=${teacherId} subject=${subjectId} group=${groupId}`,
    `QA_ORAL_SURGERY student id=${studentId} subject=${subjectId} group=${groupId}`,
  ];
}
