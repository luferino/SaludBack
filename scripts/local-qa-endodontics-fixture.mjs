import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

// Synthetic Endodontics fixtures for `scripts/local-qa.mjs --fixtures endodontics` (SaludFrond list, L18).
// Only the docente account is written with SQL: no public route creates a role other than estudiante/teacher.
export const ENDODONTICS_RETURN_DAYS = 14;
const DISCHARGE_DATE = '2026-03-10';
const VISIT_DATES = ['2026-02-10', '2026-02-17'];

export const DRAFT_PLAN = Object.freeze([
  { label: 'A', report: null, visits: [], discharge: null },
  { label: 'B', report: 'draft', visits: [], discharge: null },
  { label: 'C', report: 'draft', visits: ['approved', 'pending'], discharge: null },
  { label: 'D', report: 'closed', visits: ['pending'], discharge: null },
  { label: 'E', report: 'closed', visits: [], discharge: { return: null } },
  { label: 'F', report: 'closed', visits: [], discharge: { return: 'same-day' } },
  { label: 'G', report: 'closed', visits: [], discharge: { return: 'after-days', days: ENDODONTICS_RETURN_DAYS } },
]);

const STATE = Object.freeze({
  A: 'no-report',
  B: 'draft-no-visits',
  C: 'draft-two-visits-one-approved',
  D: 'closed-pending-visit-no-discharge',
  E: 'discharged-return-null',
  F: 'discharged-return-same-day',
  G: `discharged-return-after-${ENDODONTICS_RETURN_DAYS}-days`,
});

export const REQUIRED_GRANTS = Object.freeze({
  estudiante: Object.freeze(['endodontics-drafts:read', 'endodontics-drafts:write']),
  teacher: Object.freeze([
    'endodontics-drafts:read',
    'endodontics-treatment-reports:close',
    'patient-assignments:read',
    'kinesiology-evaluations:read',
  ]),
});

const SEED_PERMISSIONS = Object.freeze({
  teacher: Object.freeze(['student-habilitations:write', 'patient-assignments:write']),
});

const ROLE_LABEL = Object.freeze({ student: 'estudiante', teacher: 'teacher', docente: 'docente' });

const suffix = () => crypto.randomBytes(4).toString('hex').toUpperCase();
const generatedPassword = () => `E2e${crypto.randomBytes(6).toString('hex')}x1`;

function coded(code) {
  return Object.assign(new Error(code), { code });
}

export function missingGrants(role, granted) {
  const have = new Set(granted);
  return (REQUIRED_GRANTS[role] ?? []).filter((permission) => !have.has(permission));
}

export function returnDateAfter(date, days) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function plannedDaysUntilReturn(discharge) {
  if (discharge.return === null) return null;
  if (discharge.return === 'same-day') return 0;
  return discharge.days;
}

function plannedReturnDate(discharge) {
  const days = plannedDaysUntilReturn(discharge);
  return days === null ? null : returnDateAfter(DISCHARGE_DATE, days);
}

// Handoff text for the restricted login file only. Never print this value.
export function handoffText(accounts) {
  return Object.keys(ROLE_LABEL)
    .map((key) => `Role: ${ROLE_LABEL[key]}\nUsername: ${accounts[key].username}\nPassword: ${accounts[key].password}\n`)
    .join('\n');
}

// Non-secret lines for stdout. Takes ids only; credentials never reach this function's output.
export function printableSummary({ assignmentId, drafts }) {
  const lines = [
    `QA_ENDODONTICS assignment id=${assignmentId}`,
    'QA_ENDODONTICS pages student=/endodontics-drafts/{draft_id}?assignment_id={assignment_id} teacher=/teacher-clinical/endodontics/{draft_id}',
  ];
  for (const { label } of DRAFT_PLAN) {
    const id = drafts[label];
    lines.push(`QA_ENDODONTICS draft ${label} id=${id} state=${STATE[label]} student_page=/endodontics-drafts/${id}?assignment_id=${assignmentId} teacher_page=/teacher-clinical/endodontics/${id}`);
  }
  return lines;
}

function loopbackBase(arg) {
  const target = new URL(arg);
  assert.match(target.origin, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
  assert.equal(target.href, `${target.origin}/`);
  return target.origin;
}

async function raw(base, method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: response.status, body: json };
}

async function call(base, method, path, options) {
  const result = await raw(base, method, path, options);
  if (result.status < 200 || result.status > 299) throw coded(`HTTP_${result.status}`);
  return result.body;
}

function claimsOf(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}

function requireGrants(token, role) {
  const granted = claimsOf(token).permissions ?? [];
  const missing = [...missingGrants(role, granted), ...(SEED_PERMISSIONS[role] ?? []).filter((p) => !granted.includes(p))];
  if (missing.length) {
    console.error(`QA_MISSING_GRANTS role=${role} permissions=${missing.join(',')}; check the permission seed migrations`);
    throw coded('SEED_GRANT_MISSING');
  }
}

