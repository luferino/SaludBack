import test from 'node:test';
import assert from 'node:assert/strict';
import { DraftService } from '../../src/modules/oral-surgery-drafts/application/draft.service.ts';

const actor = { id: '10000000-0000-4000-8000-000000000001', role: 'estudiante' };

test('declareConsent requires literal paper confirmation before repository access', async () => {
  let calls = 0;
  const service = new DraftService({ async declareConsent() { calls++; } });

  for (const paperSigned of [false, null, 'true', 1, undefined]) {
    assert.throws(() => service.declareConsent('1', '2', paperSigned, actor), {
      name: 'BadRequestError', message: 'paper_signed must be true to attest signed paper consent',
    });
  }
  assert.throws(() => service.declareConsent('bad', '2', true, actor), {
    name: 'BadRequestError', message: 'draft id must be a positive BIGINT decimal string',
  });
  assert.throws(() => service.declareConsent('1', '0', true, actor), {
    name: 'BadRequestError', message: 'expected_version must be a positive BIGINT decimal string',
  });
  assert.equal(calls, 0);
});

test('declareConsent forwards validated arguments exactly after literal paper confirmation', async () => {
  const expected = { id: '8', version: '9', actor };
  let args;
  const service = new DraftService({ async declareConsent(...received) { args = received; return expected; } });

  assert.equal(await service.declareConsent('8', '9', true, actor), expected);
  assert.deepEqual(args, ['8', '9', actor]);
});

test('authorizeSurgery requires literal paper confirmation before repository access', async () => {
  let calls = 0;
  const service = new DraftService({ async authorizeSurgery() { calls++; } });

  for (const verified of [false, null, 'true', 1, undefined]) {
    assert.throws(() => service.authorizeSurgery('1', '2', '3', verified, actor), {
      name: 'BadRequestError', message: 'paper_consent_verified must be true to authorize surgery',
    });
  }
  assert.throws(() => service.authorizeSurgery('bad', '2', '3', true, actor), {
    name: 'BadRequestError', message: 'draft id must be a positive BIGINT decimal string',
  });
  assert.throws(() => service.authorizeSurgery('1', '0', '3', true, actor), {
    name: 'BadRequestError', message: 'expected_version must be a positive BIGINT decimal string',
  });
  assert.throws(() => service.authorizeSurgery('1', '2', '0', true, actor), {
    name: 'BadRequestError', message: 'consent_declaration_id must be a positive BIGINT decimal string',
  });
  assert.equal(calls, 0);
});

test('authorizeSurgery forwards validated arguments exactly after literal paper confirmation', async () => {
  const expected = { id: '8', version: '9', consentId: '10', actor };
  let args;
  const service = new DraftService({ async authorizeSurgery(...received) { args = received; return expected; } });

  assert.equal(await service.authorizeSurgery('8', '9', '10', true, actor), expected);
  assert.deepEqual(args, ['8', '9', '10', actor]);
});
