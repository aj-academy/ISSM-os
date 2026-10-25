import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  counsellorDiscussionNotePatch,
  discussionInterestLabel,
  discussionScheduleTransition,
  feeDiscussionNotePatch,
} from "@/lib/admissions/discussion-notes";
import {
  admissionCounsellorDiscussionSaveSchema,
  admissionFeeDiscussionSaveSchema,
} from "@/lib/validation/admissions";

const APP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";

describe("R3 counsellor discussion notes", () => {
  it("completes with an interest dropdown value and remarks, without a recommendation", () => {
    const parsed = admissionCounsellorDiscussionSaveSchema.parse({
      applicationId: APP,
      interestLevel: "High",
      remarks: "Ready to proceed",
      complete: true,
    });
    expect(parsed.interestLevel).toBe("HIGH");
    expect(parsed.remarks).toBe("Ready to proceed");
    expect(parsed.recommendation).toBeUndefined();
    expect(parsed.concerns).toBeUndefined();
    expect(parsed.nextActionNotes).toBeUndefined();
  });

  it("rejects completion when interest is missing or still historical free text", () => {
    const missing = admissionCounsellorDiscussionSaveSchema.safeParse({
      applicationId: APP,
      remarks: "Note only",
      recommendation: "Proceed",
      complete: true,
    });
    expect(missing.success).toBe(false);
    const historical = admissionCounsellorDiscussionSaveSchema.safeParse({
      applicationId: APP,
      interestLevel: "Exploring",
      complete: true,
    });
    expect(historical.success).toBe(false);
  });

  it("keeps a historical draft value without erasing omitted columns", () => {
    const parsed = admissionCounsellorDiscussionSaveSchema.parse({
      applicationId: APP,
      interestLevel: "Exploring",
      remarks: "",
      complete: false,
    });
    const patch = counsellorDiscussionNotePatch({
      interestLevel: parsed.interestLevel,
      concerns: parsed.concerns,
      recommendation: parsed.recommendation,
      nextActionNotes: parsed.nextActionNotes,
      remarks: parsed.remarks,
    });
    expect(patch.interest_level).toBe("Exploring");
    expect(patch.remarks).toBeNull();
    expect(patch).not.toHaveProperty("concerns");
    expect(patch).not.toHaveProperty("recommendation");
    expect(patch).not.toHaveProperty("next_action_notes");
    expect(discussionInterestLabel("Exploring")).toBe("Exploring");
    expect(discussionInterestLabel("MEDIUM")).toBe("Medium");
  });

  it("leaves a scheduled discussion scheduled when the notes form omits the schedule", () => {
    expect(
      discussionScheduleTransition({
        existingStatus: "SCHEDULED",
        existingScheduledAt: "2026-11-02T04:30:00.000Z",
        scheduledAtProvided: false,
        scheduledAt: null,
        complete: false,
        cancel: false,
      }),
    ).toEqual({
      status: "SCHEDULED",
      scheduledAt: "2026-11-02T04:30:00.000Z",
    });
  });
});

describe("R4 fee discussion notes", () => {
  it("stores interest beside remarks and still requires the agreed amount", () => {
    const parsed = admissionFeeDiscussionSaveSchema.parse({
      applicationId: APP,
      interestLevel: "LOW",
      remarks: "Family asked for a scholarship",
      proposedAmount: "100000",
      agreedAmount: "90000",
      scholarshipNotes: "10 percent",
      paymentPlanNotes: "Two instalments",
      complete: true,
    });
    expect(parsed.interestLevel).toBe("LOW");
    expect(parsed.agreedAmount).toBe(90000);
    expect(
      feeDiscussionNotePatch({
        interestLevel: parsed.interestLevel,
        remarks: parsed.remarks,
      }),
    ).toEqual({
      interest_level: "LOW",
      remarks: "Family asked for a scholarship",
    });
  });

  it("does not treat remarks as an agreed amount", () => {
    const parsed = admissionFeeDiscussionSaveSchema.safeParse({
      applicationId: APP,
      interestLevel: "HIGH",
      remarks: "Paid in full",
      complete: true,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((issue) => issue.path.join(".") === "agreedAmount")).toBe(
        true,
      );
      expect(parsed.error.issues.some((issue) => issue.path.join(".") === "remarks")).toBe(false);
    }
  });

  it("accepts a historical completed shape that has an agreed amount and no interest", () => {
    const parsed = admissionFeeDiscussionSaveSchema.parse({
      applicationId: APP,
      agreedAmount: 120000,
      remarks: "Earlier agreement",
      complete: true,
    });
    expect(parsed.interestLevel).toBeUndefined();
    expect(parsed.agreedAmount).toBe(120000);
    expect(feeDiscussionNotePatch({ remarks: parsed.remarks })).not.toHaveProperty("interest_level");
  });
});