export async function seedEndodontics({ api, pool, adminUser, adminPassword, bcryptCost }) {
  const base = loopbackBase(api);
  const admin = (await call(base, 'POST', '/auth/login', { body: { username: adminUser, password: adminPassword } })).token;
  if (claimsOf(admin).role !== 'admin') throw coded('ADMIN_ROLE_MISMATCH');

  const careers = await call(base, 'GET', '/careers', { token: admin });
  const odontology = careers.items.find((career) => career.code === 'odontology');
  if (!odontology) throw coded('CAREER_MISSING');
  const subject = await call(base, 'POST', '/subjects', {
    token: admin,
    body: { name: `QA Endodontics Subject ${suffix()}`, career_id: odontology.id },
  });
  const group = await call(base, 'POST', '/groups', {
    token: admin,
    body: { academic_year: 2026, curriculum_semester: 1, name: `QA Endodontics Group ${suffix()}`, career_id: odontology.id },
  });
  await call(base, 'POST', '/subject-groups', { token: admin, body: { subject_id: subject.id, academic_group_id: group.id } });
  await call(base, 'POST', '/endodontics-subjects', { token: admin, body: { subject_id: subject.id } });

  const teacher = { username: `E2EDOC${suffix()}`, password: generatedPassword() };
  const teacherProfile = await call(base, 'POST', '/teachers', {
    token: admin,
    body: { username: teacher.username, password: teacher.password, nombres: 'E2E', apellidos: 'Teacher' },
  });
  const teacherHabilitation = await call(base, 'POST', '/teacher-habilitations', {
    token: admin,
    body: { teacher_id: teacherProfile.id, subject_id: subject.id, academic_group_id: group.id },
  });

  const student = { username: `E2ESTU${suffix()}`, password: generatedPassword() };
  const studentProfile = await call(base, 'POST', '/students', {
    token: admin,
    body: { username: student.username, password: student.password, nombres: 'E2E', apellidos: 'Student', codalumno: `E2E${suffix()}` },
  });
  const studentToken = (await call(base, 'POST', '/auth/login', { body: student })).token;
  const teacherToken = (await call(base, 'POST', '/auth/login', { body: teacher })).token;
  requireGrants(studentToken, 'estudiante');
  requireGrants(teacherToken, 'teacher');

  const studentHabilitation = await call(base, 'POST', '/student-habilitations', {
    token: teacherToken,
    body: { student_id: studentProfile.id, subject_id: subject.id, academic_group_id: group.id },
  });
  const patient = await call(base, 'POST', '/patients', {
    token: admin,
    body: {
      documento: String(crypto.randomInt(10000000, 100000000)),
      nombres: 'E2E',
      apellidos: 'Patient',
      fecha_nacimiento: '1990-01-15',
      email: `e2e.${suffix().toLowerCase()}@example.com`,
      celular: '1155550100',
      sexo: 'F',
      direccion: 'E2E Address 123',
    },
  });
  await call(base, 'POST', '/patient-availabilities', {
    token: admin,
    body: { patient_id: patient.id, subject_id: subject.id, academic_group_id: group.id },
  });
  const assignment = await call(base, 'POST', '/patient-assignments', {
    token: teacherToken,
    body: {
      patient_id: patient.id,
      student_habilitation_id: studentHabilitation.id,
      subject_id: subject.id,
      academic_group_id: group.id,
    },
  });

  // The only SQL write: a role no public route can create. Same hasher and cost as the API.
  const docente = { username: `E2EDOCENTE${suffix()}`, password: generatedPassword() };
  await pool.query("INSERT INTO users(username, password_hash, role) VALUES ($1, $2, 'docente')",
    [docente.username, await bcrypt.hash(docente.password, bcryptCost)]);
  const docenteToken = (await call(base, 'POST', '/auth/login', { body: docente })).token;

  const tokens = { student: studentToken, teacher: teacherToken, docente: docenteToken };
  const context = { patient_id: patient.id, subject_id: subject.id, academic_group_id: group.id };
  for (const who of ['student', 'teacher']) {
    const mine = await call(base, 'GET', '/endodontics-subjects/mine', { token: tokens[who] });
    if (!mine.items.some((item) => item.subject_id === subject.id && item.academic_group_id === group.id)) {
      throw coded(`MINE_PAIR_MISSING_${who.toUpperCase()}`);
    }
  }

  const drafts = {};
  for (const plan of DRAFT_PLAN) {
    const draft = await call(base, 'POST', '/endodontics-drafts', { token: tokens.student, body: { ...context, content: {} } });
    const draftUrl = `/endodontics-drafts/${draft.id}`;
    drafts[plan.label] = String(draft.id);
    if (plan.report) {
      await call(base, 'POST', `${draftUrl}/treatment-report`, { token: tokens.student, body: { content: {} } });
    }
    for (const [index, kind] of plan.visits.entries()) {
      const visit = await call(base, 'POST', `${draftUrl}/treatment-report/attendance`, {
        token: tokens.student,
        body: { session_date: VISIT_DATES[index], interventions: [{ tooth: '16', treatment: `QA synthetic session ${index + 1}` }] },
      });
      if (kind === 'approved') {
        await call(base, 'POST', `${draftUrl}/treatment-report/attendance/${visit.id}/approve`, { token: tokens.teacher });
      }
    }
    if (plan.report === 'closed') {
      const report = await call(base, 'GET', `${draftUrl}/treatment-report`, { token: tokens.teacher });
      const current = await call(base, 'GET', draftUrl, { token: tokens.teacher });
      await call(base, 'POST', `${draftUrl}/treatment-report/close`, {
        token: tokens.teacher,
        body: { expected_version: report.version, expected_draft_version: current.version },
      });
    }
    if (plan.discharge) {
      await call(base, 'POST', `${draftUrl}/treatment-report/discharge`, {
        token: tokens.teacher,
        body: { discharge_date: DISCHARGE_DATE, return_date: plannedReturnDate(plan.discharge) },
      });
    }
  }

  return {
    base,
    tokens,
    accounts: { student, teacher, docente },
    assignmentId: String(assignment.id),
    subjectId: subject.id,
    groupId: group.id,
    teacherHabilitationId: teacherHabilitation.id,
    drafts,
  };
}

