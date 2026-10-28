import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { officialTemplateMatchesStage } from "@/lib/admissions/student-communication-permissions";
import { classifyStudentEmailDuplicate } from "@/lib/admissions/manual-student-email-revalidation";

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
    expect(service).toContain("classifyStudentEmailDuplicate");
    expect(service).toContain("second message was not created");
  });

  it("replaces the same actor's pending schedule and still blocks a workflow duplicate", () => {
    const now = Date.parse("2026-10-22T08:00:00.000Z");
    const actor = "actor-1";
    const revised = classifyStudentEmailDuplicate({
      nowMs: now,
      actorUserId: actor,
      jobs: [
        {
          id: "pending-own",
          status: "PENDING",
          trigger_source: "MANUAL",
          idempotency_key: "student-record:abc",
          created_by_user_id: actor,
          created_at: "2026-10-20T08:00:00.000Z",
        },
        {
          id: "sent-own",
          status: "SENT",
          trigger_source: "MANUAL",
          idempotency_key: "student-record:older",
          created_by_user_id: actor,
          created_at: "2026-10-22T07:00:00.000Z",
        },
      ],
    });
    expect(revised).toEqual({ action: "allow", cancelPendingIds: ["pending-own"] });

    const workflow = classifyStudentEmailDuplicate({
      nowMs: now,
      actorUserId: actor,
      jobs: [
        {
          id: "met",
          status: "SENT",
          trigger_source: "MANUAL",
          idempotency_key: "met-invite:1",
          created_by_user_id: "system",
          created_at: "2026-10-22T07:30:00.000Z",
        },
      ],
    });
    expect(workflow.action).toBe("conflict");

    const inFlight = classifyStudentEmailDuplicate({
      nowMs: now,
      actorUserId: actor,
      jobs: [
        {
          id: "sending",
          status: "PROCESSING",
          trigger_source: "MANUAL",
          idempotency_key: "student-record:live",
          created_by_user_id: actor,
          created_at: "2026-10-22T07:59:00.000Z",
        },
      ],
    });
    expect(inFlight.action).toBe("conflict");
  });
});
