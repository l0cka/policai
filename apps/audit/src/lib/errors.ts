export class ValidationError extends Error {
  readonly status = 400 as const;
}

export class ConflictError extends Error {
  readonly status = 409 as const;
}

export class QuotaExceededError extends Error {
  readonly status = 429 as const;
  readonly metric?: string;
  readonly limit?: number;
  readonly used?: number;
  readonly plan?: string;

  constructor(
    message: string,
    details?: { metric?: string; limit?: number; used?: number; plan?: string },
  ) {
    super(message);
    this.metric = details?.metric;
    this.limit = details?.limit;
    this.used = details?.used;
    this.plan = details?.plan;
  }
}
