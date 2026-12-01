import { BadRequestError } from '../../shared/domain/errors.js';

export interface TreatmentDischargeInput {
  discharge_date: string;
  return_date: string | null;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function calendarParts(value: unknown, field: string): [number, number, number] {
  if (typeof value !== 'string') throw new BadRequestError(`${field} must be a valid YYYY-MM-DD date`);
  const match = DATE_PATTERN.exec(value);
  if (!match) throw new BadRequestError(`${field} must be a valid YYYY-MM-DD date`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year === 0 || month < 1 || month > 12) throw new BadRequestError(`${field} must be a valid YYYY-MM-DD date`);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > monthDays[month - 1]) throw new BadRequestError(`${field} must be a valid YYYY-MM-DD date`);
  return [year, month, day];
}

export function validateTreatmentDischarge(value: unknown): TreatmentDischargeInput {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestError('body must be an object');
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => key !== 'discharge_date' && key !== 'return_date')) {
    throw new BadRequestError('allowed fields: discharge_date, return_date');
  }
  const [year, month, day] = calendarParts(body.discharge_date, 'discharge_date');
  const discharge_date = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const rawReturn = body.return_date;
  if (rawReturn === undefined || rawReturn === null) return { discharge_date, return_date: null };
  const [returnYear, returnMonth, returnDay] = calendarParts(rawReturn, 'return_date');
  const return_date = `${String(returnYear).padStart(4, '0')}-${String(returnMonth).padStart(2, '0')}-${String(returnDay).padStart(2, '0')}`;
  if (return_date < discharge_date) throw new BadRequestError('return_date must not be before discharge_date');
  return { discharge_date, return_date };
}

export function daysUntilReturn(dischargeDate: string, returnDate: string | null): number | null {
  if (returnDate === null) return null;
  const [year, month, day] = calendarParts(dischargeDate, 'discharge_date');
  const [returnYear, returnMonth, returnDay] = calendarParts(returnDate, 'return_date');
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  const start = date.getTime();
  date.setUTCFullYear(returnYear, returnMonth - 1, returnDay);
  return (date.getTime() - start) / 86_400_000;
}
