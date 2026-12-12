export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string = 'error',
  ) {
    super(message);
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message = 'Authentication required') {
    super(401, message, 'unauthorized');
  }
}
export class ForbiddenError extends HttpError {
  constructor(message = 'Forbidden') {
    super(403, message, 'forbidden');
  }
}
export class NotFoundError extends HttpError {
  constructor(message = 'Not found') {
    super(404, message, 'not_found');
  }
}
export class ConflictError extends HttpError {
  constructor(message = 'Conflict') {
    super(409, message, 'conflict');
  }
}
export class ValidationError extends HttpError {
  constructor(message: string, public readonly issues?: unknown) {
    super(400, message, 'validation_error');
  }
}