describe("discussion form layout", () => {
  const counsellor = readFileSync(
    path.resolve("src/components/admissions/application-counsellor-panel.tsx"),
    "utf8",
  );
  const fee = readFileSync(
    path.resolve("src/components/admissions/application-fee-panel.tsx"),
    "utf8",
  );

  it("shows only interest and remarks on the counsellor form", () => {
    expect(counsellor).toContain("DiscussionInterestSelect");
    expect(counsellor).toContain('name="remarks"');
    expect(counsellor).toContain("grid-cols-1 gap-3 sm:grid-cols-2");
    expect(counsellor).not.toContain('name="concerns"');
    expect(counsellor).not.toContain('name="recommendation"');
    expect(counsellor).not.toContain('name="nextActionNotes"');
    expect(counsellor).not.toContain("placeholder=\"e.g. High");
  });

  it("separates fee notes from financial details on a stacking grid", () => {
    expect(fee).toContain("Discussion notes");
    expect(fee).toContain("Financial details");
    expect(fee).toContain("DiscussionInterestSelect");
    expect(fee).toContain('name="agreedAmount"');
    expect(fee).toContain('name="proposedAmount"');
    expect(fee).toContain('name="scholarshipNotes"');
    expect(fee).toContain('name="paymentPlanNotes"');
    expect(fee).toContain("grid-cols-1 gap-3 sm:grid-cols-2");
    const notesAt = fee.indexOf("Discussion notes");
    const financialAt = fee.indexOf("Financial details");
    const remarksAt = fee.indexOf('name="remarks"');
    const agreedAt = fee.indexOf('name="agreedAmount"');
    expect(notesAt).toBeLessThan(remarksAt);
    expect(remarksAt).toBeLessThan(financialAt);
    expect(financialAt).toBeLessThan(agreedAt);
  });
});

describe("discussion interest migration", () => {
  const dir = path.resolve("supabase/migrations");
  const file = "20261028120000_admissions_discussion_interest_notes.sql";
  const sql = readFileSync(path.join(dir, file), "utf8");

  it("uses one new version and leaves stored rows and audit history untouched", () => {
    const versions = readdirSync(dir)
      .filter((name) => /^\d{14}_.+\.sql$/.test(name))
      .map((name) => name.slice(0, 14));
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions).toContain("20261028120000");
    expect(sql).not.toMatch(/\bupdate\s+public\.admission_/i);
    expect(sql).not.toMatch(/\bdelete\s+from\b/i);
    expect(sql).not.toMatch(/admission_applications|admission_offers|admission_interviews/i);
    expect(sql).not.toMatch(/row level security|create policy/i);
  });

  it("stops requiring recommendation while historical completed rows remain valid", () => {
    expect(sql).toContain(
      "coalesce(interest_level in ('HIGH', 'MEDIUM', 'LOW'), false)",
    );
    expect(sql).toContain("length(btrim(coalesce(recommendation, ''))) > 0");
    expect(sql).not.toContain(
      "and length(btrim(coalesce(recommendation, ''))) > 0\n    )",
    );
  });

  it("adds nullable fee interest without replacing the agreed-amount rule", () => {
    expect(sql).toContain("add column if not exists interest_level text");
    expect(sql).toContain("interest_level is null");
    expect(sql).not.toContain("admission_fee_discussions_lifecycle_check");
    expect(sql).not.toContain("agreed_amount is not null");
  });
});
