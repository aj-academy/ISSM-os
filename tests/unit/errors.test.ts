import { describe, expect, it } from "vitest";
import { AppError, toSafeClientError } from "@/lib/errors/app-error";

describe("safe errors", () => {
  it("maps known codes to safe HTTP statuses", () => {
    expect(new AppError("UNAUTHENTICATED").httpStatus).toBe(401);
    expect(new AppError("FORBIDDEN").httpStatus).toBe(403);
    expect(new AppError("NOT_FOUND").httpStatus).toBe(404);
    expect(new AppError("VALIDATION_ERROR").httpStatus).toBe(422);
    expect(new AppError("CONFLICT").httpStatus).toBe(409);
    expect(new AppError("RATE_LIMITED").httpStatus).toBe(429);
    expect(new AppError("INTERNAL_ERROR").httpStatus).toBe(500);
  });

  it("does not leak internal error details to clients", () => {
    const safe = toSafeClientError(new Error("relation users does not exist"));
    expect(safe.code).toBe("INTERNAL_ERROR");
    expect(safe.message).not.toContain("relation");
    expect(safe.message).not.toContain("users");
  });
});
