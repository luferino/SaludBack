import { BadRequestError, UnauthorizedError } from '../../shared/domain/errors.js';
import { isCanonicalUuid } from '../../subject-groups/application/create-subject-group.usecase.js';
import type { StudentHabilitationRepositoryPort } from './student-habilitation.ports.js';

export class ListStudentHabilitationContexts {
  constructor(private readonly repository: StudentHabilitationRepositoryPort) {}

  async execute(actorId: string | null, query: { limit?: unknown; offset?: unknown }) {
    if (!isCanonicalUuid(actorId)) throw new UnauthorizedError('A verified UUID actor is required');
    const limit = integer(query.limit, 50, 'limit');
    const offset = integer(query.offset, 0, 'offset');
    if (limit < 1 || limit > 100) throw new BadRequestError('limit must be between 1 and 100');
    if (offset > 10000) throw new BadRequestError('offset must be between 0 and 10000');
    const items = await this.repository.listContexts(actorId, limit, offset);
    return { items, limit, offset };
  }
}

function integer(value: unknown, fallback: number, field: string): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new BadRequestError(`${field} must be an integer`);
  }
  return Number(value);
}
