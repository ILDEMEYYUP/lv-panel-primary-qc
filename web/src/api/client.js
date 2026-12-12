// Thin fetch wrapper. The server reports failures as { error: { code, message } };
// those are surfaced as ApiError so screens can branch on the code.
export class ApiError extends Error {
  constructor(status, code, message, body = null) {
    super(message);
    this.status = status;
    this.code = code;
    // The rest of the error response, e.g. existingDevice on a 409 or field on a 400.
    this.body = body;
  }
}

export async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(path, options);
  } catch (err) {
    // A request cancelled by the caller (e.g. a newer search) is not a network failure.
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Sunucuya ulaşılamadı.');
  }

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const { code = 'HTTP_ERROR', message = res.statusText } = body?.error ?? {};
    throw new ApiError(res.status, code, message, body);
  }
  return body;
}

export function isAbort(err) {
  return err?.name === 'AbortError';
}
