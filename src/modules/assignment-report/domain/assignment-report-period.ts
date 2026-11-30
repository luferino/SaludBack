import { BadRequestError } from '../../shared/domain/errors.js';

const DAY_MS = 86_400_000;

function date(value: unknown, key: string): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000')) {
    const instant = new Date(value);
    if (Number.isFinite(+instant) && instant.toISOString().slice(0, 10) === value) return value;
  }
  throw new BadRequestError(`${key} must be a valid YYYY-MM-DD date`);
}

export function validateAssignmentReportPeriod(fromValue: unknown, toValue: unknown) {
  const from = date(fromValue, 'from');
  const to = date(toValue, 'to');
  if (from > to) throw new BadRequestError('from must be on or before to');
  if (Date.parse(to) - Date.parse(from) >= 366 * DAY_MS) throw new BadRequestError('date range must not exceed 366 days');
  return { from, to };
}
