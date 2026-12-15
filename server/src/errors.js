// `extra` goes into the response body next to `error`, for data the client needs to act on
// (e.g. the conflicting device of a 409, or which field failed validation).
export class HttpError extends Error {
  constructor(status, code, message, extra = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Geçersiz GUID SQL Server'da dönüşüm hatası verir; sorguya gitmeden ayıklanır.
export function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

// Sipariş numaraları 7024 ile başlayan 10 rakamdır (proje dokümanı §3.1, ör. 7024064429).
const ORDER_NO_PATTERN = /^7024\d{6}$/;

export function isOrderNo(value) {
  return typeof value === 'string' && ORDER_NO_PATTERN.test(value);
}

const UNIQUE_VIOLATION = new Set([2601, 2627]);

export function isUniqueViolation(err) {
  return UNIQUE_VIOLATION.has(err.number ?? err.driverError?.number);
}

// ?limit= of a list endpoint: absent → fallback, otherwise an integer between 1 and max.
export function parseLimit(value, { fallback, max }) {
  if (value === undefined) return fallback;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > max) {
    throw new HttpError(400, 'INVALID_LIMIT', `limit must be an integer between 1 and ${max}.`);
  }
  return limit;
}
