import type { DraftActor } from './draft.ports.js';
import type { TreatmentContent } from '../domain/treatment-content.js';
import type { TreatmentAttendanceInput, TreatmentAttendanceRow } from '../domain/attendance.js';
import type { TreatmentDischargeInput } from '../domain/discharge.js';

export interface TreatmentReportRow {
  draft_id: string; content: TreatmentContent; version: string; status: 'draft' | 'closed';
  created_by: string; created_at: Date | string; updated_at: Date | string;
  closed_by: string | null; closed_at: Date | string | null; teacher_habilitation_id: string | null;
}

// One report per diagnostic draft, addressed by the draft id. Writes are author-only, closing is teacher-only.
export interface TreatmentDischargeRow extends TreatmentDischargeInput {
  draft_id: string; created_by: string; created_at: Date | string; teacher_habilitation_id: string;
}

export interface TreatmentAttendanceApprovalRow {
  approved_by: string; approved_at: Date | string; teacher_habilitation_id: string;
}

export interface TreatmentAttendanceApprovalResult extends TreatmentAttendanceApprovalRow {
  id: string; draft_id: string;
}

export interface TreatmentReportRepositoryPort {
  createTreatmentReport(draftId: string, content: TreatmentContent, actor: DraftActor): Promise<TreatmentReportRow>;
  editTreatmentReport(draftId: string, version: string, content: TreatmentContent, actor: DraftActor): Promise<TreatmentReportRow>;
  getTreatmentReport(draftId: string, actor: DraftActor): Promise<TreatmentReportRow>;
  closeTreatmentReport(draftId: string, version: string, draftVersion: string, actor: DraftActor): Promise<TreatmentReportRow>;
  listTreatmentAttendance(draftId: string, actor: DraftActor): Promise<(TreatmentAttendanceRow & { teacher_approval: TreatmentAttendanceApprovalRow | null })[]>;
  approveTreatmentAttendance(draftId: string, attendanceId: string, actor: DraftActor): Promise<TreatmentAttendanceApprovalResult>;
  registerTreatmentAttendance(draftId: string, input: TreatmentAttendanceInput, actor: DraftActor): Promise<TreatmentAttendanceRow>;
  getTreatmentDischarge(draftId: string, actor: DraftActor): Promise<TreatmentDischargeRow>;
  createTreatmentDischarge(draftId: string, input: TreatmentDischargeInput, actor: DraftActor): Promise<TreatmentDischargeRow>;
}
