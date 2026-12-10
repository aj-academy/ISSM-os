import { describe, expect, it } from "vitest";
import { PUBLIC_ENV_KEYS } from "@/lib/env/public";
import { SERVER_ONLY_ENV_KEYS } from "@/lib/env/server-only-keys";

describe("environment separation", () => {
  it("keeps privileged keys off the NEXT_PUBLIC_ prefix", () => {
    for (const key of SERVER_ONLY_ENV_KEYS) {
      expect(key.startsWith("NEXT_PUBLIC_")).toBe(false);
    }
  });

  it("lists only browser-safe public keys", () => {
    expect(PUBLIC_ENV_KEYS).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "NEXT_PUBLIC_APP_URL",
    ]);
  });
});
