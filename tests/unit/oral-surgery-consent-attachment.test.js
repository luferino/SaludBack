import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { createOralSurgeryDraftRouter } from '../../src/modules/oral-surgery-drafts/index.ts';
import { errorHandler } from '../../src/middleware/error-handler.ts';
import { ConflictError, NotFoundError } from '../../src/modules/shared/domain/errors.ts';

const actorId = '10000000-0000-4000-8000-000000000001';
const read = 'oral-surgery-drafts:read';
const write = 'oral-surgery-drafts:write';
const syntheticPdf = Buffer.from('%PDF-1.7\n% fictional unit-test file\n%%EOF\n');
const path = '/3/consent/8/attachment';

async function serve(repository, run) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers['x-role']) req.auth = { userId: actorId, role: req.headers['x-role'],
      permissions: String(req.headers['x-grants'] ?? '').split(',') };
    next();
  });
  app.use('/oral-surgery-drafts', createOralSurgeryDraftRouter({ repository }));
  app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'route not found' } }));
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(({ method = 'GET', role = 'estudiante', grants = [read, write], body, type = 'application/pdf', suffix = path } = {}) =>
      fetch(`http://127.0.0.1:${server.address().port}/oral-surgery-drafts${suffix}`, { method,
        headers: { 'content-type': type, ...(role ? { 'x-role': role, 'x-grants': grants.join(',') } : {}) }, body }));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function expectError(response, status, code, message) {
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), { error: { code, message } });
}

test('optional copy round-trips once as a private PDF without changing a declaration', async () => {
  const declaration = { id: '8', draft_id: '3' };
  let saved;
  await serve({
    async consentHistory() { return { declarations: [declaration] }; },
    async saveConsentAttachment(id, declarationId, bytes, who) {
      assert.deepEqual([id, declarationId, who], ['3', '8', { id: actorId, role: 'estudiante' }]);
      if (saved) throw new ConflictError('consent attachment already exists');
      saved = bytes;
    },
    async getConsentAttachment(id, declarationId, who) {
      assert.deepEqual([id, declarationId], ['3', '8']);
      assert.ok(['estudiante', 'teacher'].includes(who.role));
      if (!saved) throw new NotFoundError('consent attachment was not found');
      return saved;
    },
  }, async call => {
    await expectError(await call(), 404, 'NOT_FOUND', 'consent attachment was not found');
    const before = await (await call({ suffix: '/3/consent' })).json();
    assert.deepEqual(before, { declarations: [declaration] });
    const created = await call({ method: 'POST', body: syntheticPdf });
    assert.equal(created.status, 201);
    assert.equal(await created.text(), '');
    await expectError(await call({ method: 'POST', body: Buffer.from('%PDF-1.7\nother\n%%EOF\n') }),
      409, 'CONFLICT', 'consent attachment already exists');
    for (const role of ['estudiante', 'teacher']) {
      const downloaded = await call({ role, grants: [read] });
      assert.equal(downloaded.status, 200);
      assert.equal(downloaded.headers.get('content-type'), 'application/pdf');
      assert.equal(downloaded.headers.get('content-disposition'), 'attachment; filename="signed-consent.pdf"');
      assert.equal(downloaded.headers.get('cache-control'), 'no-store');
      assert.equal(downloaded.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), syntheticPdf);
    }
    assert.deepEqual(await (await call({ suffix: '/3/consent' })).json(), before);
  });
});

test('attachment rejects unauthenticated or unauthorized roles before doing clinical work', async () => {
  let calls = 0;
  const repository = { async saveConsentAttachment() { calls++; }, async getConsentAttachment() { calls++; } };
  await serve(repository, async call => {
    await expectError(await call({ role: null }), 401, 'UNAUTHORIZED', 'Authentication required');
    await expectError(await call({ role: 'admin', grants: [read] }), 403, 'FORBIDDEN', 'clinical consent attachment access required');
    await expectError(await call({ method: 'POST', role: 'teacher', body: syntheticPdf }), 403, 'FORBIDDEN', 'student author role required');
    await expectError(await call({ method: 'POST', grants: [read], body: syntheticPdf }), 403, 'FORBIDDEN', "Permission 'oral-surgery-drafts:write' required");
  });
  assert.equal(calls, 0);
});

test('attachment rejects non-PDF and oversized uploads without calling persistence', async () => {
  let calls = 0;
  await serve({ async saveConsentAttachment() { calls++; } }, async call => {
    await expectError(await call({ method: 'POST', type: 'text/plain', body: syntheticPdf }),
      415, 'HTTP_415', 'Content-Type must be application/pdf');
    await expectError(await call({ method: 'POST', body: 'not pdf' }), 400, 'BAD_REQUEST', 'a PDF file is required');
    await expectError(await call({ method: 'POST', body: Buffer.alloc(0) }), 400, 'BAD_REQUEST', 'a PDF file is required');
    await expectError(await call({ method: 'POST', body: Buffer.alloc(5 * 1024 * 1024 + 1) }),
      413, 'HTTP_413', 'request entity too large');
  });
  assert.equal(calls, 0);
});
