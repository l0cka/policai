export class ValidationError extends Error {
  readonly status = 400 as const;
}

export class ConflictError extends Error {
  readonly status = 409 as const;
}
