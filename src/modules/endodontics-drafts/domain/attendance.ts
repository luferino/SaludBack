import { BadRequestError } from '../../shared/domain/errors.js';
import { object } from './content.js';

const LIMIT = 4000;
const LONE_SURROGATE = /\p{Cs}/u;
export interface TreatmentAttendanceInput { session_date: string; interventions: { tooth: string; treatment: string }[] }
export interface TreatmentAttendanceRow extends TreatmentAttendanceInput { id: string; draft_id: string }
function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0 || [...value].length > LIMIT || value.includes('\0') || LONE_SURROGATE.test(value)) {
    throw new BadRequestError(`${field} must be non-empty text of at most ${LIMIT} characters without NUL`);
  }
  return value;
}
export function validateAttendance(value: unknown): TreatmentAttendanceInput {
  const input = object(value, 'attendance');
  if (Object.keys(input).some(key => !['session_date', 'interventions'].includes(key))) throw new BadRequestError('unknown attendance field');
  if (typeof input.session_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.session_date) ||
      new Date(`${input.session_date}T00:00:00Z`).toISOString().slice(0, 10) !== input.session_date) {
    throw new BadRequestError('session_date must be a valid YYYY-MM-DD date');
  }
  if (!Array.isArray(input.interventions) || input.interventions.length < 1 || input.interventions.length > 64) {
    throw new BadRequestError('interventions must contain 1 to 64 entries');
  }
  const interventions = input.interventions.map((item, index) => {
    const row = object(item, `interventions[${index}]`);
    if (Object.keys(row).some(key => !['tooth', 'treatment'].includes(key)) || Object.keys(row).length !== 2) throw new BadRequestError(`interventions[${index}] requires tooth and treatment only`);
    return { tooth: text(row.tooth, `interventions[${index}].tooth`), treatment: text(row.treatment, `interventions[${index}].treatment`) };
  });
  return { session_date: input.session_date, interventions };
}
