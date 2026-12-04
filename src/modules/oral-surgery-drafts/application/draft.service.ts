import type { DraftActor, DraftFilter, DraftInput, DraftRepositoryPort } from './draft.ports.js';
import { BadRequestError } from '../../shared/domain/errors.js';
import { validateContent } from '../domain/content.js';
import { validateOperativeContent } from '../domain/operative-content.js';
import { validateCorrectionReason, validatePracticalItems } from '../domain/practical-evaluation.js';
import { positiveBigIntDecimal } from '../domain/decimal.js';

/** Transport-independent clinical workflows; transaction-sensitive checks remain atomic port operations. */
export class DraftService {
  constructor(private readonly repository: DraftRepositoryPort) {}

  create(input: Omit<DraftInput, 'content'> & { content: unknown }, actor: DraftActor) {
    return this.repository.create({ ...input, content: validateContent(input.content) }, actor);
  }

  get(id: string, actor: DraftActor) { return this.repository.get(id, actor); }

  list(filter: DraftFilter, actor: DraftActor) { return this.repository.list(filter, actor); }

  edit(id: string, version: string, content: unknown, actor: DraftActor) {
    return this.repository.edit(id, version, validateContent(content), actor);
  }

  createOperativeReport(id: string, draftVersion: string, content: unknown, actor: DraftActor) {
    return this.repository.createOperativeReport(id, draftVersion, validateOperativeContent(content), actor);
  }

  editOperativeReport(id: string, version: string, draftVersion: string, content: unknown, actor: DraftActor) {
    return this.repository.editOperativeReport(id, version, draftVersion, validateOperativeContent(content), actor);
  }

  getOperativeReport(id: string, actor: DraftActor) { return this.repository.getOperativeReport(id, actor); }

  closeOperativeReport(id: string, version: string, draftVersion: string, actor: DraftActor) {
    return this.repository.closeOperativeReport(id, version, draftVersion, actor);
  }

  gradePracticalEvaluation(id: string, items: unknown, actor: DraftActor) {
    return this.repository.gradePracticalEvaluation(id, validatePracticalItems(items), actor);
  }

  correctPracticalEvaluation(id: string, revision: string, reason: unknown, items: unknown, actor: DraftActor) {
    return this.repository.correctPracticalEvaluation(id, revision, validateCorrectionReason(reason), validatePracticalItems(items), actor);
  }

  getPracticalEvaluation(id: string, actor: DraftActor) { return this.repository.getPracticalEvaluation(id, actor); }

  authorizeSurgery(id: unknown, version: unknown, consentId: unknown, paperConsentVerified: unknown, actor: DraftActor) {
    if (paperConsentVerified !== true) throw new BadRequestError('paper_consent_verified must be true to authorize surgery');
    return this.repository.authorizeSurgery(
      positiveBigIntDecimal(id, 'draft id'),
      positiveBigIntDecimal(version, 'expected_version'),
      positiveBigIntDecimal(consentId, 'consent_declaration_id'),
      actor,
    );
  }

  authorizationHistory(id: string, actor: DraftActor) { return this.repository.authorizationHistory(id, actor); }

  declareConsent(id: unknown, version: unknown, paperSigned: unknown, actor: DraftActor) {
    if (paperSigned !== true) throw new BadRequestError('paper_signed must be true to attest signed paper consent');
    return this.repository.declareConsent(
      positiveBigIntDecimal(id, 'draft id'),
      positiveBigIntDecimal(version, 'expected_version'),
      actor,
    );
  }

  consentHistory(id: string, actor: DraftActor) { return this.repository.consentHistory(id, actor); }

  saveConsentAttachment(id: string, declarationId: string, pdf: Buffer, actor: DraftActor) {
    return this.repository.saveConsentAttachment(id, declarationId, pdf, actor);
  }

  getConsentAttachment(id: string, declarationId: string, actor: DraftActor) {
    return this.repository.getConsentAttachment(id, declarationId, actor);
  }
}