// Public reads and one denied write, as each role sees the seeded state. Returns the number of checks.
export async function verifyEndodonticsReadback(fixture) {
  const { base, tokens, drafts } = fixture;
  let checks = 0;
  const check = (code, ok) => {
    checks += 1;
    if (!ok) throw coded(code);
  };

  for (const who of ['student', 'teacher']) {
    for (const plan of DRAFT_PLAN) {
      const url = `/endodontics-drafts/${drafts[plan.label]}`;
      const tag = `${who.toUpperCase()}_${plan.label}`;
      const report = await raw(base, 'GET', `${url}/treatment-report`, { token: tokens[who] });
      const discharge = await raw(base, 'GET', `${url}/treatment-report/discharge`, { token: tokens[who] });
      if (!plan.report) {
        check(`${tag}_NO_REPORT`, report.status === 404);
      } else {
        check(`${tag}_REPORT_STATUS`, report.status === 200 && report.body?.status === plan.report);
        const attendance = await raw(base, 'GET', `${url}/treatment-report/attendance`, { token: tokens[who] });
        const items = attendance.body?.items ?? [];
        check(`${tag}_VISIT_COUNT`, attendance.status === 200 && items.length === plan.visits.length);
        const approvals = items.filter((item) => item.teacher_approval !== null);
        check(`${tag}_APPROVED_COUNT`, approvals.length === plan.visits.filter((kind) => kind === 'approved').length);
        check(`${tag}_APPROVER`, approvals.every((item) => item.teacher_approval.teacher_habilitation_id === fixture.teacherHabilitationId));
      }
      if (plan.discharge) {
        check(`${tag}_DISCHARGE`, discharge.status === 200);
        check(`${tag}_DAYS_UNTIL_RETURN`, discharge.body?.days_until_return === plannedDaysUntilReturn(plan.discharge));
      } else {
        check(`${tag}_NO_DISCHARGE`, discharge.status === 404);
      }
    }
    const mine = await raw(base, 'GET', '/endodontics-subjects/mine', { token: tokens[who] });
    check(`${who.toUpperCase()}_MINE_PAIR`, mine.status === 200
      && (mine.body?.items ?? []).some((item) => item.subject_id === fixture.subjectId && item.academic_group_id === fixture.groupId));
  }

  const docenteDraft = await raw(base, 'GET', `/endodontics-drafts/${drafts.A}`, { token: tokens.docente });
  check('DOCENTE_DRAFT_403', docenteDraft.status === 403);
  const visits = await raw(base, 'GET', `/endodontics-drafts/${drafts.D}/treatment-report/attendance`, { token: tokens.teacher });
  const pendingVisit = visits.body?.items?.[0]?.id;
  check('D_PENDING_VISIT_FOUND', pendingVisit !== undefined);
  const denied = await raw(base, 'POST', `/endodontics-drafts/${drafts.D}/treatment-report/attendance/${pendingVisit}/approve`, { token: tokens.docente });
  check('DOCENTE_APPROVE_403', denied.status === 403);
  return checks;
}
