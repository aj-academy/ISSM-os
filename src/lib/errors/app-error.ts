export const APP_ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION_ERROR",
  "CONFLICT",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

const HTTP_STATUS: Record<AppErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 422,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
};

const SAFE_MESSAGES: Record<AppErrorCode, string> = {
  UNAUTHENTICATED: "Sign in required.",
  FORBIDDEN: "You do not have access.",
  NOT_FOUND: "Not found.",
  VALIDATION_ERROR: "Please check the submitted information.",
  CONFLICT: "This action conflicts with an existing record.",
  RATE_LIMITED: "Too many attempts. Please try again later.",
  INTERNAL_ERROR: "Something went wrong. Please try again.",
};

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly httpStatus: number;
  readonly safeMessage: string;
  readonly fieldErrors?: Record<string, string>;

  constructor(
    code: AppErrorCode,
    message?: string,
    options?: { fieldErrors?: Record<string, string>; cause?: unknown },
  ) {
    super(message ?? SAFE_MESSAGES[code], { cause: options?.cause });
    this.name = "AppError";
    this.code = code;
    this.httpStatus = HTTP_STATUS[code];
    this.safeMessage = message ?? SAFE_MESSAGES[code];
    this.fieldErrors = options?.fieldErrors;
  }
}

export function toSafeClientError(error: unknown): {
  code: AppErrorCode;
  message: string;
  httpStatus: number;
  fieldErrors?: Record<string, string>;
} {
  if (error instanceof AppError) {
    return {
      code: error.code,
      message: error.safeMessage,
      httpStatus: error.httpStatus,
      fieldErrors: error.fieldErrors,
    };
  }

  return {
    code: "INTERNAL_ERROR",
    message: SAFE_MESSAGES.INTERNAL_ERROR,
    httpStatus: 500,
  };
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
