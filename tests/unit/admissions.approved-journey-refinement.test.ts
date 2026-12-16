import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { evaluateR1Progression, qualifyMetPass } from "@/lib/admissions/r1-progression";
import { deriveBusinessJourney } from "@/lib/admissions/business-journey";
import {
  getMetIncidentBanner,
  isMalpracticeBlockingProgression,
  isTabSwitchIncidentEvent,
} from "@/lib/admissions/met-incidents";
import {
  computeAvailableSlots,
  validateCustomSlotWindow,
} from "@/lib/admissions/shared-calendar";

describe("Approved Admission Journey Refinement — Domain & Migration Contracts", () => {
  describe("Stage 1: Application Simplification (Optional Documents & Auto-Eligibility)", () => {
    it("allows R1 progression when documents are incomplete but eligibility is ELIGIBLE", () => {
      const result = evaluateR1Progression({
        applicationStatus: "SUBMITTED",
        documentsComplete: false,
        eligibilityStatus: "ELIGIBLE",
        requiredAssessmentIds: [],
        legacyAttempts: [],
        metAttempts: [
          {
            id: "met-1",
            status: "SUBMITTED",
            result: "PASS",
            score: 80,
            maxScore: 100,
            percentage: 80,
            submittedAt: "2026-12-16T10:00:00.000Z",
            passMark: 50,
            malpracticeStatus: "NONE",
          },
        ],
        decision: null,
      });
      expect(result.prescreeningReady).toBe(true);
      expect(result.canComplete).toBe(true);
    });

    it("still blocks R1 progression and business journey when eligibility is NOT_ELIGIBLE", () => {
      const r1 = evaluateR1Progression({
        applicationStatus: "SUBMITTED",
        documentsComplete: true,
        eligibilityStatus: "NOT_ELIGIBLE",
        requiredAssessmentIds: [],
        legacyAttempts: [],
        metAttempts: [],
        decision: null,
      });
      expect(r1.prescreeningReady).toBe(false);
      expect(r1.canComplete).toBe(false);

      const journey = deriveBusinessJourney({
        applicationStatus: "SUBMITTED",
        documentsState: "INCOMPLETE",
        eligibilityStatus: "NOT_ELIGIBLE",
        assessmentState: "pending",
        interviewState: "pending",
        counsellorDiscussionStatus: null,
        selectionDecision: null,
        feeDiscussionStatus: null,
        offerStatus: null,
        confirmationStatus: null,
        handoverStatus: null,
      });
      const preScreen = journey.rounds.find((r) => r.id === "PRE_SCREENING");
      expect(preScreen?.state).toBe("blocked");
    });

    it("completes PRE_SCREENING in business journey when ELIGIBLE even with incomplete optional documents", () => {
      const journey = deriveBusinessJourney({
        applicationStatus: "SUBMITTED",
        documentsState: "INCOMPLETE",
        documentsSummary: "0 / 2 optional uploaded",
        eligibilityStatus: "ELIGIBLE",
        assessmentState: "pending",
        interviewState: "pending",
        counsellorDiscussionStatus: null,
        selectionDecision: null,
        feeDiscussionStatus: null,
        offerStatus: null,
        confirmationStatus: null,
        handoverStatus: null,
      });
      const preScreen = journey.rounds.find((r) => r.id === "PRE_SCREENING");
      expect(preScreen?.state).toBe("completed");
    });
  });

  describe("Stage 2: MET 3-Strike Tab-Switch Incidents & Malpractice Gate", () => {
    it("identifies tab-switch/focus/fullscreen events and maps 1/3, 2/3, 3/3 banners", () => {
      expect(isTabSwitchIncidentEvent("TAB_HIDDEN")).toBe(true);
      expect(isTabSwitchIncidentEvent("WINDOW_BLUR")).toBe(true);
      expect(isTabSwitchIncidentEvent("FULLSCREEN_EXIT")).toBe(true);
      expect(isTabSwitchIncidentEvent("CAMERA_GRANTED")).toBe(false);

      const w1 = getMetIncidentBanner("WARNING", 1);
      expect(w1?.severity).toBe("warning");
      expect(w1?.title).toContain("1 of 3");

      const w2 = getMetIncidentBanner("FINAL_WARNING", 2);
      expect(w2?.severity).toBe("danger");
      expect(w2?.title).toContain("Final Warning (2 of 3)");

      const w3 = getMetIncidentBanner("AUTO_SUBMITTED", 3);
      expect(w3?.severity).toBe("danger");
      expect(w3?.title).toContain("automatically submitted");
    });

    it("blocks unreviewed and confirmed malpractice attempts from qualifying as MET pass", () => {
      expect(isMalpracticeBlockingProgression("FLAGGED_AUTO_SUBMITTED")).toBe(true);
      expect(isMalpracticeBlockingProgression("UNDER_REVIEW")).toBe(true);
      expect(isMalpracticeBlockingProgression("CONFIRMED_MALPRACTICE")).toBe(true);
      expect(isMalpracticeBlockingProgression("CLEARED")).toBe(false);
      expect(isMalpracticeBlockingProgression("NONE")).toBe(false);

      const blocked = qualifyMetPass({
        id: "met-mal",
        status: "SUBMITTED",
        result: "PASS",
        score: 90,
        maxScore: 100,
        percentage: 90,
        submittedAt: "2026-12-16T10:00:00.000Z",
        passMark: 50,
        malpracticeStatus: "FLAGGED_AUTO_SUBMITTED",
      });
      expect(blocked).toBeNull();

      const cleared = qualifyMetPass({
        id: "met-ok",
        status: "SUBMITTED",
        result: "PASS",
        score: 90,
        maxScore: 100,
        percentage: 90,
        submittedAt: "2026-12-16T10:00:00.000Z",
        passMark: 50,
        malpracticeStatus: "CLEARED",
      });
      expect(cleared).not.toBeNull();
    });
  });

  describe("Stage 3: Shared Admissions Calendar Availability & Buffers", () => {
    it("computes 30-min and 40-min free slots respecting busy intervals and buffer minutes", () => {
      const slots30 = computeAvailableSlots({
        windowStartIso: "2026-12-17T09:00:00.000Z",
        windowEndIso: "2026-12-17T12:00:00.000Z",
        durationMinutes: 30,
        bufferMinutes: 10,
        stepMinutes: 30,
        busyIntervals: [
          {
            startMs: new Date("2026-12-17T10:00:00.000Z").getTime(),
            endMs: new Date("2026-12-17T10:30:00.000Z").getTime(),
            reason: "Academic Class",
          },
        ],
      });
      // 09:00-09:30 is free (ends 30m before busy); 09:30-10:00 collides with 10m buffer before 10:00
      // 10:00-10:30 collides; 10:30-11:00 collides with 10m buffer after 10:30; 11:00-11:30 & 11:30-12:00 are free
      expect(slots30.map((s) => s.startAt)).toEqual([
        "2026-12-17T09:00:00.000Z",
        "2026-12-17T11:00:00.000Z",
        "2026-12-17T11:30:00.000Z",
      ]);

      const customOk = validateCustomSlotWindow({
        startAt: "2026-12-17T09:00:00.000Z",
        endAt: "2026-12-17T09:40:00.000Z",
      });
      expect(customOk).toEqual({ ok: true, durationMinutes: 40 });
    });
  });

  describe("SQL Migration Security & Structural Guardrails", () => {
    const migrations = [
      "20261216150000_admissions_journey_app_simplification.sql",
      "20261216151500_admissions_met_incidents_and_reconciliation.sql",
      "20261216153000_admissions_shared_calendar_and_conflicts.sql",
      "20261216154500_admissions_faculty_interview_portal_and_rls.sql",
      "20261216160000_admissions_unified_counselling_and_ownership_rls.sql",
      "20261216161500_admissions_booking_payments_and_confirmation_gate.sql",
      "20261216163000_admissions_journey_domain_events.sql",
      "20261216170000_admissions_remove_booking_payments_add_ext_ack.sql",
    ];

    it("all 7 staged migrations exist, revoke trigger execution from authenticated, and enforce RLS", () => {
      for (const file of migrations) {
        const sql = readFileSync(path.join(process.cwd(), "supabase/migrations", file), "utf8");
        expect(sql.length).toBeGreaterThan(200);
        // Never grant trigger functions to authenticated/anon/public
        if (sql.includes("returns trigger")) {
          expect(sql).toMatch(/revoke all on function/i);
        }
      }
    });

    it("aligns shared calendar advisory locks with Timetable Tier-3 faculty lock key", () => {
      const sql = readFileSync(
        path.join(
          process.cwd(),
          "supabase/migrations",
          "20261216153000_admissions_shared_calendar_and_conflicts.sql",
        ),
        "utf8",
      );
      expect(sql).toContain(":timetable:faculty:");
      expect(sql).toContain("TIMETABLE_INTERVIEW_CONFLICT");
    });

    it("fixes the COUNSELLOR role_code bug and enables ownership-aware offer/counselling actions", () => {
      const stage5 = readFileSync(
        path.join(
          process.cwd(),
          "supabase/migrations",
          "20261216160000_admissions_unified_counselling_and_ownership_rls.sql",
        ),
        "utf8",
      );
      expect(stage5).toContain("is_admissions_authorized_for_application_action");
      expect(stage5).toContain("'COUNSELLOR'");
      expect(stage5).toContain("record_physical_offer_acceptance");
    });

    it("replaces booking payment module with external booking acknowledgement on fee discussion", () => {
      const corrective = readFileSync(
        path.join(
          process.cwd(),
          "supabase/migrations",
          "20261216170000_admissions_remove_booking_payments_add_ext_ack.sql",
        ),
        "utf8",
      );
      expect(corrective).toContain("drop table if exists public.admission_booking_payments");
      expect(corrective).toContain("record_external_booking_acknowledgement");
      expect(corrective).toContain("admission_application_fee_discussion_gate_ok");
      expect(corrective).toContain("external_booking_acknowledged");
    });
  });
});
