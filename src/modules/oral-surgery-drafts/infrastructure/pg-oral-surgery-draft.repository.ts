import type { Pool } from 'pg';
import type { Queryable, UnitOfWorkPort } from '../../shared/application/unit-of-work.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/domain/errors.js';
import type { AuthorizationHistory, SurgeryAuthorization, ConsentDeclaration, ConsentHistory, DraftActor, DraftFilter, DraftInput, DraftRepositoryPort, DraftRow, OperativeReport, PracticalInstructorView, PracticalRevision, PracticalStudentView } from '../application/draft.ports.js';
import type { DraftContent } from '../domain/content.js';
import type { OperativeContent } from '../domain/operative-content.js';
import { PRACTICAL_RUBRIC, practicalOutcome, practicalTotal } from '../domain/practical-evaluation.js';
import type { PracticalItemKey, PracticalItems, PracticalOutcome } from '../domain/practical-evaluation.js';

const REPORT_COLUMNS = `r.draft_id::text, r.draft_version::text, r.authorization_id::text,
  r.content, r.version::text, r.status, r.created_by, r.created_at, r.updated_at,
  r.closed_by, r.closed_at, r.teacher_habilitation_id`;
const COLUMNS = `e.id::text, e.clinical_record_id::text, e.patient_id, e.author_id,
  e.origin_student_habilitation_id, e.origin_subject_id, e.origin_group_id,
  e.content, e.status, e.version::text, e.created_at, e.updated_at`;

const DRAFT_NOT_FOUND = 'oral surgery draft was not found';
const PRACTICAL_KEYS = PRACTICAL_RUBRIC.map(({ key }) => key);
const PRACTICAL_SELECT = `p.revision::text, ${PRACTICAL_KEYS.map(key => `p.${key}`).join(', ')},
  p.total, p.outcome, p.reason, p.graded_by, p.teacher_habilitation_id::text, p.graded_at`;

type PracticalRow = Record<PracticalItemKey, number> & {
  revision: string; total: number; outcome: PracticalOutcome; reason: string | null;
  graded_by: string; teacher_habilitation_id: string; graded_at: Date | string;
};

function practicalItems(row: PracticalRow): PracticalItems {
  return Object.fromEntries(PRACTICAL_KEYS.map(key => [key, row[key]])) as PracticalItems;
}

function practicalRevision(row: PracticalRow): PracticalRevision {
  return {
    revision: row.revision, items: practicalItems(row), total: row.total, outcome: row.outcome, reason: row.reason,
    graded_by: row.graded_by, teacher_habilitation_id: row.teacher_habilitation_id,
    graded_at: new Date(row.graded_at).toISOString(),
  };
}

// Bound role prevents a secondary profile from broadening the selected role's access.
export const READ_ACCESS = `($3 = 'admin' OR ($3 = 'estudiante' AND e.author_id = $2 AND EXISTS (
  SELECT 1 FROM students s JOIN student_academic_habilitations sp ON sp.student_id = s.id
  JOIN patient_assignments a ON a.student_habilitation_id = sp.id AND a.subject_id = sp.subject_id
  WHERE s.user_id = $2 AND sp.subject_id = e.origin_subject_id
    AND sp.academic_group_id = e.origin_group_id AND sp.revoked_at IS NULL
    AND a.patient_id = e.patient_id AND a.ended_at IS NULL
)) OR ($3 = 'teacher' AND EXISTS (
  SELECT 1 FROM teachers t JOIN teacher_academic_habilitations th ON th.teacher_id = t.id
  WHERE t.user_id = $2 AND th.subject_id = e.origin_subject_id
    AND th.academic_group_id = e.origin_group_id AND th.revoked_at IS NULL
)))`;

export class PgOralSurgeryDraftRepository implements DraftRepositoryPort {
  constructor(private readonly unitOfWork: UnitOfWorkPort, private readonly pool: Pool) {}

  private student(actor: DraftActor): void {
    if (actor.role !== 'estudiante') throw new ForbiddenError('student author role required');
  }

