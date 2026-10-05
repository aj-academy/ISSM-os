import { describe, expect, it } from "vitest";
import {
  FORM_CANONICAL_PRESETS,
  FORM_QUESTION_TYPE_PRESETS,
  questionFromPreset,
  questionsFingerprint,
} from "@/lib/admissions/form-question-presets";

describe("form question presets", () => {
  it("builds typed questions from presets with mapping defaults", () => {
    const email = questionFromPreset(
      FORM_QUESTION_TYPE_PRESETS.find((p) => p.id === "email")!,
      0,
    );
    expect(email.question_type).toBe("EMAIL");
    expect(email.mapping_key).toBe("EMAIL");
    expect(email.required).toBe(true);

    const fullName = questionFromPreset(
      FORM_CANONICAL_PRESETS.find((p) => p.id === "full_name")!,
      1,
    );
    expect(fullName.mapping_key).toBe("FULL_NAME");
    expect(fullName.label).toMatch(/name/i);
  });

  it("fingerprints questions for dirty-state detection", () => {
    const a = questionFromPreset(FORM_QUESTION_TYPE_PRESETS[0]!, 0);
    const b = { ...a, label: "Changed" };
    expect(questionsFingerprint([a])).not.toBe(questionsFingerprint([b]));
    expect(questionsFingerprint([a])).toBe(questionsFingerprint([{ ...a }]));
  });
});
