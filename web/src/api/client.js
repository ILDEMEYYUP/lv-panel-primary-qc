// Thin fetch wrapper. The server reports failures as { error: { code, message } };
// those are surfaced as ApiError so screens can branch on the code.
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Sunucuya ulaşılamadı.');
  }

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const { code = 'HTTP_ERROR', message = res.statusText } = body?.error ?? {};
    throw new ApiError(res.status, code, message);
  }
  return body;
}