  // Same order as assignment/revocation: student period -> patient -> assignment -> draft.
  // Locks keep authorization true through commit; a new valid period restores access.
  private async authorizeWrite(db: Queryable, input: Omit<DraftInput, 'content'>, actor: DraftActor): Promise<string> {
    const students = await db.query<{ id: string }>('SELECT id FROM students WHERE user_id = $1 FOR KEY SHARE', [actor.id]);
    if (!students.rows.length) throw new ForbiddenError('an active enabled student context is required');
    const periods = await db.query<{ id: string }>(
      `SELECT h.id FROM student_academic_habilitations h
       JOIN oral_surgery_subjects link ON link.subject_id = h.subject_id
       JOIN careers c ON c.id = link.career_id AND c.code = 'odontology'
       WHERE h.student_id = $1 AND h.subject_id = $2 AND h.academic_group_id = $3
         AND h.revoked_at IS NULL ORDER BY h.id FOR UPDATE OF h`,
      [students.rows[0].id, input.subjectId, input.groupId],
    );
    if (!periods.rows.length) throw new ForbiddenError('an active enabled student context is required');
    const patients = await db.query<{ id: string }>('SELECT id FROM patients WHERE id = $1 FOR UPDATE', [input.patientId]);
    if (!patients.rows.length) throw new NotFoundError('patient was not found');
    const assignments = await db.query<{ id: string; student_habilitation_id: string }>(
      `SELECT a.id::text, a.student_habilitation_id FROM patient_assignments a
       WHERE a.patient_id = $1 AND a.student_habilitation_id = ANY($2::uuid[])
         AND a.subject_id = $3 AND a.ended_at IS NULL ORDER BY a.id FOR UPDATE OF a`,
      [input.patientId, periods.rows.map(row => row.id), input.subjectId],
    );
    const assignment = assignments.rows.find(row => periods.rows.some(period => period.id === row.student_habilitation_id));
    if (!assignment) throw new NotFoundError('patient was not found');
    return assignment.student_habilitation_id;
  }

  // Callers hold the draft row lock, which closure also takes, so this check cannot race a close.
  private async assertOpen(db: Queryable, draftId: string): Promise<void> {
    const closed = await db.query('SELECT 1 FROM oral_surgery_operative_reports WHERE draft_id = $1 AND status = \'closed\'', [draftId]);
    if (closed.rows.length) throw new ConflictError('closed oral surgery encounter is immutable');
  }

  private async currentAuthorization(db: Queryable, draftId: string, version: string): Promise<string> {
    const result = await db.query<{ id: string }>(
      `SELECT id::text FROM oral_surgery_authorizations
       WHERE draft_id = $1 AND draft_version = $2 ORDER BY id DESC LIMIT 1 FOR KEY SHARE`, [draftId, version],
    );
    if (!result.rows.length) throw new ConflictError('current instructor authorization is required');
    return result.rows[0].id;
  }

  async createOperativeReport(id: string, draftVersion: string, content: OperativeContent, actor: DraftActor) {
    this.student(actor);
    return this.unitOfWork.withTransaction(async db => {
      const hint = (await db.query<DraftRow>(
        `SELECT ${COLUMNS} FROM oral_surgery_drafts e WHERE e.id = $1 AND e.author_id = $2`, [id, actor.id],
      )).rows[0];
      if (!hint) throw new NotFoundError('oral surgery draft was not found');
      try {
        await this.authorizeWrite(db, { patientId: hint.patient_id, subjectId: hint.origin_subject_id, groupId: hint.origin_group_id }, actor);
      } catch (error) {
        if (error instanceof ForbiddenError || error instanceof NotFoundError) throw new NotFoundError('oral surgery draft was not found');
        throw error;
      }
      const draft = (await db.query<{ version: string }>(
        'SELECT version::text FROM oral_surgery_drafts WHERE id = $1 FOR UPDATE', [id],
      )).rows[0];
      if (!draft || draft.version !== draftVersion) throw new ConflictError('draft version changed; reload before saving');
      const existing = await db.query('SELECT 1 FROM oral_surgery_operative_reports WHERE draft_id = $1 FOR UPDATE', [id]);
      if (existing.rows.length) throw new ConflictError('operative report already exists; reload before saving');
      const authorizationId = await this.currentAuthorization(db, id, draftVersion);
      const result = await db.query<OperativeReport>(
        `INSERT INTO oral_surgery_operative_reports AS r (draft_id, draft_version, authorization_id, content, created_by)
         VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING ${REPORT_COLUMNS}`,
        [id, draftVersion, authorizationId, JSON.stringify(content), actor.id],
      );
      return result.rows[0];
    });
  }

