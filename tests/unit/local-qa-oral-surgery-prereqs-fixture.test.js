import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOptions } from '../../scripts/local-qa/options.mjs';
import { handoffText, printableSummary, seedOralSurgeryPrereqs } from '../../scripts/local-qa-oral-surgery-prereqs-fixture.mjs';

const CANARY = 'Canary-Password-9f3a';
const TOKEN = (role, permissions) => `header.${Buffer.from(JSON.stringify({ role, permissions })).toString('base64url')}.signature`;
const IDS = {
  reception: '10000000-0000-4000-8000-000000000001',
  teacher: '10000000-0000-4000-8000-000000000002',
  student: '10000000-0000-4000-8000-000000000003',
  subject: '10000000-0000-4000-8000-000000000004',
  group: '10000000-0000-4000-8000-000000000005',
  teacherHabilitation: '10000000-0000-4000-8000-000000000006',
  studentHabilitation: '10000000-0000-4000-8000-000000000007',
};

const response = (body, status = 200) => ({ status, redirected: false, url: '', json: async () => body });

test('option parsing: Oral Surgery prerequisites are opt-in and preserve existing defaults', () => {
  assert.deepEqual(parseOptions(['--disposable']), { smoke: false, fixtures: 'hygiene' });
  assert.deepEqual(parseOptions(['--disposable', '--fixtures', 'oral-surgery-prereqs']), { smoke: false, fixtures: 'oral-surgery-prereqs' });
  assert.deepEqual(parseOptions(['--disposable', '--smoke', '--fixtures', 'oral-surgery-prereqs']), { smoke: true, fixtures: 'oral-surgery-prereqs' });
  assert.deepEqual(parseOptions(['--disposable', '--fixtures', 'oral-surgery-prereqs', '--smoke']), { smoke: true, fixtures: 'oral-surgery-prereqs' });
  for (const args of [
    ['--disposable', '--fixtures'],
    ['--disposable', '--fixtures', 'hygiene'],
    ['--disposable', '--fixtures', 'oral-surgery-prereqs', '--fixtures', 'oral-surgery-prereqs'],
    ['--disposable', '--fixtures', 'oral-surgery-prereqs', 'extra'],
  ]) assert.equal(parseOptions(args), null);
});

