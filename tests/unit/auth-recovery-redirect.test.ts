import { describe, expect, it } from "vitest";
import {
  resolveRecoveryNext,
  safeNextFromRedirectTo,
  safeAuthRedirectPath,
} from "@/lib/auth/recovery-callback";

describe("recovery redirect helpers", () => {
  const origins = ["https://one.issm.in", "https://issm.test"];

  it("extracts module next from Production RedirectTo callback URLs", () => {
    const next = safeNextFromRedirectTo(
      "https://one.issm.in/auth/callback?next=%2Freset-password%3Fmodule%3DADMISSIONS",
      origins,
    );
    expect(next).toBe("/reset-password?module=ADMISSIONS");
  });

  it("rejects foreign RedirectTo hosts", () => {
    expect(
      safeNextFromRedirectTo(
        "https://evil.example/auth/callback?next=%2Freset-password%3Fmodule%3DACADEMICS",
        origins,
      ),
    ).toBeNull();
  });

  it("defaults recovery to /reset-password when next is missing", () => {
    expect(
      resolveRecoveryNext({
        nextParam: null,
        redirectToParam: null,
        allowedOrigins: origins,
        otpType: "recovery",
      }),
    ).toBe("/reset-password");
  });

  it("prefers explicit safe next over RedirectTo", () => {
    expect(
      resolveRecoveryNext({
        nextParam: "/reset-password?module=VENDOR",
        redirectToParam:
          "https://one.issm.in/auth/callback?next=%2Freset-password%3Fmodule%3DACADEMICS",
        allowedOrigins: origins,
        otpType: "recovery",
      }),
    ).toBe("/reset-password?module=VENDOR");
  });

  it("collapses nested callback next values", () => {
    expect(safeAuthRedirectPath("/auth/callback?next=/reset-password")).toBe("/");
    expect(safeAuthRedirectPath("/auth/recover?token_hash=x")).toBe("/");
  });
});