  async editOperativeReport(id: string, version: string, draftVersion: string, content: OperativeContent, actor: DraftActor) {
    this.student(actor);
    return this.unitOfWork.withTransaction(async db => {
      const hint = (await db.query<DraftRow>(
        `SELECT ${COLUMNS} FROM oral_surgery_drafts e WHERE e.id = $1 AND e.author_id = $2`, [id, actor.id],
      )).rows[0];
      if (!hint) throw new NotFoundError('oral surgery draft was not found');
      try {
        await this.authorizeWrite(db, { patientId: hint.patient_id, subjectId: hint.origin_subject_id, groupId: hint.origin_group_id }, actor);
      } catch (error) {
        if (error instanceof ForbiddenError || error instanceof NotFoundError) throw new NotFoundError('oral surgery draft was not found');
        throw error;
      }
      const draft = (await db.query<{ version: string }>(
        'SELECT version::text FROM oral_surgery_drafts WHERE id = $1 FOR UPDATE', [id],
      )).rows[0];
      if (!draft || draft.version !== draftVersion) throw new ConflictError('draft version changed; reload before saving');
      const report = (await db.query<{ version: string; status: string }>(
        'SELECT version::text, status FROM oral_surgery_operative_reports WHERE draft_id = $1 FOR UPDATE', [id],
      )).rows[0];
      if (!report || report.version !== version || report.status !== 'draft') throw new ConflictError('operative report changed or is closed; reload before saving');
      const authorizationId = await this.currentAuthorization(db, id, draftVersion);
      const result = await db.query<OperativeReport>(
        `UPDATE oral_surgery_operative_reports AS r SET content = $3::jsonb, draft_version = $4,
           authorization_id = $5, version = version + 1, updated_at = clock_timestamp()
         WHERE r.draft_id = $1 AND r.version = $2 AND r.status = 'draft' RETURNING ${REPORT_COLUMNS}`,
        [id, version, JSON.stringify(content), draftVersion, authorizationId],
      );
      if (!result.rows.length) throw new ConflictError('operative report changed or is closed; reload before saving');
      return result.rows[0];
    });
  }

  async getOperativeReport(id: string, actor: DraftActor) {
    const result = await this.pool.query<OperativeReport>(
      `SELECT ${REPORT_COLUMNS} FROM oral_surgery_operative_reports r
       JOIN oral_surgery_drafts e ON e.id = r.draft_id
       WHERE e.id = $1 AND ${READ_ACCESS}`,
      [id, actor.id, actor.role],
    );
    if (!result.rows.length) throw new NotFoundError('oral surgery operative report was not found');
    return result.rows[0];
  }

