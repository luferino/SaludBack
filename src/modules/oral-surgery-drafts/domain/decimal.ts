import { BadRequestError } from '../../shared/domain/errors.js';

const MAX_BIGINT = 9223372036854775807n;

export function positiveBigIntDecimal(value: unknown, name: string): string {
  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value) || BigInt(value) > MAX_BIGINT) {
    throw new BadRequestError(`${name} must be a positive BIGINT decimal string`);
  }
  return value;
}
