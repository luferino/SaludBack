import { raw, Router } from 'express';
import type { Request } from 'express';
import { PermissionGuard } from '../../shared/application/guard.js';
import { AppError, BadRequestError, ForbiddenError, UnauthorizedError } from '../../shared/domain/errors.js';
import type { AuthenticatedRequest } from '../../shared/application/authenticated-request.js';
import { defaultGetActor } from '../../shared/infrastructure/default-get-actor.js';
import { isCanonicalUuid } from '../../subject-groups/application/create-subject-group.usecase.js';
import { object } from '../domain/content.js';
import { positiveBigIntDecimal } from '../domain/decimal.js';
import { DraftService } from '../application/draft.service.js';
import type { DraftActor, DraftRepositoryPort, DraftRow } from '../application/draft.ports.js';

const ATTACHMENT_PATH = '/:id/consent/:declarationId/attachment';
const PDF_TYPE = 'application/pdf';
const parsePdfBody = raw({ type: PDF_TYPE, limit: 5 * 1024 * 1024, inflate: false });

function consentPdf(value: unknown): Buffer {
  if (!Buffer.isBuffer(value) || !/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(value.subarray(0, 12).toString('latin1'))
      || !/%%EOF\s*$/.test(value.subarray(-1024).toString('latin1'))) {
    throw new BadRequestError('a PDF file is required');
  }
  return value;
}
const decimal = positiveBigIntDecimal;
function uuid(value: unknown, name: string): string {
  if (!isCanonicalUuid(value)) throw new BadRequestError(`${name} must be a UUID`);
  return value;
}
function keys(body: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(body).some(key => !allowed.includes(key))) throw new BadRequestError(`allowed fields: ${allowed.join(', ')}`);
}
async function actor(req: Request, write: boolean): Promise<DraftActor> {
  await new PermissionGuard(`oral-surgery-drafts:${write ? 'write' : 'read'}`).authorize(req);
  const id = await defaultGetActor(req);
  if (!isCanonicalUuid(id)) throw new UnauthorizedError('A verified UUID actor is required');
  const role = (req as AuthenticatedRequest).auth!.role;
  if (write && role !== 'estudiante') throw new ForbiddenError('student author role required');
  if (!['admin', 'teacher', 'estudiante'].includes(role)) throw new ForbiddenError('clinical role required');
  return { id, role };
}
// Grading needs the grade permission and an instructor role; habilitation is checked in the repository.
async function grader(req: Request): Promise<DraftActor> {
  await new PermissionGuard('oral-surgery-drafts:grade').authorize(req);
  const id = await defaultGetActor(req);
  if (!isCanonicalUuid(id)) throw new UnauthorizedError('A verified UUID actor is required');
  if ((req as AuthenticatedRequest).auth!.role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
  return { id, role: 'teacher' };
}
function serialize(row: DraftRow) {
  return { ...row, created_at: new Date(row.created_at).toISOString(), updated_at: new Date(row.updated_at).toISOString() };
}
function page(value: unknown, name: string, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)
      || !Number.isSafeInteger(Number(value)) || Number(value) > max || (name === 'limit' && value === '0')) {
    throw new BadRequestError(`${name} is out of range`);
  }
  return Number(value);
}
function date(value: unknown, name: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestError(`${name} must be a real YYYY-MM-DD date`);
  }
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(0);
  parsed.setUTCFullYear(year, month - 1, day);
  if (year < 1 || parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw new BadRequestError(`${name} must be a real YYYY-MM-DD date`);
  }
  return value;
}

