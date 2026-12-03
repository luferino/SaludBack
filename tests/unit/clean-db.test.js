import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanDb } from '../integration/helpers/clean-db.js';

test('cleanDb truncates clinical history first, before drafts, and replays close permission', async () => {
  const calls = [];
  await cleanDb({ async query(text) {
    calls.push(text);
    return { rows: [] };
  } });
  // The correction FK cycle lives inside the truncated closure, so no link UPDATE or column privilege probe precedes it.
  assert.equal(calls.some(sql => /^UPDATE\b|has_column_privilege/.test(sql)), false);
  const historyTruncate = calls.findIndex(sql => sql.startsWith('TRUNCATE ') && sql.includes('oral_surgery_practical_evaluations'));
  const draftDelete = calls.indexOf('DELETE FROM oral_surgery_drafts');
  assert.equal(historyTruncate, 0);
  assert.ok(historyTruncate < draftDelete);
  for (const table of ['kinesiology_evaluations', 'kinesiology_evaluation_submissions', 'oral_surgery_practical_evaluations', 'oral_surgery_operative_reports', 'oral_surgery_authorizations', 'oral_surgery_consent_declarations', 'oral_surgery_consent_attachments']) {
    assert.match(calls[historyTruncate], new RegExp(`\\b${table}\\b`), table);
  }
  assert.ok(calls.indexOf('TRUNCATE role_permissions, permissions RESTART IDENTITY') > draftDelete);
  assert.match(calls.find(sql => sql.includes('oral-surgery-drafts:authorize')), /oral-surgery-drafts:authorize/);
  assert.match(calls.find(sql => sql.includes('oral-surgery-drafts:close')), /\('teacher', 'oral-surgery-drafts:close'\)/);
  assert.match(calls.find(sql => sql.includes('oral-surgery-drafts:grade')), /\('teacher', 'oral-surgery-drafts:grade'\)/);
  const hygieneLinks = calls.indexOf('DELETE FROM hygiene_preventive_subjects');
  assert.ok(hygieneLinks > 0 && hygieneLinks < calls.indexOf('DELETE FROM subjects'));
  assert.match(calls.find(sql => sql.includes('hygiene-preventive-subjects:write')), /\('admin', 'hygiene-preventive-subjects:write'\)/);
  const endodonticsLinks = calls.indexOf('DELETE FROM endodontics_subjects');
  assert.ok(endodonticsLinks > 0 && endodonticsLinks < calls.indexOf('DELETE FROM subjects'));
  assert.match(calls.find(sql => sql.includes('endodontics-subjects:write')), /\('admin', 'endodontics-subjects:write'\)/);
  assert.ok(calls.find(sql => sql.includes('endodontics-subjects:read')));
  assert.ok(calls.indexOf('DELETE FROM endodontics_draft_create_keys') < calls.indexOf('DELETE FROM endodontics_drafts'));
  assert.ok(calls.indexOf('DELETE FROM endodontics_drafts') < calls.indexOf('DELETE FROM patient_assignments'));
  assert.match(calls.find(sql => sql.includes('endodontics-drafts:write')), /\('estudiante', 'endodontics-drafts:write'\)/);
  const hygieneDrafts = calls.indexOf('DELETE FROM hygiene_preventive_drafts');
  const endodonticsDrafts = calls.indexOf('DELETE FROM endodontics_drafts');
  assert.ok(hygieneDrafts > calls.indexOf('DELETE FROM oral_surgery_drafts') && hygieneDrafts < endodonticsDrafts);
  assert.ok(endodonticsDrafts < calls.indexOf('DELETE FROM student_academic_habilitations'));
  assert.ok(hygieneDrafts < calls.indexOf('DELETE FROM clinical_records') && hygieneDrafts < calls.indexOf('DELETE FROM hygiene_preventive_subjects'));
  assert.match(calls.find(sql => sql.includes('hygiene-preventive-drafts:write')), /\('estudiante', 'hygiene-preventive-drafts:write'\)/);
  assert.match(calls.find(sql => sql.includes('hygiene-preventive-drafts:approve')), /\('teacher', 'hygiene-preventive-drafts:approve'\)/);
  assert.match(calls.find(sql => sql.includes('patient-personal-data:write')), /\('estudiante', 'patient-personal-data:write'\)/);
  assert.ok(calls.indexOf('TRUNCATE hygiene_preventive_consent_declarations') > 0
    && calls.indexOf('TRUNCATE hygiene_preventive_consent_declarations') < calls.indexOf('DELETE FROM hygiene_preventive_drafts'));
  const reportSeeds = calls.filter(sql => sql.includes('assignment-reports:read'));
  assert.equal(reportSeeds.length, 1);
  assert.match(reportSeeds[0], /\('assignment-reports:read', true\)/);
  assert.match(reportSeeds[0], /\('admin', 'assignment-reports:read'\)/);
  const manageSeed = calls.find(sql => sql.includes('reception:availability:manage'));
  const readSeed = calls.find(sql => sql.includes('reception:availability:read'));
  assert.match(manageSeed, /\('reception', 'reception:availability:manage'\)/);
  assert.match(readSeed, /\('reception:availability:read', true\)/);
  assert.match(readSeed, /WHERE permission = 'reception:availability:manage'/);
  assert.equal(calls.length, 60);
});
