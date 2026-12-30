import { Router } from 'express';
import type { Queryable } from '../shared/application/unit-of-work.js';
import type { AuthenticatedRequest } from '../shared/application/authenticated-request.js';
import { BadRequestError, ForbiddenError, UnauthorizedError } from '../shared/domain/errors.js';
import { defaultGetActor } from '../shared/infrastructure/default-get-actor.js';
import { isCanonicalUuid } from '../subject-groups/application/create-subject-group.usecase.js';
import { READ_ACCESS as oralSurgeryAccess } from '../oral-surgery-drafts/infrastructure/pg-oral-surgery-draft.repository.js';
import { ACCESS as endodonticsAccess } from '../endodontics-drafts/infrastructure/pg-endodontics-draft.repository.js';
import { READ_ACCESS as hygieneAccess } from '../hygiene-preventive-drafts/infrastructure/pg-hygiene-preventive-draft.repository.js';

const sourceGrants = [
  'oral-surgery-drafts:read', 'endodontics-drafts:read', 'hygiene-preventive-drafts:read',
] as const;

// Each branch uses the same draft alias and actor bindings as the module detail read.
// Apply grants and row visibility before sorting or paginating, never after truncation.
const history = `SELECT kind, event_id::text AS id, draft_id::text, status, finalized_at
FROM (
  SELECT 'oral_surgery' AS kind, e.id AS event_id, e.id AS draft_id, 'closed' AS status, r.closed_at AS finalized_at
  FROM oral_surgery_drafts e
  JOIN oral_surgery_operative_reports r ON r.draft_id = e.id
  WHERE $4::boolean AND e.patient_id = $1 AND r.status = 'closed' AND ${oralSurgeryAccess}
  UNION ALL
  SELECT 'endodontics', e.id, e.id, CASE WHEN d.draft_id IS NULL THEN 'closed' ELSE 'discharged' END, r.closed_at
  FROM endodontics_drafts e
  JOIN endodontics_treatment_reports r ON r.draft_id = e.id
  LEFT JOIN endodontics_treatment_discharges d ON d.draft_id = r.draft_id
  WHERE $5::boolean AND e.patient_id = $1 AND r.status = 'closed' AND ${endodonticsAccess}
  UNION ALL
  SELECT 'hygiene_procedure', p.id, e.id, 'approved', p.approved_at
  FROM hygiene_preventive_drafts e
  JOIN hygiene_preventive_procedures p ON p.draft_id = e.id
  WHERE $6::boolean AND e.patient_id = $1 AND p.approved_at IS NOT NULL AND ${hygieneAccess}
) AS events
ORDER BY finalized_at DESC, kind, event_id DESC
LIMIT $7 OFFSET $8`;

function page(value: unknown, name: 'limit' | 'offset', fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new BadRequestError(`${name} is out of range`);
  }
  return Number(value);
}

export function createOdontologyPatientHistoryRouter(db: Queryable): Router {
  const router = Router();
  router.get('/:patientId', async (req, res) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) throw new UnauthorizedError('Authentication required');
    const actorId = await defaultGetActor(req);
    if (!isCanonicalUuid(actorId)) throw new UnauthorizedError('A verified UUID actor is required');
    if (!['admin', 'teacher', 'estudiante'].includes(auth.role)) throw new ForbiddenError('clinical role required');
    const grants = sourceGrants.map(grant => auth.permissions.includes(grant));
    if (!grants.some(Boolean)) throw new ForbiddenError('odontology draft read permission required');

    const { patientId } = req.params;
    if (!isCanonicalUuid(patientId)) throw new BadRequestError('patient_id must be a UUID');
    if (Object.keys(req.query).some(key => key !== 'limit' && key !== 'offset')) {
      throw new BadRequestError('allowed query parameters: limit, offset');
    }
    const limit = page(req.query.limit, 'limit', 50, 1, 100);
    const offset = page(req.query.offset, 'offset', 0, 0, 2147483647);
    const { rows } = await db.query(history, [patientId, actorId, auth.role, ...grants, limit, offset]);
    res.json({ items: rows });
  });
  return router;
}