export function createOralSurgeryDraftRouter({ service, repository }: {
  service?: DraftService; repository?: DraftRepositoryPort;
}): Router {
  const application = service ?? (repository ? new DraftService(repository) : undefined);
  if (!application) throw new TypeError('an oral surgery draft service is required');
  const router = Router();
  router.post('/:id/operative-report', async (req, res) => {
    const who = await actor(req, true);
    const body = object(req.body, 'body');
    keys(body, ['expected_draft_version', 'content']);
    res.status(201).json(await application.createOperativeReport(decimal(req.params.id, 'draft id'),
      decimal(body.expected_draft_version, 'expected_draft_version'), body.content, who));
  });
  router.patch('/:id/operative-report', async (req, res) => {
    const who = await actor(req, true);
    const body = object(req.body, 'body');
    keys(body, ['expected_version', 'expected_draft_version', 'content']);
    res.json(await application.editOperativeReport(decimal(req.params.id, 'draft id'),
      decimal(body.expected_version, 'expected_version'), decimal(body.expected_draft_version, 'expected_draft_version'),
      body.content, who));
  });
  router.get('/:id/operative-report', async (req, res) => {
    const who = await actor(req, false);
    res.json(await application.getOperativeReport(decimal(req.params.id, 'draft id'), who));
  });
  router.post('/:id/operative-report/close', async (req, res) => {
    await new PermissionGuard('oral-surgery-drafts:close').authorize(req);
    const id = await defaultGetActor(req);
    if (!isCanonicalUuid(id)) throw new UnauthorizedError('A verified UUID actor is required');
    if ((req as AuthenticatedRequest).auth!.role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
    const body = object(req.body, 'body');
    keys(body, ['expected_version', 'expected_draft_version']);
    res.json(await application.closeOperativeReport(decimal(req.params.id, 'draft id'),
      decimal(body.expected_version, 'expected_version'), decimal(body.expected_draft_version, 'expected_draft_version'),
      { id, role: 'teacher' }));
  });
  router.post('/:id/practical-evaluation', async (req, res) => {
    const who = await grader(req);
    const body = object(req.body, 'body');
    keys(body, ['items']);
    res.status(201).json(await application.gradePracticalEvaluation(decimal(req.params.id, 'draft id'), body.items, who));
  });
  router.post('/:id/practical-evaluation/corrections', async (req, res) => {
    const who = await grader(req);
    const body = object(req.body, 'body');
    keys(body, ['expected_revision', 'reason', 'items']);
    res.status(201).json(await application.correctPracticalEvaluation(decimal(req.params.id, 'draft id'),
      decimal(body.expected_revision, 'expected_revision'), body.reason, body.items, who));
  });
  router.get('/:id/practical-evaluation', async (req, res) => {
    const who = await actor(req, false);
    res.json(await application.getPracticalEvaluation(decimal(req.params.id, 'draft id'), who));
  });
  router.post('/:id/authorizations', async (req, res) => {
    await new PermissionGuard('oral-surgery-drafts:authorize').authorize(req);
    const id = await defaultGetActor(req);
    if (!isCanonicalUuid(id)) throw new UnauthorizedError('A verified UUID actor is required');
    const role = (req as AuthenticatedRequest).auth!.role;
    if (role !== 'teacher') throw new ForbiddenError('teacher instructor role required');
    const body = object(req.body, 'body');
    keys(body, ['expected_version', 'consent_declaration_id', 'paper_consent_verified']);
    res.status(201).json(await application.authorizeSurgery(req.params.id,
      body.expected_version, body.consent_declaration_id, body.paper_consent_verified, { id, role }));
  });
  router.get('/:id/authorizations', async (req, res) => {
    const who = await actor(req, false);
    res.json(await application.authorizationHistory(decimal(req.params.id, 'draft id'), who));
  });
  router.post('/:id/consent', async (req, res) => {
    const who = await actor(req, true);
    const body = object(req.body, 'body');
    keys(body, ['expected_version', 'paper_signed']);
    const result = await application.declareConsent(req.params.id,
      body.expected_version, body.paper_signed, who);
    res.status(201).json(result);
  });
  router.get('/:id/consent', async (req, res) => {
    const who = await actor(req, false);
    res.json(await application.consentHistory(decimal(req.params.id, 'draft id'), who));
  });
  router.post(ATTACHMENT_PATH, async (req, res, next) => {
    res.locals.attachmentActor = await actor(req, true);
    if (!req.is(PDF_TYPE)) throw new AppError(415, 'Content-Type must be application/pdf', 'HTTP_415');
    next();
  }, parsePdfBody, async (req, res) => {
    await application.saveConsentAttachment(decimal(req.params.id, 'draft id'),
      decimal(req.params.declarationId, 'consent declaration id'), consentPdf(req.body), res.locals.attachmentActor);
    res.status(201).end();
  });
  router.get(ATTACHMENT_PATH, async (req, res) => {
    const who = await actor(req, false);
    if (who.role === 'admin') throw new ForbiddenError('clinical consent attachment access required');
    const pdf = await application.getConsentAttachment(decimal(req.params.id, 'draft id'),
      decimal(req.params.declarationId, 'consent declaration id'), who);
    res.set({ 'Cache-Control': 'no-store', 'Content-Type': PDF_TYPE,
      'Content-Disposition': 'attachment; filename="signed-consent.pdf"', 'X-Content-Type-Options': 'nosniff' });
    res.end(pdf);
  });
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
    keys(req.query, ['patient_id', 'subject_id', 'academic_group_id', 'limit', 'offset', 'date_from', 'date_to']);
    const optionalUuid = (name: string) => req.query[name] === undefined ? undefined : uuid(req.query[name], name);
    const dateFrom = req.query.date_from === undefined ? undefined : date(req.query.date_from, 'date_from');
    const dateTo = req.query.date_to === undefined ? undefined : date(req.query.date_to, 'date_to');
    if (dateFrom !== undefined && dateTo !== undefined && dateFrom > dateTo) {
      throw new BadRequestError('date_from must not be after date_to');
    }
    const items = await application.list({
      patientId: optionalUuid('patient_id'), subjectId: optionalUuid('subject_id'),
      groupId: optionalUuid('academic_group_id'), dateFrom, dateTo,
      limit: page(req.query.limit, 'limit', 50, 100),
      offset: page(req.query.offset, 'offset', 0, 2147483647),
    }, who);
    res.json({ items: items.map(serialize) });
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
  return router;
}
