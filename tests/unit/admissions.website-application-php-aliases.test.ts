import { describe, expect, it } from "vitest";
import { applyFieldMappings } from "@/lib/admissions/lead-intake-helpers";
import { mergeWithDefaultApplicationMappings } from "@/lib/admissions/website-application-contract";

describe("Application.php field aliases for Website Application API", () => {
  it("maps observed Application.php POST names through default application mappings", () => {
    const mappings = mergeWithDefaultApplicationMappings([]);
    const mapped = applyFieldMappings(
      {
        firstname: "Asha",
        admlstname: "Rao",
        Admemail: "asha.rao@example.com",
        admMblNumber: "9876543210",
        location2: "Alagappa",
        degree: "B.Com",
      },
      mappings,
    );
    expect(mapped).toMatchObject({
      firstName: "Asha",
      lastName: "Rao",
      email: "asha.rao@example.com",
      mobile: "9876543210",
    });
    // University preference is not auto-converted into programme_code.
    expect(mapped.programmeCode).toBeUndefined();
  });

  it("keeps admin mappings authoritative while retaining Application.php aliases for unmapped fields", () => {
    const mappings = mergeWithDefaultApplicationMappings([
      { external_field: "student_phone", issm_field: "mobile" },
    ]);
    const mapped = applyFieldMappings(
      {
        firstname: "Kabir",
        admlstname: "Nair",
        Admemail: "kabir@example.com",
        student_phone: "9811111111",
      },
      mappings,
    );
    expect(mapped.mobile).toBe("9811111111");
    expect(mapped.firstName).toBe("Kabir");
    expect(mapped.email).toBe("kabir@example.com");
  });
});
