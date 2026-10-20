import { describe, expect, it } from "vitest";
import {
  escapePostgrestLike,
  postgrestIlikeOr,
} from "@/lib/search/postgrest-search";

describe("postgrestIlikeOr safe search", () => {
  it("returns null for empty/whitespace", () => {
    expect(postgrestIlikeOr(["email"], "")).toBeNull();
    expect(postgrestIlikeOr(["email"], "   ")).toBeNull();
    expect(postgrestIlikeOr(["email"], undefined)).toBeNull();
  });

  it("escapes special characters that break PostgREST or LIKE", () => {
    const cases = [
      "John",
      "O'Connor",
      "person@example.com",
      "Anne-Marie",
      "Smith, John",
      "Test (QA)",
      "100%",
      "QA_USER",
      "*",
      "  leading  ",
    ];
    for (const raw of cases) {
      const filter = postgrestIlikeOr(["full_name", "email"], raw);
      expect(filter).toBeTruthy();
      expect(filter).not.toMatch(/ilike\.%[^"]*%/);
      expect(filter!).toContain('ilike."%');
      expect(filter!).not.toContain(`ilike.%${raw.trim()}%`);
    }
  });

  it("escapes quotes, percent, underscore, and backslash", () => {
    expect(escapePostgrestLike(`a"b%c_d\\e`)).toBe(`a\\"b\\%c\\_d\\\\e`);
  });

  it("builds quoted or-filter across columns", () => {
    expect(postgrestIlikeOr(["a", "b"], "O'Connor")).toBe(
      'a.ilike."%O\'Connor%",b.ilike."%O\'Connor%"',
    );
  });

  it("escapes comma and parentheses so filter grammar stays intact", () => {
    const filter = postgrestIlikeOr(["name"], "Smith, John (QA)");
    expect(filter).toBe('name.ilike."%Smith, John (QA)%"');
    // Value is quoted so commas inside do not create extra PostgREST or-clauses.
    expect(filter).toMatch(/^name\.ilike\."%Smith, John \(QA\)%"$/);
  });
});
