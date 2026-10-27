/**
 * Regression: activateAdmissionsStudentForAcademicsAction must forward
 * batchId and semesterId (and sectionId) to the handover service.
 * Production UAT failed with "Select an academic batch, semester, and section."
 * when the action dropped those fields at the action/service boundary.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const activateAdmissionsStudentForAcademics = vi.hoisted(() => vi.fn());
const getAcademicsAdmissionsHandover = vi.hoisted(() => vi.fn());
const revalidatePath = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePath(...args),
}));

vi.mock("@/server/services/academic-mapping/admissions-handover", () => ({
  activateAdmissionsStudentForAcademics: (...args: unknown[]) =>
    activateAdmissionsStudentForAcademics(...args),
  getAcademicsAdmissionsHandover: (...args: unknown[]) =>
    getAcademicsAdmissionsHandover(...args),
}));

import { activateAdmissionsStudentForAcademicsAction } from "@/server/actions/academics-admission-handover";

describe("activateAdmissionsStudentForAcademicsAction parameter forwarding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    activateAdmissionsStudentForAcademics.mockResolvedValue({
      studentProfileId: "profile-1",
      handoverId: "handover-1",
      alreadyCompleted: false,
    });
  });

  it("forwards batchId, semesterId, and sectionId to the activation service", async () => {
    const result = await activateAdmissionsStudentForAcademicsAction({
      confirmationId: "conf-1",
      houseId: "house-1",
      batchId: "B",
      semesterId: "S",
      sectionId: "X",
    });

    expect(result.ok).toBe(true);
    expect(activateAdmissionsStudentForAcademics).toHaveBeenCalledTimes(1);
    expect(activateAdmissionsStudentForAcademics).toHaveBeenCalledWith({
      confirmationId: "conf-1",
      userId: undefined,
      campusId: undefined,
      houseId: "house-1",
      batchId: "B",
      semesterId: "S",
      sectionId: "X",
    });
  });

  it("does not omit batchId or semesterId when the client supplies them", async () => {
    await activateAdmissionsStudentForAcademicsAction({
      confirmationId: "conf-1",
      houseId: "house-1",
      batchId: "batch-uuid",
      semesterId: "semester-uuid",
      sectionId: "section-uuid",
    });

    const forwarded = activateAdmissionsStudentForAcademics.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(forwarded).toMatchObject({
      batchId: "batch-uuid",
      semesterId: "semester-uuid",
      sectionId: "section-uuid",
    });
    expect(Object.prototype.hasOwnProperty.call(forwarded, "batchId")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(forwarded, "semesterId")).toBe(true);
  });
});
