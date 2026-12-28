import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { JwtTokenService } from '../../src/modules/auth/infrastructure/services/jwt-token.service.ts';

// Supply synthetic config before importing the composition root; never load .env.
Object.assign(process.env, {
  DATABASE_URL: 'mock-only', CLIENT_URL: 'https://example.test',
  JWT_SECRET: 'history-unit-only', JWT_SECRET_KID: 'test', JWT_PREVIOUS_SECRETS: '',
});
const { createApp } = await import('../../src/app.ts');
const tokens = new JwtTokenService({ secret: process.env.JWT_SECRET, secretKid: 'test', expiresIn: '5m' });

const patient = '10000000-0000-4000-8000-000000000001';
const user = '10000000-0000-4000-8000-000000000002';
const oralRead = 'oral-surgery-drafts:read';
const endoRead = 'endodontics-drafts:read';
const hygieneRead = 'hygiene-preventive-drafts:read';

async function serve(rows, run) {
  const calls = [];
  let permissions;
  const app = createApp({
    async query(sql, values) {
      if (sql.includes('FROM role_permissions')) return { rows: permissions.map(permission => ({ permission })) };
      calls.push({ sql, values });
      return { rows };
    },
  });
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(async ({ role = 'teacher', grants = [oralRead, endoRead, hygieneRead], suffix = patient } = {}) => {
      permissions = grants;
      const headers = role ? { authorization: `Bearer ${await tokens.sign({ sub: user, role })}` } : {};
      const response = await fetch(`http://127.0.0.1:${server.address().port}/odontology-patient-history/${suffix}`, { headers });
      return { status: response.status, body: response.status === 404 ? null : await response.json() };
    }, calls);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

const closedAt = new Date('2026-03-21T14:00:00Z');
const summary = (kind, id, draftId, status, at = closedAt) => ({ kind, id, draft_id: draftId, status, finalized_at: at });
const jsonSummary = item => ({ ...item, finalized_at: item.finalized_at.toISOString() });

test('returns a paged timeline of finalized dental items, not source content', async () => {
  const rows = [summary('oral_surgery', '7', '7', 'closed'), summary('endodontics', '3', '3', 'closed'),
    summary('endodontics', '2', '2', 'discharged'), summary('hygiene_procedure', '14', '8', 'approved')];
  await serve(rows, async (get, calls) => {
    assert.deepEqual(await get({ suffix: `${patient}?limit=4&offset=2` }), {
      status: 200, body: { items: rows.map(jsonSummary) },
    });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].values, [patient, user, 'teacher', true, true, true, 4, 2]);
    assert.match(calls[0].sql, /ORDER BY finalized_at DESC, kind, event_id DESC\s+LIMIT \$7 OFFSET \$8/);
  });
});

test('reads only the patient and the modules granted to the selected clinical role', async () => {
  await serve([], async (get, calls) => {
    assert.deepEqual(await get({ role: 'estudiante', grants: [hygieneRead] }), { status: 200, body: { items: [] } });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].values, [patient, user, 'estudiante', false, false, true, 50, 0]);
    assert.match(calls[0].sql, /\$4::boolean AND e\.patient_id = \$1 AND r\.status = 'closed'/);
    assert.match(calls[0].sql, /\$5::boolean AND e\.patient_id = \$1 AND r\.status = 'closed'/);
    assert.match(calls[0].sql, /\$6::boolean AND e\.patient_id = \$1 AND p\.approved_at IS NOT NULL/);
  });
});

test('refuses unauthenticated, other-role and ungranted reads before querying history', async () => {
  await serve([], async (get, calls) => {
    assert.deepEqual(await get({ role: null }), {
      status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'Invalid or missing token' } },
    });
    assert.deepEqual(await get({ role: 'docente' }), {
      status: 403, body: { error: { code: 'FORBIDDEN', message: 'clinical role required' } },
    });
    assert.deepEqual(await get({ grants: ['patients:read'] }), {
      status: 403, body: { error: { code: 'FORBIDDEN', message: 'odontology draft read permission required' } },
    });
    assert.deepEqual(calls, []);
  });
});

test('rejects malformed patient IDs and unsupported pagination without a query', async () => {
  await serve([], async (get, calls) => {
    for (const [suffix, message] of [['bad', 'patient_id must be a UUID'],
      [`${patient}?limit=0`, 'limit is out of range'], [`${patient}?limit=101`, 'limit is out of range'],
      [`${patient}?offset=-1`, 'offset is out of range'], [`${patient}?include=draft`, 'allowed query parameters: limit, offset']]) {
      assert.deepEqual(await get({ suffix }), { status: 400, body: { error: { code: 'BAD_REQUEST', message } } });
    }
    assert.deepEqual(calls, []);
  });
});
