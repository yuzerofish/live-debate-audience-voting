export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 400,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export function assertDomain(
  condition: unknown,
  code: string,
  message: string,
  statusCode = 400,
): asserts condition {
  if (!condition) {
    throw new DomainError(code, message, statusCode);
  }
}
