import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthenticatedRequest } from '../../../shared/application/authenticated-request.js';
import { PermissionGuard } from '../../../shared/application/guard.js';
import { BadRequestError, ForbiddenError } from '../../../shared/domain/errors.js';
import type { AssignmentReportService } from '../../application/assignment-report.service.js';

const guard = new PermissionGuard('assignment-reports:read');

export function createAssignmentReportRouter(service: AssignmentReportService, authenticate?: RequestHandler): Router {
  const router = Router();
  router.get('/', ...(authenticate ? [authenticate] : []), async (req, res) => {
    await guard.authorize(req);
    if ((req as AuthenticatedRequest).auth?.role !== 'admin') throw new ForbiddenError('Admin role required');
    const query = new URL(req.originalUrl, 'http://localhost').searchParams;
    for (const key of query.keys()) {
      if (key !== 'from' && key !== 'to') throw new BadRequestError('unknown query parameter');
      if (query.getAll(key).length !== 1) throw new BadRequestError(`query parameter must not be repeated: ${key}`);
    }
    const report = await service.summarize(query.get('from'), query.get('to'));
    res.set('Cache-Control', 'no-store').json(report);
  });
  return router;
}
