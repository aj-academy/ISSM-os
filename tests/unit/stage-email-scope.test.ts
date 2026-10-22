import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { officialTemplateMatchesStage } from "@/lib/admissions/student-communication-permissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("stage-scoped student email", () => {
  it("allows general templates on every stage and official templates only on their stage", () => {
    expect(officialTemplateMatchesStage("LEAD", "FOLLOW_UP")).toBe(true);
    expect(officialTemplateMatchesStage("APPLICATION", "DOCUMENTS_REQUIRED")).toBe(true);
    expect(officialTemplateMatchesStage("MET", "MET_INVITE")).toBe(true);
    expect(officialTemplateMatchesStage("LEAD", "MET_INVITE")).toBe(false);
    expect(officialTemplateMatchesStage("INTERVIEW", "INTERVIEW_SCHEDULED")).toBe(true);
    expect(officialTemplateMatchesStage("MET", "INTERVIEW_SCHEDULED")).toBe(false);
    expect(officialTemplateMatchesStage("OFFER", "OFFER_ISSUED")).toBe(true);
    expect(officialTemplateMatchesStage("ADMISSION", "ADMISSION_CONFIRMED")).toBe(true);
    expect(officialTemplateMatchesStage("OFFER", "FEE_DISCUSSION_SCHEDULED")).toBe(false);
    expect(officialTemplateMatchesStage("ADMISSION", "OFFER_ISSUED")).toBe(false);
  });

  it("places Email beside call and WhatsApp on MET, interview, offer and admission", () => {
    const page = read("src/components/admissions/application-detail.tsx");
    expect(page).toContain('stage="MET"');
    expect(page).toContain('stage="INTERVIEW"');
    expect(page).toContain('stage="OFFER"');
    expect(page).toContain('stage="ADMISSION"');
    expect(page).toContain("WhatsApp");
    expect(page).toContain("tel:");
    const service = read("src/server/services/admissions/communications/student-record-email.ts");
    expect(service).toContain("officialTemplateMatchesStage");
    expect(service).toContain("second message was not created");
  });
});
