export class ApiFailure extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 422 | 429 | 500 | 503,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const invalid = (message: string) => new ApiFailure(400, "validation_error", message);
export const missing = () => new ApiFailure(404, "not_found", "No se encontró el recurso.");
export const conflict = (current: unknown) =>
  new ApiFailure(409, "version_conflict", "El recurso cambió desde la última lectura.", { current });
