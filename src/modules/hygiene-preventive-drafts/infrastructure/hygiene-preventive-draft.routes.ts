import { Router } from 'express';
import type { Request } from 'express';
import type { LiveRoleReader } from '../../auth/application/active-role.ports.js';
import { PermissionGuard } from '../../shared/application/guard.js';
import { BadRequestError, ForbiddenError, UnauthorizedError } from '../../shared/domain/errors.js';
import type { AuthenticatedRequest } from '../../shared/application/authenticated-request.js';
import { defaultGetActor } from '../../shared/infrastructure/default-get-actor.js';
import { listSearchQuery } from '../../shared/infrastructure/list-search-query.js';
import { isCanonicalUuid } from '../../subject-groups/application/create-subject-group.usecase.js';
import { object, validateContent, withComputedValues } from '../domain/content.js';
import { procedureDate, procedureDescription } from '../domain/procedure.js';
import { consentSignerDocument, consentSignerName } from '../domain/consent.js';
import type { ConsentDeclarationRow, ConsentHistoryRow, ConsentInput, DraftActor, DraftRepositoryPort, DraftRow, ProcedureInput, ProcedureRow } from '../application/draft.ports.js';

const MAX_BIGINT = 9223372036854775807n;
function decimal(value: unknown, name: string): string {
  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value) || BigInt(value) > MAX_BIGINT) {
    throw new BadRequestError(`${name} must be a positive BIGINT decimal string`);
  }
  return value;
}
function uuid(value: unknown, name: string): string {
  if (!isCanonicalUuid(value)) throw new BadRequestError(`${name} must be a UUID`);
  return value;
}
function keys(body: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(body).some(key => !allowed.includes(key))) throw new BadRequestError(`allowed fields: ${allowed.join(', ')}`);
}
async function actor(req: Request, write: boolean): Promise<DraftActor> {
  await new PermissionGuard(`hygiene-preventive-drafts:${write ? 'write' : 'read'}`).authorize(req);
  const id = await defaultGetActor(req);
  if (!isCanonicalUuid(id)) throw new UnauthorizedError('A verified UUID actor is required');
  const role = (req as AuthenticatedRequest).auth!.role;
  if (write && role !== 'estudiante') throw new ForbiddenError('student author role required');
  if (!['admin', 'teacher', 'estudiante'].includes(role)) throw new ForbiddenError('clinical role required');
  return { id, role };
}
function serialize(row: DraftRow) {
  return {
    ...row, content: withComputedValues(row.content),
    created_at: new Date(row.created_at).toISOString(), updated_at: new Date(row.updated_at).toISOString(),
  };
}
function procedureFields(body: Record<string, unknown>): ProcedureInput {
  return { procedureDate: procedureDate(body.procedure_date), description: procedureDescription(body.description) };
}
// Paper-consent attestation: the body names the signer; patient signers never send name or documento.
function consentFields(body: Record<string, unknown>): ConsentInput {
  if (body.paper_signed !== true) throw new BadRequestError('paper_signed must be true');
  if (body.signer !== 'patient' && body.signer !== 'parent') throw new BadRequestError('signer must be patient or parent');
  if (body.signer === 'patient') {
    if (body.signer_name !== undefined || body.signer_document !== undefined) {
      throw new BadRequestError('signer_name and signer_document are only accepted for a parent signer');
    }
    return { signer: 'patient', signerName: null, signerDocument: null };
  }
  return { signer: 'parent', signerName: consentSignerName(body.signer_name),
    signerDocument: consentSignerDocument(body.signer_document) };
}
function serializeConsent(row: ConsentDeclarationRow) {
  return { ...row, declared_at: new Date(row.declared_at).toISOString() };
}
function serializeConsentHistory(history: ConsentHistoryRow) {
  return { ...history, declarations: history.declarations.map(serializeConsent) };
}
function serializeProcedure(row: ProcedureRow) {
  return {
    ...row, status: row.approved_at === null ? 'pending' : 'approved',
    approved_at: row.approved_at === null ? null : new Date(row.approved_at).toISOString(),
    created_at: new Date(row.created_at).toISOString(), updated_at: new Date(row.updated_at).toISOString(),
  };
}
function page(value: unknown, name: string, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)
      || !Number.isSafeInteger(Number(value)) || Number(value) > max || (name === 'limit' && value === '0')) {
    throw new BadRequestError(`${name} is out of range`);
  }
  return Number(value);
}

