import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: ContentfulStatusCode;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    statusCode: ContentfulStatusCode,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, details?: unknown) {
    super(400, 'BAD_REQUEST', message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Insufficient permissions') {
    super(403, 'FORBIDDEN', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super(409, 'CONFLICT', message, details);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = 'Too many requests', details?: unknown) {
    super(429, 'RATE_LIMIT_EXCEEDED', message, details);
  }
}

interface PgErrorLike {
  code?: string;
  constraint?: string;
  detail?: string;
}

function extractPgError(err: unknown): PgErrorLike | null {
  if (!err || typeof err !== 'object') return null;
  const record = err as Record<string, unknown>;
  if (typeof record.code === 'string') return record as PgErrorLike;
  if (record.cause && typeof record.cause === 'object') {
    const cause = record.cause as Record<string, unknown>;
    if (typeof cause.code === 'string') return cause as PgErrorLike;
  }
  return null;
}

export function errorHandler(err: Error, c: Context) {
  const requestId = c.get('requestId') as string | undefined;

  if (err instanceof AppError) {
    return c.json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
          ...(requestId ? { requestId } : {}),
        },
      },
      err.statusCode,
    );
  }

  if (err instanceof ZodError) {
    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: err.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
            code: issue.code,
          })),
          ...(requestId ? { requestId } : {}),
        },
      },
      400,
    );
  }

  const pgErr = extractPgError(err);
  if (pgErr?.code) {
    if (pgErr.code === '23505') {
      return c.json(
        {
          error: {
            code: 'UNIQUE_VIOLATION',
            message: 'A conflicting record already exists',
            details: { constraint: pgErr.constraint },
            ...(requestId ? { requestId } : {}),
          },
        },
        409,
      );
    }
    if (pgErr.code === '23503' || pgErr.code === '23514') {
      return c.json(
        {
          error: {
            code: 'CONSTRAINT_VIOLATION',
            message: 'Database integrity constraint violated',
            details: { constraint: pgErr.constraint },
            ...(requestId ? { requestId } : {}),
          },
        },
        400,
      );
    }
  }

  console.error(`[api:error] requestId=${requestId ?? 'none'}`, err);
  return c.json(
    {
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
        ...(requestId ? { requestId } : {}),
      },
    },
    500,
  );
}

export function notFoundHandler(c: Context) {
  const requestId = c.get('requestId') as string | undefined;
  return c.json(
    {
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: `Route ${c.req.method} ${c.req.path} does not exist`,
        ...(requestId ? { requestId } : {}),
      },
    },
    404,
  );
}
