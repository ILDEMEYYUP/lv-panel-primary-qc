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
