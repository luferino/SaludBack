import { Router } from 'express';
import type { Request } from 'express';
import type { LiveRoleReader } from '../../auth/application/active-role.ports.js';
import { PermissionGuard } from '../../shared/application/guard.js';
import { BadRequestError, ForbiddenError, UnauthorizedError } from '../../shared/domain/errors.js';
import type { AuthenticatedRequest } from '../../shared/application/authenticated-request.js';
import { defaultGetActor } from '../../shared/infrastructure/default-get-actor.js';
import { listSearchQuery } from '../../shared/infrastructure/list-search-query.js';
import { isCanonicalUuid } from '../../subject-groups/application/create-subject-group.usecase.js';
import { object, withComputedValues } from '../domain/content.js';
import type { ConsentDeclarationRow, ConsentHistoryRow, DraftActor, DraftRepositoryPort, DraftRow, ProcedureRow } from '../application/draft.ports.js';
import { HygienePreventiveDraftService } from '../application/draft.service.js';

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

type HygieneDraftRouterDependencies = { liveRoles: LiveRoleReader } & (
  { service: HygienePreventiveDraftService } | { repository: DraftRepositoryPort }
);

export function createHygienePreventiveDraftRouter(dependencies: HygieneDraftRouterDependencies): Router {
  const { liveRoles } = dependencies;
  const application = 'service' in dependencies ? dependencies.service : new HygienePreventiveDraftService(dependencies.repository);
  const router = Router();
  router.post('/', async (req, res) => {
    const who = await actor(req, true);
    const body = object(req.body, 'body');
    keys(body, ['patient_id', 'subject_id', 'academic_group_id', 'content']);
    const result = await application.create({
      patientId: uuid(body.patient_id, 'patient_id'), subjectId: uuid(body.subject_id, 'subject_id'),
      groupId: uuid(body.academic_group_id, 'academic_group_id'),
      content: body.content === undefined ? {} : body.content,
    }, who);
    res.status(201).json(serialize(result));
  });
  router.get('/', async (req, res) => {
    const who = await actor(req, false);
    keys(req.query, ['patient_id', 'subject_id', 'academic_group_id', 'limit', 'offset']);
    const optionalUuid = (name: string) => req.query[name] === undefined ? undefined : uuid(req.query[name], name);
    const items = await application.list({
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
    const items = await application.searchPatientOptions({ q, limit, offset });
    res.set('Cache-Control', 'no-store').json({ items, limit, offset });
  });
  router.get('/:id', async (req, res) => {
    const who = await actor(req, false);
    res.json(serialize(await application.get(decimal(req.params.id, 'draft id'), who)));
  });
  router.patch('/:id', async (req, res) => {
    const who = await actor(req, true);
    const body = object(req.body, 'body');
    keys(body, ['content', 'expected_version']);
    res.json(serialize(await application.edit(decimal(req.params.id, 'draft id'),
      decimal(body.expected_version, 'expected_version'), body.content, who)));
  });
  router.get('/:id/procedures', async (req, res) => {
    const who = await actor(req, false);
    if (Object.keys(req.query).length) throw new BadRequestError('query parameters are not supported');
    const items = await application.listProcedures(decimal(req.params.id, 'draft id'), who);
    res.json({ items: items.map(serializeProcedure) });
  });
  router.post('/:id/procedures', async (req, res) => {
    const who = await actor(req, true);
    const draftId = decimal(req.params.id, 'draft id');
    const body = object(req.body, 'body');
    keys(body, ['procedure_date', 'description']);
    res.status(201).json(serializeProcedure(await application.addProcedure(draftId, { procedureDate: body.procedure_date, description: body.description }, who)));
  });
  router.patch('/:id/procedures/:procedureId', async (req, res) => {
    const who = await actor(req, true);
    const draftId = decimal(req.params.id, 'draft id');
    const procedureId = decimal(req.params.procedureId, 'procedure id');
    const body = object(req.body, 'body');
    keys(body, ['expected_version', 'procedure_date', 'description']);
    res.json(serializeProcedure(await application.editProcedure(draftId, procedureId,
      decimal(body.expected_version, 'expected_version'), { procedureDate: body.procedure_date, description: body.description }, who)));
  });
  router.delete('/:id/procedures/:procedureId', async (req, res) => {
    const who = await actor(req, true);
    keys(req.query, ['expected_version']);
    await application.deleteProcedure(decimal(req.params.id, 'draft id'), decimal(req.params.procedureId, 'procedure id'),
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
    res.json(serializeProcedure(await application.approveProcedure(draftId, procedureId,
      decimal(body.expected_version, 'expected_version'), { id, role })));
  });
  router.get('/:id/consent', async (req, res) => {
    const who = await actor(req, false);
    if (Object.keys(req.query).length) throw new BadRequestError('query parameters are not supported');
    res.json(serializeConsentHistory(await application.consentHistory(decimal(req.params.id, 'draft id'), who)));
  });
  router.post('/:id/consent', async (req, res) => {
    const who = await actor(req, true);
    const draftId = decimal(req.params.id, 'draft id');
    const body = object(req.body, 'body');
    keys(body, ['paper_signed', 'signer', 'signer_name', 'signer_document']);
    res.status(201).json(serializeConsent(await application.declareConsent(draftId, { paperSigned: body.paper_signed, signer: body.signer,
      signerName: body.signer_name, signerDocument: body.signer_document }, who)));
  });
  return router;
}
