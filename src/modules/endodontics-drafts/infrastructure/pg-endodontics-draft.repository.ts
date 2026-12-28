import type { Pool } from 'pg';
import { createHash } from 'node:crypto';
import type { Queryable, UnitOfWorkPort } from '../../shared/application/unit-of-work.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/domain/errors.js';
import type { DraftActor, DraftCreateResult, DraftFilter, DraftInput, DraftRepositoryPort, DraftRow } from '../application/draft.ports.js';
import type { TreatmentAttendanceApprovalResult, TreatmentDischargeRow, TreatmentReportRepositoryPort, TreatmentReportRow } from '../application/treatment-report.ports.js';
import type { TreatmentContent } from '../domain/treatment-content.js';
import type { TreatmentAttendanceInput, TreatmentAttendanceRow } from '../domain/attendance.js';
import type { TreatmentDischargeInput } from '../domain/discharge.js';
const COLUMNS = `e.id::text, e.clinical_record_id::text, e.patient_id, e.author_id, e.origin_student_habilitation_id, e.origin_subject_id, e.origin_group_id, e.content, e.status, e.version::text, e.created_at, e.updated_at`;
const REPORT_COLUMNS = `r.draft_id::text, r.content, r.version::text, r.status, r.created_by, r.created_at, r.updated_at, r.closed_by, r.closed_at, r.teacher_habilitation_id::text`;
const NOT_FOUND = 'endodontics draft was not found';
const REPORT_NOT_FOUND = 'endodontics treatment report was not found';
const REPORT_EXISTS = 'treatment report already exists; reload before saving';
const REPORT_CHANGED = 'treatment report changed or is closed; reload before saving';
const DRAFT_LOCKED = 'endodontics draft is locked by a closed treatment report';
const DRAFT_CHANGED = 'draft version changed; reload before saving';
const IDEMPOTENCY_CONFLICT = 'Idempotency-Key was already used with a different request';
function withAttendanceCount(row: TreatmentReportRow, count: number): TreatmentReportRow {
 return count > 0 ? { ...row, content: { ...row.content, session_count: count } } : row;
}
function canonical(value: unknown): unknown {
 if (Array.isArray(value)) return value.map(canonical);
 if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]));
 return value;
}
function fingerprint({ patientId, subjectId, groupId, content }: DraftInput): string {
 const request = canonical({ patientId: patientId.toLowerCase(), subjectId: subjectId.toLowerCase(), groupId: groupId.toLowerCase(), content });
 return createHash('sha256').update(JSON.stringify(request)).digest('hex');
}
export const ACCESS = `($3 = 'admin' OR ($3 = 'estudiante' AND e.author_id = $2 AND EXISTS (
 SELECT 1 FROM students s JOIN student_academic_habilitations h ON h.student_id=s.id
 JOIN patient_assignments a ON a.student_habilitation_id=h.id AND a.subject_id=h.subject_id
 WHERE s.user_id=$2 AND h.subject_id=e.origin_subject_id AND h.academic_group_id=e.origin_group_id
 AND h.revoked_at IS NULL AND a.patient_id=e.patient_id AND a.ended_at IS NULL)) OR ($3='teacher' AND EXISTS (
 SELECT 1 FROM teachers t JOIN teacher_academic_habilitations h ON h.teacher_id=t.id
 WHERE t.user_id=$2 AND h.subject_id=e.origin_subject_id AND h.academic_group_id=e.origin_group_id AND h.revoked_at IS NULL)))`;
