import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { placementContactDisplay } from "@/lib/placement/student-dataset";
import { studentContactActions, telUrl } from "@/lib/placement/company-contact";

describe("placement student contact display", () => {
  it("shows Not provided for missing contacts", () => {
    expect(placementContactDisplay(null)).toBe("Not provided");
    expect(placementContactDisplay("")).toBe("Not provided");
    expect(placementContactDisplay("  ")).toBe("Not provided");
    expect(placementContactDisplay("9876543210")).toBe("9876543210");
  });

  it("maps RPC contact keys in the operator dataset service without placement-owned storage", () => {
    const service = readFileSync(
      path.join(process.cwd(), "src/server/services/placement/student-dataset.ts"),
      "utf8",
    );
    expect(service).toContain("officialEmail: asText(row.officialEmail)");
    expect(service).toContain("mobile: asText(row.mobile)");
    expect(service).toContain("requirePlacementOperator");
    expect(service).not.toMatch(/insert into public\.placement_student_.*mobile/i);
  });

  it("builds safe contact links without inventing sends", () => {
    expect(telUrl("9876543210")).toBe("tel:+919876543210");
    const actions = studentContactActions({
      email: "sample.student@example.test",
      mobile: "9876543210",
    });
    expect(actions.email?.href).toBe("mailto:sample.student@example.test");
    expect(actions.phone?.href).toBe("tel:+919876543210");
  });
});
