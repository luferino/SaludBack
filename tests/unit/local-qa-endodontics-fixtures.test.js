import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOptions } from '../../scripts/local-qa/options.mjs';
import {
  DRAFT_PLAN,
  ENDODONTICS_RETURN_DAYS,
  REQUIRED_GRANTS,
  handoffText,
  missingGrants,
  printableSummary,
  returnDateAfter,
} from '../../scripts/local-qa-endodontics-fixture.mjs';

const CANARY = 'Canary-Password-9f3a';

test('option parsing: default stays on Hygiene II in every accepted form', () => {
  assert.deepEqual(parseOptions(['--disposable']), { smoke: false, fixtures: 'hygiene' });
  assert.deepEqual(parseOptions(['--disposable', '--smoke']), { smoke: true, fixtures: 'hygiene' });
});

test('option parsing: --fixtures endodontics is additive, with or without --smoke, in either order', () => {
  assert.deepEqual(parseOptions(['--disposable', '--fixtures', 'endodontics']), { smoke: false, fixtures: 'endodontics' });
  assert.deepEqual(parseOptions(['--disposable', '--smoke', '--fixtures', 'endodontics']), { smoke: true, fixtures: 'endodontics' });
  assert.deepEqual(parseOptions(['--disposable', '--fixtures', 'endodontics', '--smoke']), { smoke: true, fixtures: 'endodontics' });
});

test('option parsing: rejects every other shape, including unknown fixture sets and repeated flags', () => {
  const rejected = [
    [],
    ['--smoke'],
    ['--disposable', '--smoke', '--smoke'],
    ['--disposable', '--fixtures'],
    ['--disposable', '--fixtures', 'hygiene'],
    ['--disposable', '--fixtures', 'Endodontics'],
    ['--disposable', '--fixtures=endodontics'],
    ['--disposable', '--fixtures', 'endodontics', '--fixtures', 'endodontics'],
    ['--disposable', '--fixtures', 'endodontics', 'extra'],
    ['--disposable', '--smoke', 'extra'],
    ['--disposable', '--database-url', 'https://example.invalid'],
  ];
  for (const args of rejected) assert.equal(parseOptions(args), null, JSON.stringify(args));
});

test('endodontics plan: drafts A-G match the SaludFrond fixture list (L18)', () => {
  assert.deepEqual(DRAFT_PLAN.map(({ label }) => label), ['A', 'B', 'C', 'D', 'E', 'F', 'G']);
  const byLabel = Object.fromEntries(DRAFT_PLAN.map((draft) => [draft.label, draft]));
  assert.deepEqual(byLabel.A, { label: 'A', report: null, visits: [], discharge: null });
  assert.deepEqual(byLabel.B, { label: 'B', report: 'draft', visits: [], discharge: null });
  assert.deepEqual(byLabel.C, { label: 'C', report: 'draft', visits: ['approved', 'pending'], discharge: null });
  assert.deepEqual(byLabel.D, { label: 'D', report: 'closed', visits: ['pending'], discharge: null });
  assert.deepEqual(byLabel.E, { label: 'E', report: 'closed', visits: [], discharge: { return: null } });
  assert.deepEqual(byLabel.F, { label: 'F', report: 'closed', visits: [], discharge: { return: 'same-day' } });
  assert.deepEqual(byLabel.G, { label: 'G', report: 'closed', visits: [], discharge: { return: 'after-days', days: ENDODONTICS_RETURN_DAYS } });
  assert.equal(ENDODONTICS_RETURN_DAYS, 14);
});

test('endodontics plan: return dates are computed as calendar days after discharge', () => {
  assert.equal(returnDateAfter('2026-03-10', 0), '2026-03-10');
  assert.equal(returnDateAfter('2026-03-10', ENDODONTICS_RETURN_DAYS), '2026-03-24');
  assert.equal(returnDateAfter('2026-02-25', 4), '2026-03-01');
});

test('endodontics grants: required grants are exactly the ones SaludFrond asked for and the seed provides', () => {
  assert.deepEqual(REQUIRED_GRANTS.estudiante, ['endodontics-drafts:read', 'endodontics-drafts:write']);
  assert.deepEqual(REQUIRED_GRANTS.teacher, [
    'endodontics-drafts:read',
    'endodontics-treatment-reports:close',
    'patient-assignments:read',
    'kinesiology-evaluations:read',
  ]);
  assert.deepEqual(missingGrants('estudiante', REQUIRED_GRANTS.estudiante), []);
  assert.deepEqual(missingGrants('estudiante', ['endodontics-drafts:read']), ['endodontics-drafts:write']);
  assert.deepEqual(missingGrants('teacher', []), REQUIRED_GRANTS.teacher);
});

test('endodontics redaction: printable summary never contains a credential, only ids and page paths', () => {
  const lines = printableSummary({
    assignmentId: '101',
    drafts: Object.fromEntries(DRAFT_PLAN.map((draft, index) => [draft.label, String(200 + index)])),
    accounts: {
      student: { username: 'E2ESTUSYNTHETIC', password: CANARY },
      teacher: { username: 'E2EDOCSYNTHETIC', password: CANARY },
      docente: { username: 'E2EDOCENTESYNTHETIC', password: CANARY },
    },
  });
  const joined = lines.join('\n');
  assert.equal(joined.includes(CANARY), false);
  assert.equal(joined.includes('E2ESTUSYNTHETIC'), false);
  assert.match(joined, /assignment id=101/);
  assert.match(joined, /draft A id=200 /);
  assert.match(joined, /draft G id=206 /);
  assert.match(joined, /\/endodontics-drafts\/200\?assignment_id=101/);
  assert.match(joined, /\/teacher-clinical\/endodontics\/200/);
});

test('endodontics handoff: credentials are written to the login file text only', () => {
  const text = handoffText({
    student: { username: 'STU1', password: CANARY },
    teacher: { username: 'TCH1', password: 'Other-Password-1' },
    docente: { username: 'DOC1', password: 'Third-Password-2' },
  });
  assert.match(text, /Role: estudiante\nUsername: STU1\nPassword: Canary-Password-9f3a/);
  assert.match(text, /Role: teacher\nUsername: TCH1\nPassword: Other-Password-1/);
  assert.match(text, /Role: docente\nUsername: DOC1\nPassword: Third-Password-2/);
});