export function createHygienePreventiveDraftRouter({ repository, liveRoles }: {
  repository: DraftRepositoryPort;
  liveRoles: LiveRoleReader;
}): Router {
  const router = Router();
  router.post('/', async (req, res) => {
    const who = await actor(req, true);
    const body = object(req.body, 'body');
    keys(body, ['patient_id', 'subject_id', 'academic_group_id', 'content']);
    const result = await repository.create({
      patientId: uuid(body.patient_id, 'patient_id'), subjectId: uuid(body.subject_id, 'subject_id'),
      groupId: uuid(body.academic_group_id, 'academic_group_id'),
      content: validateContent(body.content === undefined ? {} : body.content),
    }, who);
    res.status(201).json(serialize(result));
  });
  router.get('/', async (req, res) => {
    const who = await actor(req, false);
    keys(req.query, ['patient_id', 'subject_id', 'academic_group_id', 'limit', 'offset']);
    const optionalUuid = (name: string) => req.query[name] === undefined ? undefined : uuid(req.query[name], name);
    const items = await repository.list({
      patientId: optionalUuid('patient_id'), subjectId: optionalUuid('subject_id'),
      groupId: optionalUuid('academic_group_id'),
      limit: page(req.query.limit, 'limit', 50, 100),
      offset: page(req.query.offset, 'offset', 0, 2147483647),
    }, who);
    res.json({ items: items.map(serialize) });
  });
  router.get('/patient-options', async (req, res) => {
    const who = await actor(req, false);
    if (who.role !== 'admin') throw new ForbiddenError('Admin role required');
    if (!await liveRoles.isValidActiveRole(who.id, 'admin')) throw new UnauthorizedError('Invalid or missing token');
    const { q, limit, offset } = listSearchQuery(req, 20);
    if (!q) throw new BadRequestError('q is required');
    if (q.includes('\u0000')) throw new BadRequestError('q must not contain NUL');
    const items = await repository.searchPatientOptions({ q, limit, offset });
    res.set('Cache-Control', 'no-store').json({ items, limit, offset });
  });
  router.get('/:id', async (req, res) => {
    const who = await actor(req, false);
    res.json(serialize(await repository.get(decimal(req.params.id, 'draft id'), who)));
  });
  router.patch('/:id', async (req, res) => {
    const who = await actor(req, true);
    const body = object(req.body, 'body');
    keys(body, ['content', 'expected_version']);
    res.json(serialize(await repository.edit(decimal(req.params.id, 'draft id'),
      decimal(body.expected_version, 'expected_version'), validateContent(body.content), who)));
  });
  router.get('/:id/procedures', async (req, res) => {
    const who = await actor(req, false);
    if (Object.keys(req.query).length) throw new BadRequestError('query parameters are not supported');
    const items = await repository.listProcedures(decimal(req.params.id, 'draft id'), who);
    res.json({ items: items.map(serializeProcedure) });
  });
  router.post('/:id/procedures', async (req, res) => {
    const who = await actor(req, true);
    const draftId = decimal(req.params.id, 'draft id');
    const body = object(req.body, 'body');
    keys(body, ['procedure_date', 'description']);
    res.status(201).json(serializeProcedure(await repository.addProcedure(draftId, procedureFields(body), who)));
  });
  router.patch('/:id/procedures/:procedureId', async (req, res) => {
    const who = await actor(req, true);
    const draftId = decimal(req.params.id, 'draft id');
    const procedureId = decimal(req.params.procedureId, 'procedure id');
    const body = object(req.body, 'body');
    keys(body, ['expected_version', 'procedure_date', 'description']);
    res.json(serializeProcedure(await repository.editProcedure(draftId, procedureId,
      decimal(body.expected_version, 'expected_version'), procedureFields(body), who)));
  });
  router.delete('/:id/procedures/:procedureId', async (req, res) => {
    const who = await actor(req, true);
    keys(req.query, ['expected_version']);
    await repository.deleteProcedure(decimal(req.params.id, 'draft id'), decimal(req.params.procedureId, 'procedure id'),
      decimal(req.query.expected_version, 'expected_version'), who);
    res.status(204).end();
  });
  router.post('/:id/procedures/:procedureId/approval', async (req, res) => {
    await new PermissionGuard('hygiene-preventive-drafts:approve').authorize(req);
    const id = await defaultGetActor(req);
    if (!isCanonicalUuid(id)) throw new UnauthorizedError('A verified UUID actor is required');
    const role = (req as AuthenticatedRequest).auth!.role;
    if (role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
    const draftId = decimal(req.params.id, 'draft id');
    const procedureId = decimal(req.params.procedureId, 'procedure id');
    const body = object(req.body, 'body');
    keys(body, ['expected_version']);
    res.json(serializeProcedure(await repository.approveProcedure(draftId, procedureId,
      decimal(body.expected_version, 'expected_version'), { id, role })));
  });
  router.get('/:id/consent', async (req, res) => {
    const who = await actor(req, false);
    if (Object.keys(req.query).length) throw new BadRequestError('query parameters are not supported');
    res.json(serializeConsentHistory(await repository.consentHistory(decimal(req.params.id, 'draft id'), who)));
  });
  router.post('/:id/consent', async (req, res) => {
    const who = await actor(req, true);
    const draftId = decimal(req.params.id, 'draft id');
    const body = object(req.body, 'body');
    keys(body, ['paper_signed', 'signer', 'signer_name', 'signer_document']);
    res.status(201).json(serializeConsent(await repository.declareConsent(draftId, consentFields(body), who)));
  });
  return router;
}