  async closeOperativeReport(id: string, version: string, draftVersion: string, actor: DraftActor) {
    if (actor.role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
    return this.unitOfWork.withTransaction(async db => {
      const hint = (await db.query<DraftRow>(`SELECT ${COLUMNS} FROM oral_surgery_drafts e WHERE e.id = $1`, [id])).rows[0];
      if (!hint) throw new NotFoundError('oral surgery operative report was not found');
      const periods = await db.query<{ id: string }>(
        `SELECT th.id FROM teacher_academic_habilitations th JOIN teachers t ON t.id = th.teacher_id
         WHERE t.user_id = $1 AND th.subject_id = $2 AND th.academic_group_id = $3
           AND th.revoked_at IS NULL ORDER BY th.id FOR UPDATE OF th`,
        [actor.id, hint.origin_subject_id, hint.origin_group_id],
      );
      if (!periods.rows.length) throw new NotFoundError('oral surgery operative report was not found');
      const draft = (await db.query<{ version: string }>(
        'SELECT version::text FROM oral_surgery_drafts WHERE id = $1 FOR UPDATE', [id],
      )).rows[0];
      if (!draft || draft.version !== draftVersion) throw new ConflictError('draft version changed; reload before saving');
      const report = (await db.query<{ version: string; status: string; draft_version: string; authorization_id: string }>(
        'SELECT version::text, status, draft_version::text, authorization_id::text FROM oral_surgery_operative_reports WHERE draft_id = $1 FOR UPDATE', [id],
      )).rows[0];
      if (!report) throw new NotFoundError('oral surgery operative report was not found');
      if (report.version !== version || report.status !== 'draft') throw new ConflictError('operative report changed or is closed; reload before saving');
      if (report.draft_version !== draftVersion) {
        throw new ConflictError('operative report does not match current clinical version; save it before closing');
      }
      const binding = await db.query(
        `SELECT 1 FROM oral_surgery_authorizations
         WHERE id = $1 AND draft_id = $2 AND draft_version = $3 FOR KEY SHARE`,
        [report.authorization_id, id, draftVersion],
      );
      if (!binding.rows.length) {
        throw new ConflictError('operative report does not match current clinical version; save it before closing');
      }
      const result = await db.query<OperativeReport>(
        `UPDATE oral_surgery_operative_reports AS r SET status = 'closed', closed_by = $3,
           closed_at = clock_timestamp(), teacher_habilitation_id = $4, version = version + 1,
           updated_at = clock_timestamp()
         WHERE r.draft_id = $1 AND r.version = $2 AND r.status = 'draft' RETURNING ${REPORT_COLUMNS}`,
        [id, version, actor.id, periods.rows[0].id],
      );
      if (!result.rows.length) throw new ConflictError('operative report changed or is closed; reload before saving');
      return result.rows[0];
    });
  }

  // Grading and correction share one lock order: teacher period -> draft -> closed report -> latest revision.
  private async lockPractical(db: Queryable, id: string, actor: DraftActor): Promise<{ periodId: string; latest: string | null }> {
    const hint = (await db.query<{ origin_subject_id: string; origin_group_id: string }>(
      'SELECT e.origin_subject_id, e.origin_group_id FROM oral_surgery_drafts e WHERE e.id = $1', [id],
    )).rows[0];
    if (!hint) throw new NotFoundError(DRAFT_NOT_FOUND);
    const periods = await db.query<{ id: string }>(
      `SELECT th.id FROM teacher_academic_habilitations th JOIN teachers t ON t.id = th.teacher_id
       WHERE t.user_id = $1 AND th.subject_id = $2 AND th.academic_group_id = $3
         AND th.revoked_at IS NULL ORDER BY th.id FOR UPDATE OF th`,
      [actor.id, hint.origin_subject_id, hint.origin_group_id],
    );
    if (!periods.rows.length) throw new NotFoundError(DRAFT_NOT_FOUND);
    await db.query('SELECT id::text FROM oral_surgery_drafts WHERE id = $1 FOR UPDATE', [id]);
    const report = (await db.query<{ status: string }>(
      'SELECT status FROM oral_surgery_operative_reports WHERE draft_id = $1 FOR SHARE', [id],
    )).rows[0];
    if (report?.status !== 'closed') throw new ConflictError('operative report must be closed before practical evaluation');
    const latest = (await db.query<{ revision: string }>(
      'SELECT revision::text FROM oral_surgery_practical_evaluations WHERE draft_id = $1 ORDER BY revision DESC LIMIT 1 FOR UPDATE', [id],
    )).rows[0];
    return { periodId: periods.rows[0].id, latest: latest?.revision ?? null };
  }

  private async insertPractical(db: Queryable, id: string, revision: string, reason: string | null,
    items: PracticalItems, actor: DraftActor, periodId: string): Promise<PracticalRevision> {
    const total = practicalTotal(items);
    const result = await db.query<PracticalRow>(
      `INSERT INTO oral_surgery_practical_evaluations AS p
       (draft_id, revision, ${PRACTICAL_KEYS.join(', ')}, total, outcome, reason, graded_by, teacher_habilitation_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
       RETURNING ${PRACTICAL_SELECT}`,
      [id, revision, ...PRACTICAL_KEYS.map(key => items[key]), total, practicalOutcome(total), reason, actor.id, periodId],
    );
    return practicalRevision(result.rows[0]);
  }

  async gradePracticalEvaluation(id: string, items: PracticalItems, actor: DraftActor): Promise<PracticalRevision> {
    if (actor.role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
    return this.unitOfWork.withTransaction(async db => {
      const locked = await this.lockPractical(db, id, actor);
      if (locked.latest !== null) throw new ConflictError('practical evaluation already exists; reload before grading');
      return this.insertPractical(db, id, '1', null, items, actor, locked.periodId);
    });
  }

  async correctPracticalEvaluation(id: string, expectedRevision: string, reason: string, items: PracticalItems,
    actor: DraftActor): Promise<PracticalRevision> {
    if (actor.role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
    return this.unitOfWork.withTransaction(async db => {
      const locked = await this.lockPractical(db, id, actor);
      if (locked.latest !== expectedRevision) throw new ConflictError('practical evaluation changed; reload before correcting');
      return this.insertPractical(db, id, (BigInt(expectedRevision) + 1n).toString(), reason, items, actor, locked.periodId);
    });
  }

  async getPracticalEvaluation(id: string, actor: DraftActor): Promise<PracticalStudentView | PracticalInstructorView> {
    // One statement keeps access, current grade and history in the same MVCC snapshot.
    const result = await this.pool.query<PracticalRow & { draft_id: string; evaluation_id: string | null }>(
      `SELECT e.id::text AS draft_id, p.id::text AS evaluation_id, ${PRACTICAL_SELECT}
       FROM oral_surgery_drafts e
       LEFT JOIN oral_surgery_practical_evaluations p ON p.draft_id = e.id
       WHERE e.id = $1 AND ${READ_ACCESS}
       ORDER BY p.revision`,
      [id, actor.id, actor.role],
    );
    if (!result.rows.length) throw new NotFoundError(DRAFT_NOT_FOUND);
    const revisions = result.rows.filter(row => row.evaluation_id !== null);
    if (!revisions.length) throw new NotFoundError('oral surgery practical evaluation was not found');
    if (actor.role === 'estudiante') {
      const { items, total, outcome, graded_at } = practicalRevision(revisions[revisions.length - 1]);
      return { current: { items, total, outcome, graded_at } };
    }
    const history = revisions.map(practicalRevision);
    return { current: history[history.length - 1], history };
  }

  async create(input: DraftInput, actor: DraftActor): Promise<DraftRow> {
    this.student(actor);
    return this.unitOfWork.withTransaction(async db => {
      const period = await this.authorizeWrite(db, input, actor);
      // Reuse the same one-per-patient shared umbrella, never an Odontology copy.
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO clinical_records (patient_id, created_by) VALUES ($1, $2)
         ON CONFLICT (patient_id) DO NOTHING RETURNING id::text`, [input.patientId, actor.id],
      );
      const history = inserted.rows[0] ?? (await db.query<{ id: string }>(
        'SELECT id::text FROM clinical_records WHERE patient_id = $1', [input.patientId],
      )).rows[0];
      if (!history) throw new Error('clinical history was not available after atomic create/reuse');
      const result = await db.query<DraftRow>(
        `INSERT INTO oral_surgery_drafts AS e
         (clinical_record_id, patient_id, author_id, origin_student_habilitation_id, origin_subject_id, origin_group_id, content)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING ${COLUMNS}`,
        [history.id, input.patientId, actor.id, period, input.subjectId, input.groupId, JSON.stringify(input.content)],
      );
      return result.rows[0];
    });
  }

  async get(id: string, actor: DraftActor): Promise<DraftRow> {
    const result = await this.pool.query<DraftRow>(
      `SELECT ${COLUMNS} FROM oral_surgery_drafts e WHERE e.id = $1 AND ${READ_ACCESS}`, [id, actor.id, actor.role],
    );
    if (!result.rows.length) throw new NotFoundError('oral surgery draft was not found');
    return result.rows[0];
  }

  async list(filter: DraftFilter, actor: DraftActor): Promise<DraftRow[]> {
    const result = await this.pool.query<DraftRow>(
      `SELECT ${COLUMNS} FROM oral_surgery_drafts e WHERE ($1::uuid IS NULL OR e.patient_id = $1)
         AND ${READ_ACCESS} AND ($4::uuid IS NULL OR e.origin_subject_id = $4)
         AND ($5::uuid IS NULL OR e.origin_group_id = $5)
         AND ($8::date IS NULL OR e.created_at >= ($8::date::timestamp AT TIME ZONE 'UTC'))
         AND ($9::date IS NULL OR e.created_at < (($9::date + 1)::timestamp AT TIME ZONE 'UTC'))
       ORDER BY e.id DESC LIMIT $6 OFFSET $7`,
      [filter.patientId ?? null, actor.id, actor.role, filter.subjectId ?? null, filter.groupId ?? null,
        filter.limit, filter.offset, filter.dateFrom ?? null, filter.dateTo ?? null],
    );
    return result.rows;
  }

  async authorizeSurgery(id: string, version: string, consentId: string, actor: DraftActor): Promise<SurgeryAuthorization> {
    if (actor.role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
    return this.unitOfWork.withTransaction(async db => {
      const hint = (await db.query<DraftRow>(
        `SELECT ${COLUMNS} FROM oral_surgery_drafts e WHERE e.id = $1`, [id],
      )).rows[0];
      if (!hint) throw new NotFoundError('oral surgery draft was not found');
      // Teacher revocation and authorization serialize on the same period before the draft.
      const periods = await db.query<{ id: string }>(
        `SELECT th.id FROM teacher_academic_habilitations th JOIN teachers t ON t.id = th.teacher_id
         WHERE t.user_id = $1 AND th.subject_id = $2 AND th.academic_group_id = $3
           AND th.revoked_at IS NULL ORDER BY th.id FOR UPDATE OF th`,
        [actor.id, hint.origin_subject_id, hint.origin_group_id],
      );
      if (!periods.rows.length) throw new NotFoundError('oral surgery draft was not found');
      const draft = (await db.query<{ version: string; plan_revision: string; content: DraftContent }>(
        'SELECT version::text, plan_revision::text, content FROM oral_surgery_drafts WHERE id = $1 FOR UPDATE', [id],
      )).rows[0];
      if (!draft || draft.version !== version) throw new ConflictError('draft version changed; reload before saving');
      await this.assertOpen(db, id);
      const consent = await db.query<{ id: string }>(
        `SELECT id::text FROM oral_surgery_consent_declarations
         WHERE id = $1 AND draft_id = $2 AND plan_revision = $3 FOR KEY SHARE`, [consentId, id, draft.plan_revision],
      );
      if (!consent.rows.length) throw new ConflictError('current signed paper consent declaration is required');
      return (await db.query<SurgeryAuthorization>(
        `INSERT INTO oral_surgery_authorizations
         (draft_id, draft_version, consent_declaration_id, reviewed_content, authorized_by, teacher_habilitation_id)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6)
         RETURNING id::text, draft_id::text, draft_version::text, consent_declaration_id::text,
                   reviewed_content, authorized_by, teacher_habilitation_id, authorized_at`,
        [id, version, consentId, JSON.stringify(draft.content), actor.id, periods.rows[0].id],
      )).rows[0];
    });
  }

  async authorizationHistory(id: string, actor: DraftActor): Promise<AuthorizationHistory> {
    const result = await this.pool.query<AuthorizationHistory>(
      `SELECT e.version::text AS draft_version,
         (SELECT a.id::text FROM oral_surgery_authorizations a
          WHERE a.draft_id = e.id AND a.draft_version = e.version ORDER BY a.id DESC LIMIT 1) AS current_authorization_id,
         COALESCE((SELECT jsonb_agg(jsonb_build_object(
           'id', a.id::text, 'draft_id', a.draft_id::text, 'draft_version', a.draft_version::text,
           'consent_declaration_id', a.consent_declaration_id::text, 'reviewed_content', a.reviewed_content,
           'authorized_by', a.authorized_by, 'teacher_habilitation_id', a.teacher_habilitation_id,
           'authorized_at', a.authorized_at) ORDER BY a.id)
          FROM oral_surgery_authorizations a WHERE a.draft_id = e.id), '[]'::jsonb) AS authorizations
       FROM oral_surgery_drafts e WHERE e.id = $1 AND ${READ_ACCESS}`, [id, actor.id, actor.role],
    );
    if (!result.rows.length) throw new NotFoundError('oral surgery draft was not found');
    const history = result.rows[0];
    history.authorizations = history.authorizations.map(row => ({
      ...row, authorized_at: new Date(row.authorized_at).toISOString(),
    }));
    return history;
  }

  async declareConsent(id: string, version: string, actor: DraftActor): Promise<ConsentDeclaration> {
    this.student(actor);
    return this.unitOfWork.withTransaction(async db => {
      const hint = (await db.query<DraftRow>(
        `SELECT ${COLUMNS} FROM oral_surgery_drafts e WHERE e.id = $1 AND e.author_id = $2`, [id, actor.id],
      )).rows[0];
      if (!hint) throw new NotFoundError('oral surgery draft was not found');
      try {
        await this.authorizeWrite(db, { patientId: hint.patient_id, subjectId: hint.origin_subject_id, groupId: hint.origin_group_id }, actor);
      } catch (error) {
        if (error instanceof ForbiddenError || error instanceof NotFoundError) throw new NotFoundError('oral surgery draft was not found');
        throw error;
      }
      const draft = (await db.query<{ version: string; plan_revision: string; content: DraftContent }>(
        'SELECT version::text, plan_revision::text, content FROM oral_surgery_drafts WHERE id = $1 FOR UPDATE', [id],
      )).rows[0];
      if (!draft || draft.version !== version) throw new ConflictError('draft version changed; reload before saving');
      await this.assertOpen(db, id);
      return (await db.query<ConsentDeclaration>(
        `INSERT INTO oral_surgery_consent_declarations
         (draft_id, draft_version, plan_revision, treatment_plan, declared_by)
         VALUES ($1, $2, $3, $4::jsonb, $5)
         RETURNING id::text, draft_id::text, draft_version::text, plan_revision::text,
                   treatment_plan, declared_by, declared_at`,
        [id, version, draft.plan_revision, JSON.stringify(draft.content.treatment_plan ?? null), actor.id],
      )).rows[0];
    });
  }

  async saveConsentAttachment(id: string, declarationId: string, pdf: Buffer, actor: DraftActor): Promise<void> {
    this.student(actor);
    await this.unitOfWork.withTransaction(async db => {
      const hint = (await db.query<Pick<DraftRow, 'patient_id' | 'origin_subject_id' | 'origin_group_id'>>(
        `SELECT e.patient_id, e.origin_subject_id, e.origin_group_id
         FROM oral_surgery_drafts e JOIN users u ON u.id = e.author_id
         WHERE e.id = $1 AND u.id = $2 AND u.role = 'estudiante' FOR SHARE OF u`, [id, actor.id],
      )).rows[0];
      if (!hint) throw new NotFoundError(DRAFT_NOT_FOUND);
      try {
        await this.authorizeWrite(db, { patientId: hint.patient_id, subjectId: hint.origin_subject_id, groupId: hint.origin_group_id }, actor);
      } catch (error) {
        if (error instanceof ForbiddenError || error instanceof NotFoundError) throw new NotFoundError(DRAFT_NOT_FOUND);
        throw error;
      }
      // Use the same draft row lock as plan edits and teacher closure.
      const draft = (await db.query<{ plan_revision: string }>(
        'SELECT plan_revision::text FROM oral_surgery_drafts WHERE id = $1 FOR UPDATE', [id],
      )).rows[0];
      if (!draft) throw new NotFoundError(DRAFT_NOT_FOUND);
      await this.assertOpen(db, id);
      const declaration = (await db.query<{ plan_revision: string }>(
        'SELECT plan_revision::text FROM oral_surgery_consent_declarations WHERE draft_id = $1 AND id = $2', [id, declarationId],
      )).rows[0];
      if (!declaration) throw new NotFoundError('consent declaration was not found');
      if (declaration.plan_revision !== draft.plan_revision) throw new ConflictError('consent declaration is not for the current plan');
      const inserted = await db.query(
        `INSERT INTO oral_surgery_consent_attachments (consent_declaration_id, pdf, uploaded_by)
         VALUES ($1, $2, $3) ON CONFLICT (consent_declaration_id) DO NOTHING RETURNING consent_declaration_id`,
        [declarationId, pdf, actor.id],
      );
      if (!inserted.rows.length) throw new ConflictError('consent attachment already exists');
    });
  }

  async getConsentAttachment(id: string, declarationId: string, actor: DraftActor): Promise<Buffer> {
    const result = await this.pool.query<{ pdf: Buffer }>(
      `SELECT a.pdf FROM oral_surgery_drafts e
       JOIN oral_surgery_consent_declarations d ON d.draft_id = e.id
       JOIN oral_surgery_consent_attachments a ON a.consent_declaration_id = d.id
       JOIN users u ON u.id = $2 AND u.role = $3
       WHERE e.id = $1 AND d.id = $4 AND $3 IN ('estudiante', 'teacher') AND ${READ_ACCESS}`,
      [id, actor.id, actor.role, declarationId],
    );
    if (!result.rows[0]) throw new NotFoundError('consent attachment was not found');
    return result.rows[0].pdf;
  }

  async consentHistory(id: string, actor: DraftActor): Promise<ConsentHistory> {
    // One statement keeps access, current plan and history in the same MVCC snapshot.
    const result = await this.pool.query<ConsentHistory>(
      `SELECT e.version::text AS draft_version, e.plan_revision::text,
         (SELECT d.id::text FROM oral_surgery_consent_declarations d
          WHERE d.draft_id = e.id AND d.plan_revision = e.plan_revision ORDER BY d.id DESC LIMIT 1) AS current_declaration_id,
         COALESCE((SELECT jsonb_agg(jsonb_build_object(
           'id', d.id::text, 'draft_id', d.draft_id::text, 'draft_version', d.draft_version::text,
           'plan_revision', d.plan_revision::text, 'treatment_plan', d.treatment_plan,
           'declared_by', d.declared_by, 'declared_at', d.declared_at) ORDER BY d.id)
          FROM oral_surgery_consent_declarations d WHERE d.draft_id = e.id), '[]'::jsonb) AS declarations
       FROM oral_surgery_drafts e WHERE e.id = $1 AND ${READ_ACCESS}`, [id, actor.id, actor.role],
    );
    if (!result.rows.length) throw new NotFoundError('oral surgery draft was not found');
    const history = result.rows[0];
    history.declarations = history.declarations.map(row => ({
      ...row, declared_at: new Date(row.declared_at).toISOString(),
    }));
    return history;
  }

  async edit(id: string, version: string, content: DraftContent, actor: DraftActor): Promise<DraftRow> {
    this.student(actor);
    return this.unitOfWork.withTransaction(async db => {
      // An unauthorized or unknown ID has the same outward error, before any contextual write.
      const hint = (await db.query<DraftRow>(
        `SELECT ${COLUMNS} FROM oral_surgery_drafts e WHERE e.id = $1 AND e.author_id = $2`, [id, actor.id],
      )).rows[0];
      if (!hint) throw new NotFoundError('oral surgery draft was not found');
      try {
        await this.authorizeWrite(db, { patientId: hint.patient_id, subjectId: hint.origin_subject_id, groupId: hint.origin_group_id }, actor);
      } catch (error) {
        if (error instanceof ForbiddenError || error instanceof NotFoundError) throw new NotFoundError('oral surgery draft was not found');
        throw error;
      }
      const locked = (await db.query<{ version: string }>(
        'SELECT version::text FROM oral_surgery_drafts WHERE id = $1 FOR UPDATE', [id],
      )).rows[0];
      if (!locked || locked.version !== version) throw new ConflictError('draft version changed; reload before saving');
      await this.assertOpen(db, id);
      const result = await db.query<DraftRow>(
        `UPDATE oral_surgery_drafts AS e SET content = $3::jsonb, version = version + 1,
           updated_at = clock_timestamp() WHERE e.id = $1 AND e.version = $2 AND e.author_id = $4
         RETURNING ${COLUMNS}`, [id, version, JSON.stringify(content), actor.id],
      );
      if (!result.rows.length) throw new ConflictError('draft version changed; reload before saving');
      return result.rows[0];
    });
  }
}
