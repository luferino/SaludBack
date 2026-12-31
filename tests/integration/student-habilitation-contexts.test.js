import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import pg from 'pg';
import { verifyDisposableIntegrationTarget } from '../helpers/disposable-integration-target.js';
import { kinesiologyCareerId } from './helpers/careers.js';
import { cleanDb } from './helpers/clean-db.js';

const contexts = '/student-habilitations/contexts';
const assignments = '/patient-assignment-options/contexts';
let pool, server, tokens;

before(async () => {
  await verifyDisposableIntegrationTarget();
  const { default: config } = await import('../../src/config.ts');
  const { JwtTokenService } = await import('../../src/modules/auth/infrastructure/services/jwt-token.service.ts');
  const { createApp } = await import('../../src/app.ts');
  tokens = new JwtTokenService({
    secret: config.jwtSecret, secretKid: config.jwtSecretKid,
    previousSecrets: config.jwtPreviousSecrets, expiresIn: config.jwtExpiresIn,
  });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
  server = createApp(pool).listen(0, '127.0.0.1');
  await once(server, 'listening');
});

beforeEach(async () => cleanDb(pool));
after(async () => {
  try {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    if (pool) await cleanDb(pool);
  } finally {
    await pool?.end();
  }
});

async function request(path, actor, status, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (actor) headers.authorization = `Bearer ${actor.bearer}`;
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(9000),
  });
  assert.equal(response.status, status, path);
  if (!body && status === 200) assert.equal(response.headers.get('cache-control'), 'no-store');
  return response.json();
}

async function insert(sql, params) {
  const { rows } = await pool.query(`${sql} RETURNING id`, params);
  return rows[0].id;
}

async function user(role, username = role) {
  const id = await insert('INSERT INTO users(username,password_hash,role) VALUES ($1, $2, $3)', [username, 'unused', role]);
  const bearer = await tokens.sign({ sub: id, role, username });
  return { id, bearer };
}

async function teacher(username) {
  const actor = await user('teacher', username);
  const profile = await insert("INSERT INTO teachers(user_id,nombres,apellidos) VALUES ($1,'Teacher','Fixture')", [actor.id]);
  return { ...actor, profile };
}

async function fixture() {
  const admin = await user('admin');
  const owner = await teacher('owner');
  const career = await kinesiologyCareerId(pool);
  const subject = await insert("INSERT INTO subjects(name,career_id) VALUES ('Anatomía',$1)", [career]);
  async function group(name, actor = owner) {
    const id = await insert(`INSERT INTO academic_groups(academic_year,curriculum_semester,name,career_id)
      VALUES (2026,1,$1,$2)`, [name, career]);
    await pool.query('INSERT INTO subject_academic_groups(subject_id,academic_group_id,career_id) VALUES ($1,$2,$3)',
      [subject, id, career]);
    const period = await request('/teacher-habilitations', admin, 201, {
      teacher_id: actor.profile, subject_id: subject, academic_group_id: id,
    });
    const item = {
      subject_id: subject, subject_name: 'Anatomía', academic_group_id: id, academic_group_name: name,
      academic_year: 2026, curriculum_semester: 1,
    };
    return { item, period };
  }
  return { admin, owner, group };
}

test('empty B is selectable for first activation but not for assignment until activation', async () => {
  const { admin, owner, group } = await fixture();
  const { item } = await group('B');
  const empty = { items: [], limit: 50, offset: 0 };
  const page = { ...empty, items: [item] };
  assert.deepEqual(await request(assignments, owner, 200), empty);
  assert.deepEqual(await request(contexts, owner, 200), page);

  const student = await user('estudiante');
  const id = await insert(`INSERT INTO students(user_id,nombres,apellidos,codalumno)
    VALUES ($1,'Student','Fixture','STU001')`, [student.id]);
  const body = { student_id: id, subject_id: item.subject_id, academic_group_id: item.academic_group_id };
  await request('/student-habilitations', admin, 403, body);
  await request('/student-habilitations', owner, 201, body);
  assert.deepEqual(await request(assignments, owner, 200), page);
  assert.deepEqual(await request(contexts, owner, 200), page);
});

test('live teacher scope excludes other groups and revocations before pagination', async () => {
  const { admin, owner, group } = await fixture();
  const other = await teacher('other');
  const b = await group('B');
  const a = await group('A');
  const foreign = await group('C', other);
  await request(contexts, null, 401);
  await request(contexts, admin, 403);
  await request(contexts, await user('estudiante'), 403);
  await request(`${contexts}?limit=1&limit=2`, owner, 400);
  assert.deepEqual((await request(contexts, owner, 200)).items, [a.item, b.item]);
  assert.deepEqual(await request(`${contexts}?limit=1&offset=1`, owner, 200), { items: [b.item], limit: 1, offset: 1 });
  await request(`/teacher-habilitations/${a.period.id}/revoke`, admin, 200, {});
  assert.deepEqual((await request(contexts, owner, 200)).items, [b.item]);
  assert.deepEqual((await request(contexts, other, 200)).items, [foreign.item]);
  await request(`/teacher-habilitations/${b.period.id}/revoke`, admin, 200, {});
  assert.deepEqual((await request(contexts, owner, 200)).items, []);
});
