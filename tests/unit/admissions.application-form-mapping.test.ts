import { describe, expect, it } from "vitest";
import { mapAnswersToIntakeFields } from "@/lib/admissions/application-form-mapping";

describe("application form field mapping", () => {
  it("maps canonical keys and splits full name", () => {
    const mapped = mapAnswersToIntakeFields(
      [
        { question_key: "name", mapping_key: "FULL_NAME" },
        { question_key: "mobile", mapping_key: "MOBILE" },
        { question_key: "email", mapping_key: "EMAIL" },
        { question_key: "offering", mapping_key: "OFFERING" },
        { question_key: "city", mapping_key: "CITY" },
      ],
      {
        name: "Asha Priya Rao",
        mobile: "9876543210",
        email: "asha@example.com",
        offering: "11111111-1111-4111-8111-111111111111",
        city: "Bengaluru",
      },
    );

    expect(mapped.firstName).toBe("Asha");
    expect(mapped.lastName).toBe("Rao");
    expect(mapped.mobile).toBe("9876543210");
    expect(mapped.email).toBe("asha@example.com");
    expect(mapped.offeringId).toBe("11111111-1111-4111-8111-111111111111");
    expect(mapped.city).toBe("Bengaluru");
  });

  it("keeps custom answers out of canonical columns", () => {
    const mapped = mapAnswersToIntakeFields(
      [
        { question_key: "hobby", mapping_key: null },
        { question_key: "first", mapping_key: "FIRST_NAME" },
        { question_key: "last", mapping_key: "LAST_NAME" },
        { question_key: "mobile", mapping_key: "MOBILE" },
      ],
      {
        hobby: "Chess",
        first: "Ravi",
        last: "Kumar",
        mobile: "9988776655",
      },
    );
    expect(mapped.firstName).toBe("Ravi");
    expect(mapped.lastName).toBe("Kumar");
    expect(JSON.stringify(mapped)).not.toContain("Chess");
  });
});