test('seed and read back only the synthetic Oral Surgery prerequisite roles over public API', async () => {
  const calls = [];
  const permissions = {
    admin: ['profile:read', 'reception:accounts:write', 'reception:careers:write', 'reception:careers:read', 'subjects:write', 'groups:write', 'subject-groups:write', 'subject-groups:read', 'teacher-habilitations:write', 'teacher-habilitations:read', 'student-habilitations:read', 'oral-surgery-subjects:read', 'oral-surgery-subjects:write'],
    reception: ['profile:read', 'reception:careers:read', 'reception:patients:manage', 'reception:availability:manage', 'reception:availability:read'],
    teacher: ['profile:read', 'student-habilitations:write', 'patient-assignments:write', 'patient-assignments:read', 'oral-surgery-drafts:read', 'oral-surgery-drafts:authorize', 'oral-surgery-drafts:close', 'oral-surgery-drafts:grade'],
    estudiante: ['profile:read', 'oral-surgery-drafts:read', 'oral-surgery-drafts:write', 'patient-assignments:read-own'],
  };
  const accounts = {};
  let grant;
  const fetchImpl = async (url, options = {}) => {
    const path = new URL(url).pathname;
    const method = options.method ?? 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;
    const who = options.headers?.authorization?.replace('Bearer ', '');
    calls.push({ method, path, body, who });
    if (options.redirect !== 'manual') throw new Error('requests must refuse redirects');
    if (method === 'POST' && path === '/auth/login') assert.deepEqual(Object.keys(body).sort(), ['password', 'username']);
    if (method === 'POST' && path === '/auth/login') {
      const user = body.username === 'ADMIN' ? 'admin' : Object.keys(accounts).find((key) => accounts[key].username === body.username);
      if (!user || user !== 'admin' && accounts[user].password !== body.password) throw new Error(`mock login mismatch username=${body.username} matched=${user ?? 'none'}`);
      return response({ token: TOKEN(user === 'student' ? 'estudiante' : user, permissions[user === 'student' ? 'estudiante' : user] ?? permissions.admin) });
    }
    if (method === 'GET' && path === '/careers') return response({ items: [{ id: 'career-odontology', code: 'odontology' }] });
    if (method === 'POST' && path === '/auth/accounts') {
      accounts.reception = body;
      return response({ id: IDS.reception, username: body.username, role: 'reception', email: body.email, createdAt: '2026-01-01T00:00:00.000Z' }, 201);
    }
    if (path === `/auth/accounts/${IDS.reception}/careers` && method === 'POST') {
      grant = { id: 'grant-id', user_id: IDS.reception, career: 'odontology', granted_by: 'admin-id', granted_at: '2026-01-01T00:00:00.000Z', revoked_by: null, revoked_at: null };
      return response(grant, 201);
    }
    if (path === `/auth/accounts/${IDS.reception}/careers` && method === 'GET') return response({ items: [grant] });
    if (path === '/reception/careers' && method === 'GET') return response({ careers: ['odontology'] });
    if (method === 'POST' && path === '/subjects') return response({ id: IDS.subject, name: body.name, career_id: body.career_id }, 201);
    if (method === 'POST' && path === '/groups') return response({ id: IDS.group, name: body.name, career_id: body.career_id }, 201);
    if (method === 'POST' && path === '/subject-groups') return response({ subject_id: IDS.subject, academic_group_id: IDS.group, created_by: 'admin-id', created_at: '2026-01-01T00:00:00.000Z' }, 201);
    if (method === 'GET' && path === '/subject-groups') return response({ items: [{ subject_id: IDS.subject, academic_group_id: IDS.group, created_by: 'admin-id', created_at: '2026-01-01T00:00:00.000Z' }], limit: 50, offset: 0 });
    if (method === 'POST' && path === '/oral-surgery-subjects') return response({ subject_id: IDS.subject, career_id: 'career-odontology', created_by: 'admin-id', created_at: '2026-01-01T00:00:00.000Z' }, 201);
    if (method === 'POST' && path === '/teachers') { accounts.teacher = body; return response({ id: IDS.teacher, nombres: body.nombres, apellidos: body.apellidos, email: null, celular: null, created_by: 'admin-id', created_at: '2026-01-01T00:00:00.000Z' }, 201); }
    if (method === 'POST' && path === '/students') { accounts.student = body; return response({ id: IDS.student, nombres: body.nombres, apellidos: body.apellidos, codalumno: body.codalumno, email: null, celular: null, created_by: 'admin-id', created_at: '2026-01-01T00:00:00.000Z' }, 201); }
    if (method === 'POST' && path === '/teacher-habilitations') return response({ id: IDS.teacherHabilitation, teacher_id: IDS.teacher, subject_id: IDS.subject, academic_group_id: IDS.group, activated_by: 'admin-id', activated_at: '2026-01-01T00:00:00.000Z', revoked_by: null, revoked_at: null }, 201);
    if (method === 'POST' && path === '/student-habilitations') return response({ id: IDS.studentHabilitation, student_id: IDS.student, subject_id: IDS.subject, academic_group_id: IDS.group, activated_by: IDS.teacher, activated_at: '2026-01-01T00:00:00.000Z', revoked_by: null, revoked_at: null }, 201);
    if (method === 'GET' && path === '/teacher-habilitations') return response({ items: [{ id: IDS.teacherHabilitation, teacher_id: IDS.teacher, subject_id: IDS.subject, academic_group_id: IDS.group, activated_by: 'admin-id', activated_at: '2026-01-01T00:00:00.000Z', revoked_by: null, revoked_at: null }], limit: 50, offset: 0 });
    if (method === 'GET' && path === '/student-habilitations') return response({ items: [{ id: IDS.studentHabilitation, student_id: IDS.student, subject_id: IDS.subject, academic_group_id: IDS.group, activated_by: IDS.teacher, activated_at: '2026-01-01T00:00:00.000Z', revoked_by: null, revoked_at: null }], limit: 50, offset: 0 });
    if (method === 'GET' && path === '/oral-surgery-subjects/mine') return response({ items: [{ subject_id: IDS.subject, academic_group_id: IDS.group }] });
    if (method === 'GET' && path === '/oral-surgery-subjects') return response({ items: [{ subject_id: IDS.subject, career_id: 'career-odontology', created_by: 'admin-id', created_at: '2026-01-01T00:00:00.000Z' }] });
    throw new Error(`unexpected request: ${method} ${path}`);
  };

  const fixture = await seedOralSurgeryPrereqs({ api: 'http://127.0.0.1:3000', adminUser: 'ADMIN', adminPassword: CANARY, fetchImpl });
  assert.deepEqual(Object.keys(fixture.accounts).sort(), ['admin', 'reception', 'student', 'teacher']);
  assert.equal(fixture.subjectId, IDS.subject);
  assert.equal(fixture.groupId, IDS.group);
  assert.equal(fixture.accounts.admin.password, CANARY);
  assert.equal(fixture.accounts.reception.password === CANARY, false);
  assert.equal(fixture.accounts.student.password === CANARY, false);
  assert.equal(fixture.accounts.teacher.password === CANARY, false);
  assert.ok(calls.some(({ method, path, body }) => method === 'POST' && path === '/auth/accounts' && body.email));
  assert.ok(calls.some(({ method, path, body }) => method === 'POST' && path === `/auth/accounts/${IDS.reception}/careers` && body.career === 'odontology'));
  assert.ok(calls.some(({ method, path }) => method === 'POST' && path === '/oral-surgery-subjects'));
  assert.ok(calls.some(({ method, path }) => method === 'GET' && path === '/oral-surgery-subjects/mine'));
  const summary = printableSummary(fixture).join('\n');
  assert.match(summary, new RegExp(`reception id=${IDS.reception}`));
  assert.equal(summary.includes(CANARY), false);
  assert.equal(summary.includes(fixture.accounts.admin.username), false);
  assert.ok(Object.values(fixture.accounts).every(({ password }) => !summary.includes(password)));
  assert.ok(Object.values(fixture.accounts).every(({ username }) => !summary.includes(username)));
  const loginFile = handoffText(fixture.accounts);
  assert.match(loginFile, /Role: admin\nUsername: ADMIN\nPassword: Canary-Password-9f3a/);
  assert.match(loginFile, /Role: reception/);
  assert.match(loginFile, /Role: teacher/);
  assert.match(loginFile, /Role: estudiante/);
  assert.equal(loginFile.split(/\nRole: /).length, 4);
  assert.ok(calls.every(({ path }) => !/^\/(patients|patient-availabilities|patient-assignments|oral-surgery-drafts|consents|uploads)(\/|$)/.test(path)));
  assert.ok(calls.every(({ path }) => !path.includes('/careers') || path.startsWith('/auth/accounts/') || path === '/reception/careers' || path === '/careers'));
});