export class PgEndodonticsDraftRepository implements DraftRepositoryPort, TreatmentReportRepositoryPort {
 constructor(private readonly uow: UnitOfWorkPort, private readonly pool: Pool) {}
 private student(actor: DraftActor) { if (actor.role !== 'estudiante') throw new ForbiddenError('student author role required'); }
 private async authorize(db: Queryable, input: { patientId: string; subjectId: string; groupId: string }, actor: DraftActor): Promise<string> {
  const student = (await db.query<{id:string}>('SELECT id FROM students WHERE user_id=$1 FOR KEY SHARE',[actor.id])).rows[0];
  if (!student) throw new ForbiddenError('an active enabled student context is required');
  const periods = await db.query<{id:string}>(`SELECT h.id FROM student_academic_habilitations h JOIN endodontics_subjects l ON l.subject_id=h.subject_id
   WHERE h.student_id=$1 AND h.subject_id=$2 AND h.academic_group_id=$3 AND h.revoked_at IS NULL ORDER BY h.id FOR UPDATE OF h`,[student.id,input.subjectId,input.groupId]);
  if (!periods.rows.length) throw new ForbiddenError('an active enabled student context is required');
  const patients = await db.query<{id:string}>('SELECT id FROM patients WHERE id=$1 FOR UPDATE',[input.patientId]);
  if (!patients.rows.length) throw new NotFoundError('patient was not found');
  const assignments = await db.query<{student_habilitation_id:string}>(`SELECT a.student_habilitation_id FROM patient_assignments a
   WHERE a.patient_id=$1 AND a.subject_id=$2 AND a.ended_at IS NULL AND a.student_habilitation_id=ANY($3::uuid[]) ORDER BY a.id FOR UPDATE OF a`,[input.patientId,input.subjectId,periods.rows.map(x=>x.id)]);
  const matched = assignments.rows.find(x=>periods.rows.some(p=>p.id===x.student_habilitation_id));
  if (!matched) throw new NotFoundError('patient was not found'); return matched.student_habilitation_id;
 }
 async create(input: DraftInput, actor: DraftActor, idempotencyKey?: string): Promise<DraftRow | DraftCreateResult> {
  this.student(actor); return this.uow.withTransaction(async db=>{
   const insertDraft = async (period: string) => {
    const inserted=await db.query<{id:string}>('INSERT INTO clinical_records(patient_id,created_by) VALUES($1,$2) ON CONFLICT(patient_id) DO NOTHING RETURNING id::text',[input.patientId,actor.id]);
    const history=inserted.rows[0]??(await db.query<{id:string}>('SELECT id::text FROM clinical_records WHERE patient_id=$1',[input.patientId])).rows[0];
    return db.query<DraftRow>(`INSERT INTO endodontics_drafts AS e (clinical_record_id,patient_id,author_id,origin_student_habilitation_id,origin_subject_id,origin_group_id,content)
     VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING ${COLUMNS}`,[history.id,input.patientId,actor.id,period,input.subjectId,input.groupId,JSON.stringify(input.content)]);
   };
   if (idempotencyKey === undefined) {
    const period=await this.authorize(db,input,actor);
    return (await insertDraft(period)).rows[0];
   }
   const key = idempotencyKey.toLowerCase();
   await db.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [actor.id.toLowerCase(), key]);
   const period=await this.authorize(db,input,actor);
   const existing = (await db.query<{ payload_hash: string; draft_id: string; active: boolean }>(
    `SELECT payload_hash, draft_id::text, expires_at > clock_timestamp() AS active FROM endodontics_draft_create_keys WHERE actor_id=$1 AND idempotency_key=$2::uuid FOR UPDATE`,
    [actor.id,key])).rows[0];
   const hash = fingerprint(input);
   if (existing?.active) {
    if (existing.payload_hash !== hash) throw new ConflictError(IDEMPOTENCY_CONFLICT);
    const replay = (await db.query<DraftRow>(`SELECT ${COLUMNS} FROM endodontics_drafts e WHERE e.id=$1`,[existing.draft_id])).rows[0];
    if (!replay) throw new NotFoundError(NOT_FOUND);
    return { draft: replay, replayed: true };
   }
   const result=await insertDraft(period);
   await db.query(`INSERT INTO endodontics_draft_create_keys (actor_id,idempotency_key,payload_hash,draft_id,expires_at)
    VALUES($1,$2::uuid,$3,$4,clock_timestamp() + interval '24 hours')
    ON CONFLICT(actor_id,idempotency_key) DO UPDATE SET payload_hash=EXCLUDED.payload_hash,draft_id=EXCLUDED.draft_id,expires_at=EXCLUDED.expires_at`,
    [actor.id,key,hash,result.rows[0].id]);
   return { draft: result.rows[0], replayed: false };
  });
 }
 async get(id:string,actor:DraftActor):Promise<DraftRow>{const r=await this.pool.query<DraftRow>(`SELECT ${COLUMNS} FROM endodontics_drafts e WHERE e.id=$1 AND ${ACCESS}`,[id,actor.id,actor.role]);if(!r.rows[0])throw new NotFoundError(NOT_FOUND);return r.rows[0];}
 async list(filter:DraftFilter,actor:DraftActor):Promise<DraftRow[]>{return (await this.pool.query<DraftRow>(`SELECT ${COLUMNS} FROM endodontics_drafts e WHERE ($1::uuid IS NULL OR patient_id=$1) AND ${ACCESS} ORDER BY e.id DESC LIMIT $4 OFFSET $5`,[filter.patientId??null,actor.id,actor.role,filter.limit,filter.offset])).rows;}
 async edit(id:string,version:string,content:DraftInput['content'],actor:DraftActor):Promise<DraftRow>{this.student(actor);return this.uow.withTransaction(async db=>{
  const hint=(await db.query<DraftRow>(`SELECT ${COLUMNS} FROM endodontics_drafts e WHERE id=$1 AND author_id=$2`,[id,actor.id])).rows[0];if(!hint)throw new NotFoundError(NOT_FOUND);
  try{await this.authorize(db,{patientId:hint.patient_id,subjectId:hint.origin_subject_id,groupId:hint.origin_group_id},actor);}catch(e){if(e instanceof ForbiddenError||e instanceof NotFoundError)throw new NotFoundError(NOT_FOUND);throw e;}
  // Draft row lock first; the closed-report check is a separate statement after it (see assertDraftOpen).
  const locked=(await db.query<{version:string}>('SELECT version::text FROM endodontics_drafts WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!locked)throw new ConflictError('draft version changed; reload before saving');await this.assertDraftOpen(db,id);if(locked.version!==version)throw new ConflictError('draft version changed; reload before saving');
  const r=await db.query<DraftRow>(`UPDATE endodontics_drafts e SET content=$3::jsonb,version=version+1,updated_at=clock_timestamp() WHERE id=$1 AND version=$2 AND author_id=$4 RETURNING ${COLUMNS}`,[id,version,JSON.stringify(content),actor.id]);if(!r.rows[0])throw new ConflictError('draft version changed; reload before saving');return r.rows[0];
 });}
 // One report per draft. Every write locks the same chain as draft writes: author or teacher context -> draft row -> report row.
 private async authorAccess(db: Queryable, hint: DraftRow, actor: DraftActor): Promise<void> {
  try { await this.authorize(db, { patientId: hint.patient_id, subjectId: hint.origin_subject_id, groupId: hint.origin_group_id }, actor); }
  catch (e) { if (e instanceof ForbiddenError || e instanceof NotFoundError) throw new NotFoundError(NOT_FOUND); throw e; }
 }
 private async lockDraft(db: Queryable, id: string): Promise<{ version: string }> {
  const locked = (await db.query<{ version: string }>('SELECT version::text FROM endodontics_drafts WHERE id=$1 FOR UPDATE', [id])).rows[0];
  if (!locked) throw new NotFoundError(NOT_FOUND);
  return locked;
 }
 // Must run after the draft row lock, as its own statement. A close holds that lock until it commits, and a new statement
 // takes a fresh snapshot that sees the commit. A combined lock+EXISTS query can read the pre-close snapshot while it waits
 // (READ COMMITTED), so it could miss the closure and let the draft trigger raise 23514.
 private async assertDraftOpen(db: Queryable, id: string): Promise<void> {
  const closed = await db.query('SELECT 1 FROM endodontics_treatment_reports WHERE draft_id=$1 AND status = \'closed\'', [id]);
  if (closed.rows.length) throw new ConflictError(DRAFT_LOCKED);
 }
 async createTreatmentReport(draftId: string, content: TreatmentContent, actor: DraftActor): Promise<TreatmentReportRow> {
  this.student(actor); return this.uow.withTransaction(async db => {
   const hint = (await db.query<DraftRow>(`SELECT ${COLUMNS} FROM endodontics_drafts e WHERE e.id=$1 AND e.author_id=$2`, [draftId, actor.id])).rows[0];
   if (!hint) throw new NotFoundError(NOT_FOUND);
   await this.authorAccess(db, hint, actor);
   await this.lockDraft(db, draftId);
   const existing = await db.query('SELECT 1 FROM endodontics_treatment_reports WHERE draft_id=$1 FOR UPDATE', [draftId]);
   if (existing.rows.length) throw new ConflictError(REPORT_EXISTS);
   const result = await db.query<TreatmentReportRow>(`INSERT INTO endodontics_treatment_reports AS r (draft_id, content, created_by) VALUES ($1, $2::jsonb, $3) RETURNING ${REPORT_COLUMNS}`, [draftId, JSON.stringify(content), actor.id]);
   return result.rows[0];
  });
 }
 async editTreatmentReport(draftId: string, version: string, content: TreatmentContent, actor: DraftActor): Promise<TreatmentReportRow> {
  this.student(actor); return this.uow.withTransaction(async db => {
   const hint = (await db.query<DraftRow>(`SELECT ${COLUMNS} FROM endodontics_drafts e WHERE e.id=$1 AND e.author_id=$2`, [draftId, actor.id])).rows[0];
   if (!hint) throw new NotFoundError(NOT_FOUND);
   await this.authorAccess(db, hint, actor);
   await this.lockDraft(db, draftId);
   const report = (await db.query<{ version: string; status: string; content: TreatmentContent }>('SELECT version::text, status, content FROM endodontics_treatment_reports WHERE draft_id=$1 FOR UPDATE', [draftId])).rows[0];
   if (!report) throw new NotFoundError(REPORT_NOT_FOUND);
   if (report.version !== version || report.status !== 'draft') throw new ConflictError(REPORT_CHANGED);
   const visits = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM endodontics_treatment_attendance WHERE draft_id=$1', [draftId]);
   const savedContent = { ...content };
   if (visits.rows[0].count > 0) {
    if (Object.hasOwn(report.content, 'session_count')) savedContent.session_count = report.content.session_count;
    else delete savedContent.session_count;
   }
   const result = await db.query<TreatmentReportRow>(`UPDATE endodontics_treatment_reports AS r SET content = $3::jsonb, version = version + 1, updated_at = clock_timestamp() WHERE r.draft_id = $1 AND r.version = $2 AND r.status = 'draft' RETURNING ${REPORT_COLUMNS}`, [draftId, version, JSON.stringify(savedContent)]);
   if (!result.rows.length) throw new ConflictError(REPORT_CHANGED);
   return withAttendanceCount(result.rows[0], visits.rows[0].count);
  });
 }
 async getTreatmentReport(draftId: string, actor: DraftActor): Promise<TreatmentReportRow> {
  const result = await this.pool.query<TreatmentReportRow & { attendance_count: number }>(`SELECT ${REPORT_COLUMNS},
   (SELECT count(*)::int FROM endodontics_treatment_attendance a WHERE a.draft_id=r.draft_id) AS attendance_count
   FROM endodontics_treatment_reports r JOIN endodontics_drafts e ON e.id = r.draft_id
   WHERE e.id = $1 AND ${ACCESS}`, [draftId, actor.id, actor.role]);
  if (!result.rows[0]) throw new NotFoundError(REPORT_NOT_FOUND);
  const { attendance_count: count, ...row } = result.rows[0];
  return withAttendanceCount(row, count);
 }
 async listTreatmentAttendance(draftId: string, actor: DraftActor): Promise<(TreatmentAttendanceRow & { teacher_approval: { approved_by: string; approved_at: Date | string; teacher_habilitation_id: string } | null })[]> {
  const result = await this.pool.query<TreatmentAttendanceRow & { attendance_id: string | null; teacher_approval: { approved_by: string; approved_at: Date | string; teacher_habilitation_id: string } | null }>(`SELECT a.id::text AS attendance_id,
   a.id::text, a.draft_id::text, a.session_date::text, a.interventions,
   CASE WHEN approval.attendance_id IS NULL THEN NULL ELSE jsonb_build_object(
    'approved_by', approval.approved_by, 'approved_at', approval.approved_at, 'teacher_habilitation_id', approval.teacher_habilitation_id::text) END AS teacher_approval
   FROM endodontics_treatment_reports r JOIN endodontics_drafts e ON e.id = r.draft_id
   LEFT JOIN endodontics_treatment_attendance a ON a.draft_id=r.draft_id
   LEFT JOIN endodontics_treatment_attendance_approvals approval ON approval.attendance_id=a.id
   WHERE e.id=$1 AND ${ACCESS} ORDER BY a.id`, [draftId, actor.id, actor.role]);
  if (!result.rows.length) throw new NotFoundError(REPORT_NOT_FOUND);
  if (result.rows[0].attendance_id === null) return [];
  return result.rows.map(({ attendance_id: _attendanceId, ...row }) => row);
 }
 async approveTreatmentAttendance(draftId: string, attendanceId: string, actor: DraftActor): Promise<TreatmentAttendanceApprovalResult> {
  if (actor.role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
  return this.uow.withTransaction(async db => {
   const hint = (await db.query<DraftRow>(`SELECT ${COLUMNS} FROM endodontics_drafts e WHERE e.id=$1`, [draftId])).rows[0];
   if (!hint) throw new NotFoundError(REPORT_NOT_FOUND);
   const periods = await db.query<{ id: string }>(`SELECT th.id::text FROM teacher_academic_habilitations th JOIN teachers t ON t.id=th.teacher_id
    WHERE t.user_id=$1 AND th.subject_id=$2 AND th.academic_group_id=$3 AND th.revoked_at IS NULL ORDER BY th.id FOR UPDATE OF th`,
    [actor.id, hint.origin_subject_id, hint.origin_group_id]);
   if (!periods.rows.length) throw new NotFoundError(REPORT_NOT_FOUND);
   await this.lockDraft(db, draftId);
   const report = (await db.query<{ status: string }>('SELECT status FROM endodontics_treatment_reports WHERE draft_id=$1 FOR UPDATE', [draftId])).rows[0];
   if (!report) throw new NotFoundError(REPORT_NOT_FOUND);
   if (report.status !== 'draft') throw new ConflictError(REPORT_CHANGED);
   const visit = (await db.query<{ id: string; draft_id: string }>(
    'SELECT id::text, draft_id::text FROM endodontics_treatment_attendance WHERE draft_id=$1 AND id=$2', [draftId, attendanceId])).rows[0];
   if (!visit) throw new NotFoundError(REPORT_NOT_FOUND);
   const existing = await db.query('SELECT attendance_id FROM endodontics_treatment_attendance_approvals WHERE attendance_id=$1 FOR UPDATE', [attendanceId]);
   if (existing.rows.length) throw new ConflictError('attendance already has teacher approval');
   try {
    const approved = await db.query<TreatmentAttendanceApprovalResult>(`INSERT INTO endodontics_treatment_attendance_approvals
     (attendance_id, draft_id, approved_by, teacher_habilitation_id) VALUES ($1, $2, $3, $4)
     RETURNING attendance_id::text AS id, draft_id::text, approved_by, approved_at, teacher_habilitation_id::text`,
     [attendanceId, draftId, actor.id, periods.rows[0].id]);
    return approved.rows[0];
   } catch (error) {
    if ((error as { code?: string }).code === '23505') throw new ConflictError('attendance already has teacher approval');
    throw error;
   }
  });
 }
 async getTreatmentDischarge(draftId: string, actor: DraftActor): Promise<TreatmentDischargeRow> {
  const result = await this.pool.query<TreatmentDischargeRow>(`SELECT d.draft_id::text, d.discharge_date::text, d.return_date::text,
   d.created_by, d.created_at, d.teacher_habilitation_id::text
   FROM endodontics_treatment_discharges d
   JOIN endodontics_treatment_reports r ON r.draft_id=d.draft_id
   JOIN endodontics_drafts e ON e.id=r.draft_id
   WHERE e.id=$1 AND ${ACCESS}`, [draftId, actor.id, actor.role]);
  if (!result.rows[0]) throw new NotFoundError('endodontics treatment discharge was not found');
  return result.rows[0];
 }
 async createTreatmentDischarge(draftId: string, input: TreatmentDischargeInput, actor: DraftActor): Promise<TreatmentDischargeRow> {
  if (actor.role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
  return this.uow.withTransaction(async db => {
   const hint = (await db.query<DraftRow>(`SELECT ${COLUMNS} FROM endodontics_drafts e WHERE e.id=$1`, [draftId])).rows[0];
   if (!hint) throw new NotFoundError(REPORT_NOT_FOUND);
   const periods = await db.query<{ id: string }>(`SELECT th.id::text FROM teacher_academic_habilitations th JOIN teachers t ON t.id=th.teacher_id
    WHERE t.user_id=$1 AND th.subject_id=$2 AND th.academic_group_id=$3 AND th.revoked_at IS NULL ORDER BY th.id FOR UPDATE OF th`,
    [actor.id, hint.origin_subject_id, hint.origin_group_id]);
   if (!periods.rows.length) throw new NotFoundError(REPORT_NOT_FOUND);
   await this.lockDraft(db, draftId);
   const report = (await db.query<{ status: string }>('SELECT status FROM endodontics_treatment_reports WHERE draft_id=$1 FOR UPDATE', [draftId])).rows[0];
   if (!report) throw new NotFoundError(REPORT_NOT_FOUND);
   if (report.status !== 'closed') throw new ConflictError('treatment report must be closed before discharge');
   const existing = await db.query('SELECT 1 FROM endodontics_treatment_discharges WHERE draft_id=$1 FOR UPDATE', [draftId]);
   if (existing.rows.length) throw new ConflictError('treatment discharge already exists; reload before saving');
   try {
    const created = await db.query<TreatmentDischargeRow>(`INSERT INTO endodontics_treatment_discharges
     (draft_id, discharge_date, return_date, created_by, teacher_habilitation_id)
     VALUES ($1, $2::date, $3::date, $4, $5)
     RETURNING draft_id::text, discharge_date::text, return_date::text, created_by, created_at, teacher_habilitation_id::text`,
     [draftId, input.discharge_date, input.return_date, actor.id, periods.rows[0].id]);
    return created.rows[0];
   } catch (error) {
    if ((error as { code?: string }).code === '23505') throw new ConflictError('treatment discharge already exists; reload before saving');
    throw error;
   }
  });
 }
 async registerTreatmentAttendance(draftId: string, input: TreatmentAttendanceInput, actor: DraftActor): Promise<TreatmentAttendanceRow> {
  this.student(actor);
  return this.uow.withTransaction(async db => {
   const hint = (await db.query<DraftRow>(`SELECT ${COLUMNS} FROM endodontics_drafts e WHERE e.id=$1 AND e.author_id=$2`, [draftId, actor.id])).rows[0];
   if (!hint) throw new NotFoundError(NOT_FOUND);
   await this.authorAccess(db, hint, actor);
   await this.lockDraft(db, draftId);
   const report = (await db.query<{ version: string; status: string }>('SELECT version::text, status FROM endodontics_treatment_reports WHERE draft_id=$1 FOR UPDATE', [draftId])).rows[0];
   if (!report) throw new NotFoundError(REPORT_NOT_FOUND);
   if (report.status !== 'draft') throw new ConflictError(REPORT_CHANGED);
   const inserted = await db.query<TreatmentAttendanceRow>(`INSERT INTO endodontics_treatment_attendance (draft_id, session_date, interventions) VALUES ($1, $2::date, $3::jsonb) RETURNING id::text, draft_id::text, session_date::text, interventions`, [draftId, input.session_date, JSON.stringify(input.interventions)]);
   const bumped = await db.query(`UPDATE endodontics_treatment_reports SET version=version+1, updated_at=clock_timestamp() WHERE draft_id=$1 AND version=$2 AND status='draft' RETURNING draft_id`, [draftId, report.version]);
   if (!bumped.rows.length) throw new ConflictError(REPORT_CHANGED);
   return inserted.rows[0];
  });
 }
 // Closing is a teacher action in the draft's own subject/group. Lock order matches draft writes: teacher period -> draft -> report.
 async closeTreatmentReport(draftId: string, version: string, draftVersion: string, actor: DraftActor): Promise<TreatmentReportRow> {
  if (actor.role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
  return this.uow.withTransaction(async db => {
   const hint = (await db.query<DraftRow>(`SELECT ${COLUMNS} FROM endodontics_drafts e WHERE e.id=$1`, [draftId])).rows[0];
   if (!hint) throw new NotFoundError(REPORT_NOT_FOUND);
   const periods = await db.query<{ id: string }>(`SELECT th.id::text FROM teacher_academic_habilitations th JOIN teachers t ON t.id=th.teacher_id WHERE t.user_id = $1 AND th.subject_id = $2 AND th.academic_group_id = $3 AND th.revoked_at IS NULL ORDER BY th.id FOR UPDATE OF th`, [actor.id, hint.origin_subject_id, hint.origin_group_id]);
   if (!periods.rows.length) throw new NotFoundError(REPORT_NOT_FOUND);
   const draft = await this.lockDraft(db, draftId);
   if (draft.version !== draftVersion) throw new ConflictError(DRAFT_CHANGED);
   const report = (await db.query<{ version: string; status: string }>('SELECT version::text, status FROM endodontics_treatment_reports WHERE draft_id=$1 FOR UPDATE', [draftId])).rows[0];
   if (!report) throw new NotFoundError(REPORT_NOT_FOUND);
   if (report.version !== version || report.status !== 'draft') throw new ConflictError(REPORT_CHANGED);
   const result = await db.query<TreatmentReportRow>(`UPDATE endodontics_treatment_reports AS r SET status = 'closed', closed_by = $3, closed_at = clock_timestamp(), teacher_habilitation_id = $4, version = version + 1, updated_at = clock_timestamp() WHERE r.draft_id = $1 AND r.version = $2 AND r.status = 'draft' RETURNING ${REPORT_COLUMNS}`, [draftId, version, actor.id, periods.rows[0].id]);
   if (!result.rows.length) throw new ConflictError(REPORT_CHANGED);
   const visits = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM endodontics_treatment_attendance WHERE draft_id=$1', [draftId]);
   return withAttendanceCount(result.rows[0], visits.rows[0].count);
  });
 }
}
