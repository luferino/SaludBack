import { validateContent } from '../domain/content.js';
import { validateTreatmentContent } from '../domain/treatment-content.js';
import { validateAttendance } from '../domain/attendance.js';
import { validateTreatmentDischarge } from '../domain/discharge.js';
import type { DraftActor, DraftInput, DraftRepositoryPort } from './draft.ports.js';
import type { TreatmentAttendanceInput } from '../domain/attendance.js';
import type { TreatmentDischargeInput } from '../domain/discharge.js';
import type { TreatmentReportRepositoryPort } from './treatment-report.ports.js';

/** Transport-independent clinical actions; repositories retain transaction-sensitive authorization and workflow. */
export class EndodonticsDraftService {
  constructor(private readonly repository: DraftRepositoryPort & TreatmentReportRepositoryPort) {}

  create(patientId: string, subjectId: string, groupId: string, content: unknown, actor: DraftActor, idempotencyKey?: string) {
    const input: DraftInput = { patientId, subjectId, groupId, content: validateContent(content) };
    return this.repository.create(input, actor, idempotencyKey);
  }

  list(actor: DraftActor) { return this.repository.list({ limit: 50, offset: 0 }, actor); }
  get(id: string, actor: DraftActor) { return this.repository.get(id, actor); }
  edit(id: string, version: string, content: unknown, actor: DraftActor) {
    return this.repository.edit(id, version, validateContent(content), actor);
  }

  createTreatmentReport(id: string, content: unknown, actor: DraftActor) {
    return this.repository.createTreatmentReport(id, validateTreatmentContent(content), actor);
  }
  editTreatmentReport(id: string, version: string, content: unknown, actor: DraftActor) {
    return this.repository.editTreatmentReport(id, version, validateTreatmentContent(content), actor);
  }
  getTreatmentReport(id: string, actor: DraftActor) { return this.repository.getTreatmentReport(id, actor); }
  closeTreatmentReport(id: string, version: string, draftVersion: string, actor: DraftActor) {
    return this.repository.closeTreatmentReport(id, version, draftVersion, actor);
  }

  listTreatmentAttendance(id: string, actor: DraftActor) { return this.repository.listTreatmentAttendance(id, actor); }
  registerTreatmentAttendance(id: string, input: unknown, actor: DraftActor) {
    const attendance: TreatmentAttendanceInput = validateAttendance(input);
    return this.repository.registerTreatmentAttendance(id, attendance, actor);
  }
  approveTreatmentAttendance(id: string, attendanceId: string, actor: DraftActor) {
    return this.repository.approveTreatmentAttendance(id, attendanceId, actor);
  }

  getTreatmentDischarge(id: string, actor: DraftActor) { return this.repository.getTreatmentDischarge(id, actor); }
  createTreatmentDischarge(id: string, input: unknown, actor: DraftActor) {
    const discharge: TreatmentDischargeInput = validateTreatmentDischarge(input);
    return this.repository.createTreatmentDischarge(id, discharge, actor);
  }
}
