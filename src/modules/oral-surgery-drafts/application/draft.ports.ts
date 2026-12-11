import type { OperativeContent } from '../domain/operative-content.js';
import type { PracticalItems, PracticalOutcome } from '../domain/practical-evaluation.js';
import type { DraftContent } from '../domain/content.js';

export interface DraftActor { id: string; role: string }
export interface DraftInput { patientId: string; subjectId: string; groupId: string; content: DraftContent }
export interface DraftFilter { patientId?: string; subjectId?: string; groupId?: string; dateFrom?: string; dateTo?: string; limit: number; offset: number }
export interface DraftRow {
  id: string; clinical_record_id: string; patient_id: string; author_id: string;
  origin_student_habilitation_id: string; origin_subject_id: string; origin_group_id: string;
  content: DraftContent; status: 'draft'; version: string;
  created_at: Date | string; updated_at: Date | string;
}
export interface ConsentDeclaration {
  id: string; draft_id: string; draft_version: string; plan_revision: string;
  treatment_plan: unknown; declared_by: string; declared_at: Date | string;
}
export interface ConsentHistory {
  draft_version: string; plan_revision: string; current_declaration_id: string | null;
  declarations: ConsentDeclaration[];
}
export interface SurgeryAuthorization {
  id: string; draft_id: string; draft_version: string; consent_declaration_id: string;
  reviewed_content: DraftContent; authorized_by: string; teacher_habilitation_id: string;
  authorized_at: Date | string;
}
export interface AuthorizationHistory {
  draft_version: string; current_authorization_id: string | null;
  authorizations: SurgeryAuthorization[];
}
export interface OperativeReport {
  draft_id: string; draft_version: string; authorization_id: string;
  content: OperativeContent; version: string; status: 'draft' | 'closed';
  created_by: string; created_at: Date | string; updated_at: Date | string;
  closed_by: string | null; closed_at: Date | string | null; teacher_habilitation_id: string | null;
}
export interface PracticalRevision {
  revision: string; items: PracticalItems; total: number; outcome: PracticalOutcome;
  reason: string | null; graded_by: string; teacher_habilitation_id: string; graded_at: Date | string;
}
// Students see only the current grade; teachers and admins also see every revision.
export interface PracticalStudentView {
  current: { items: PracticalItems; total: number; outcome: PracticalOutcome; graded_at: Date | string };
}
export interface PracticalInstructorView {
  current: PracticalRevision; history: PracticalRevision[];
}
export interface DraftRepositoryPort {
  gradePracticalEvaluation(id: string, items: PracticalItems, actor: DraftActor): Promise<PracticalRevision>;
  correctPracticalEvaluation(id: string, expectedRevision: string, reason: string, items: PracticalItems, actor: DraftActor): Promise<PracticalRevision>;
  getPracticalEvaluation(id: string, actor: DraftActor): Promise<PracticalStudentView | PracticalInstructorView>;
  createOperativeReport(id: string, draftVersion: string, content: OperativeContent, actor: DraftActor): Promise<OperativeReport>;
  editOperativeReport(id: string, version: string, draftVersion: string, content: OperativeContent, actor: DraftActor): Promise<OperativeReport>;
  getOperativeReport(id: string, actor: DraftActor): Promise<OperativeReport>;
  closeOperativeReport(id: string, version: string, draftVersion: string, actor: DraftActor): Promise<OperativeReport>;
  authorizeSurgery(id: string, version: string, consentId: string, actor: DraftActor): Promise<SurgeryAuthorization>;
  authorizationHistory(id: string, actor: DraftActor): Promise<AuthorizationHistory>;
  declareConsent(id: string, version: string, actor: DraftActor): Promise<ConsentDeclaration>;
  consentHistory(id: string, actor: DraftActor): Promise<ConsentHistory>;
  saveConsentAttachment(id: string, declarationId: string, pdf: Buffer, actor: DraftActor): Promise<void>;
  getConsentAttachment(id: string, declarationId: string, actor: DraftActor): Promise<Buffer>;
  create(input: DraftInput, actor: DraftActor): Promise<DraftRow>;
  get(id: string, actor: DraftActor): Promise<DraftRow>;
  list(filter: DraftFilter, actor: DraftActor): Promise<DraftRow[]>;
  edit(id: string, version: string, content: DraftContent, actor: DraftActor): Promise<DraftRow>;
}