test('seed refuses readiness when teacher lacks the permissions used by C2-C4', async () => {
  const calls = [];
  let teacherUsername;
  const adminPermissions = ['profile:read', 'reception:accounts:write', 'reception:careers:write', 'subjects:write', 'groups:write', 'subject-groups:write', 'oral-surgery-subjects:read', 'oral-surgery-subjects:write', 'subject-groups:read', 'teacher-habilitations:write', 'teacher-habilitations:read', 'student-habilitations:read'];
  const teacherPermissions = ['profile:read', 'student-habilitations:write', 'patient-assignments:write', 'oral-surgery-drafts:read'];
  const fetchImpl = async (url, options = {}) => {
    const { pathname } = new URL(url);
    const method = options.method ?? 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push(`${method} ${pathname}`);
    const json = (value, status = 200) => ({ status, redirected: false, url: '', json: async () => value });
    if (method === 'POST' && pathname === '/auth/login') {
      if (body.username === 'ADMIN') return json({ token: TOKEN('admin', adminPermissions) });
      if (body.username === teacherUsername) return json({ token: TOKEN('teacher', teacherPermissions) });
      throw new Error('unexpected login');
    }
    if (method === 'POST' && pathname === '/auth/accounts') return json({ id: IDS.reception, username: body.username, role: 'reception', email: body.email, createdAt: '2026-01-01T00:00:00.000Z' }, 201);
    if (method === 'POST' && pathname === `/auth/accounts/${IDS.reception}/careers`) return json({ id: 'grant', user_id: IDS.reception, career: 'odontology', revoked_at: null }, 201);
    if (method === 'GET' && pathname === '/careers') return json({ items: [{ id: 'career-odontology', code: 'odontology' }] });
    if (method === 'POST' && pathname === '/subjects') return json({ id: IDS.subject }, 201);
    if (method === 'POST' && pathname === '/groups') return json({ id: IDS.group }, 201);
    if (method === 'POST' && pathname === '/subject-groups') return json({ subject_id: IDS.subject, academic_group_id: IDS.group }, 201);
    if (method === 'POST' && pathname === '/oral-surgery-subjects') return json({ subject_id: IDS.subject, career_id: 'career-odontology', created_by: 'admin-id', created_at: '2026-01-01T00:00:00.000Z' }, 201);
    if (method === 'POST' && pathname === '/teachers') { teacherUsername = body.username; return json({ id: IDS.teacher }, 201); }
    if (method === 'POST' && pathname === '/students') return json({ id: IDS.student }, 201);
    if (method === 'POST' && pathname === '/teacher-habilitations') return json({ id: IDS.teacherHabilitation }, 201);
    throw new Error(`unexpected request: ${method} ${pathname}`);
  };
  await assert.rejects(
    seedOralSurgeryPrereqs({ api: 'http://127.0.0.1:3000', adminUser: 'ADMIN', adminPassword: CANARY, fetchImpl }),
    /teacher token lacks required permissions:.*oral-surgery-drafts:authorize.*oral-surgery-drafts:close.*oral-surgery-drafts:grade/,
  );
  assert.equal(calls.includes('POST /student-habilitations'), false);
});

test('seed rejects redirects and changed response destinations before fixture readiness', async () => {
  for (const fetchImpl of [
    async () => ({ status: 302, redirected: true, url: 'https://example.invalid', json: async () => ({}) }),
    async () => ({ status: 200, redirected: false, url: 'https://example.invalid/auth/login', json: async () => ({ token: TOKEN('admin', []) }) }),
  ]) {
    await assert.rejects(seedOralSurgeryPrereqs({ api: 'http://127.0.0.1:3000', adminUser: 'ADMIN', adminPassword: CANARY, fetchImpl }), /redirect|destination/i);
  }
});
