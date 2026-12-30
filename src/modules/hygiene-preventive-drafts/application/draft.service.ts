import { BadRequestError } from '../../shared/domain/errors.js';
import type {
  ConsentDeclarationRow, ConsentHistoryRow, ConsentInput, DraftActor, DraftFilter, DraftInput,
  DraftRepositoryPort, DraftRow, PatientOption, PatientOptionSearch, ProcedureInput, ProcedureRow,
} from './draft.ports.js';
import { validateContent } from '../domain/content.js';
import { consentSignerDocument, consentSignerName } from '../domain/consent.js';
import { procedureDate, procedureDescription } from '../domain/procedure.js';

export class HygienePreventiveDraftService {
  constructor(private readonly repository: DraftRepositoryPort) {}

  create(input: Omit<DraftInput, 'content'> & { content: unknown }, actor: DraftActor): Promise<DraftRow> {
    return this.repository.create({ ...input, content: validateContent(input.content) }, actor);
  }

  get(id: string, actor: DraftActor): Promise<DraftRow> { return this.repository.get(id, actor); }

  list(filter: DraftFilter, actor: DraftActor): Promise<DraftRow[]> { return this.repository.list(filter, actor); }

  searchPatientOptions(query: PatientOptionSearch): Promise<PatientOption[]> {
    return this.repository.searchPatientOptions(query);
  }

  edit(id: string, version: string, content: unknown, actor: DraftActor): Promise<DraftRow> {
    return this.repository.edit(id, version, validateContent(content), actor);
  }

  listProcedures(draftId: string, actor: DraftActor): Promise<ProcedureRow[]> {
    return this.repository.listProcedures(draftId, actor);
  }

  private procedureInput(input: { procedureDate: unknown; description: unknown }): ProcedureInput {
    return { procedureDate: procedureDate(input.procedureDate), description: procedureDescription(input.description) };
  }

  addProcedure(draftId: string, input: { procedureDate: unknown; description: unknown }, actor: DraftActor): Promise<ProcedureRow> {
    return this.repository.addProcedure(draftId, this.procedureInput(input), actor);
  }

  editProcedure(draftId: string, procedureId: string, version: string,
    input: { procedureDate: unknown; description: unknown }, actor: DraftActor): Promise<ProcedureRow> {
    return this.repository.editProcedure(draftId, procedureId, version, this.procedureInput(input), actor);
  }

  deleteProcedure(draftId: string, procedureId: string, version: string, actor: DraftActor): Promise<void> {
    return this.repository.deleteProcedure(draftId, procedureId, version, actor);
  }

  approveProcedure(draftId: string, procedureId: string, version: string, actor: DraftActor): Promise<ProcedureRow> {
    return this.repository.approveProcedure(draftId, procedureId, version, actor);
  }

  declareConsent(draftId: string, input: {
    paperSigned: unknown; signer: unknown; signerName: unknown; signerDocument: unknown;
  }, actor: DraftActor): Promise<ConsentDeclarationRow> {
    if (input.paperSigned !== true) throw new BadRequestError('paper_signed must be true');
    if (input.signer !== 'patient' && input.signer !== 'parent') throw new BadRequestError('signer must be patient or parent');
    let consent: ConsentInput;
    if (input.signer === 'patient') {
      if (input.signerName !== undefined || input.signerDocument !== undefined) {
        throw new BadRequestError('signer_name and signer_document are only accepted for a parent signer');
      }
      consent = { signer: 'patient', signerName: null, signerDocument: null };
    } else {
      consent = { signer: 'parent', signerName: consentSignerName(input.signerName),
        signerDocument: consentSignerDocument(input.signerDocument) };
    }
    return this.repository.declareConsent(draftId, consent, actor);
  }

  consentHistory(draftId: string, actor: DraftActor): Promise<ConsentHistoryRow> {
    return this.repository.consentHistory(draftId, actor);
  }
}
