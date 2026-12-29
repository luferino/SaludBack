import assert from 'node:assert/strict';
import test from 'node:test';
import * as hygiene from '../../scripts/local-qa-hygiene-fixture.mjs';

const api = 'http://127.0.0.1:12345';
const admin = { username: 'mock-admin', password: 'mock-password' };
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const max = '9223372036854775807';

function mockApi(t, alter = () => {}) {
  const students = [], teachers = [], logs = [];
  t.mock.method(console, 'log', (...args) => logs.push(args));
  t.mock.method(console, 'error', (...args) => logs.push(args));
  let n = 0, assignment;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname;
    const body = options.body && JSON.parse(options.body);
    let result = {};
    switch (path) {
      case '/auth/login': {
        const role = body.username === admin.username ? 'admin' : body.username.startsWith('E2ESTU') ? 'estudiante' : 'teacher';
        const permissions = ['hygiene-preventive-subjects:read', 'hygiene-preventive-subjects:write',
          'hygiene-preventive-drafts:read', 'student-habilitations:write', 'patient-assignments:write'];
        const claims = { role, permissions, sub: uuid(99) };
        result.token = `mock.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
        break;
      }
      case '/careers': result.items = [{ code: 'odontology', id: uuid(1) }]; break;
      case '/subjects': n += 10; result.id = uuid(n); break;
      case '/groups': result.id = uuid(n + 1); break;
      case '/teachers': teachers.push(body); result.id = uuid(n + 2); break;
      case '/students': students.push(body); result.id = uuid(n + 3); break;
      case '/student-habilitations': result = { ...body, id: uuid(n + 4) }; break;
      case '/patients': result.id = uuid(n + 5); break;
      case '/patient-assignments':
        assignment = body;
        result = { ...body, id: n === 10 ? max : '2' };
        break;
      case '/hygiene-preventive-drafts':
        result = { id: String(n), patient_id: body.patient_id, author_id: uuid(99),
          origin_student_habilitation_id: assignment.student_habilitation_id,
          origin_subject_id: body.subject_id, origin_group_id: body.academic_group_id };
        break;
    }
    alter(path, result);
    return { ok: true, text: async () => JSON.stringify(result) };
  });
  return { students, teachers, logs };
}

for (const smoke of [false, true]) {
  test(`Hygiene pair: ${smoke ? 'no smoke handoff' : 'only first draft owner and unchanged admin login'}`, async t => {
    const { students, teachers, logs } = mockApi(t);
    const pair = await hygiene.seedPair(api, admin, smoke);
    assert.equal(students.length, 2);
    assert.deepEqual([pair.a.draftId, pair.b.draftId], ['10', '20']);
    assert.notEqual(pair.a.subject_id, pair.b.subject_id);
    assert.notEqual(pair.a.academic_group_id, pair.b.academic_group_id);
    const publicData = JSON.stringify({ pair, logs });
    for (const account of [admin, ...students, ...teachers]) {
      assert.ok(!publicData.includes(account.username) && !publicData.includes(account.password));
    }
    assert.ok(!publicData.includes('signature'));
    if (smoke) {
      assert.equal(pair.privateLogin, undefined);
      assert.equal(pair.route, undefined);
    } else {
      const student = students[0];
      assert.ok(pair.privateLogin() === `Username: ${admin.username}\nPassword: ${admin.password}\n\nStudent (draft owner)\nUsername: ${student.username}\nPassword: ${student.password}\n`);
      assert.equal(pair.route, `/hygiene-preventive-drafts/10?assignment_id=${max}&list_limit=25&list_offset=0&list_patient_id=${uuid(15)}&list_student_id=${uuid(13)}`);
    }
  });
}

for (const [endpoint, field, value] of [
  ['patient-assignments', 'id', '0'], ['patient-assignments', 'id', '9223372036854775808'],
  ['patient-assignments', 'id', '1&assignment_id=2'], ['patient-assignments', 'patient_id', uuid(77)],
  ['patient-assignments', 'student_habilitation_id', uuid(77)], ['student-habilitations', 'student_id', uuid(99)],
  ['students', 'id', `${uuid(13)}#fragment`], ['patients', 'id', `${uuid(15)}&x=y`],
  ['hygiene-preventive-drafts', 'id', '../1'], ['hygiene-preventive-drafts', 'id', Number.MAX_SAFE_INTEGER + 1],
  ['hygiene-preventive-drafts', 'origin_group_id', uuid(77)], ['hygiene-preventive-drafts', 'origin_student_habilitation_id', undefined],
]) {
  test(`Hygiene rejects invalid ${endpoint}.${field} (${value})`, async t => {
    mockApi(t, (path, result) => { if (path === `/${endpoint}`) result[field] = value; });
    await assert.rejects(hygiene.seedPair(api, admin, false), /Invalid Hygiene fixture/);
  });
}
