import { describe, expect, it } from "vitest";
import { attendanceMarkSchema } from "@/lib/validation/placement";

describe("placement drive attendance validation", () => {
  it("accepts drive, student, and PRESENT/ABSENT status", () => {
    const present = attendanceMarkSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      studentId: "22222222-2222-4222-8222-222222222222",
      status: "PRESENT",
    });
    const absent = attendanceMarkSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      studentId: "22222222-2222-4222-8222-222222222222",
      status: "ABSENT",
      reason: "Marked late from hall list",
      remarks: "Gate entry verified",
    });
    expect(present.success).toBe(true);
    expect(absent.success).toBe(true);
  });

  it("rejects academic attendance statuses and strips browser identity fields", () => {
    const invalid = attendanceMarkSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      studentId: "22222222-2222-4222-8222-222222222222",
      status: "LATE",
    });
    const spoofed = attendanceMarkSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      studentId: "22222222-2222-4222-8222-222222222222",
      status: "PRESENT",
      institutionId: "33333333-3333-4333-8333-333333333333",
      markedByUserId: "44444444-4444-4444-8444-444444444444",
      actorUserId: "55555555-5555-4555-8555-555555555555",
      registrationId: "66666666-6666-4666-8666-666666666666",
    });
    expect(invalid.success).toBe(false);
    expect(spoofed.success).toBe(true);
    if (spoofed.success) {
      expect(spoofed.data).not.toHaveProperty("institutionId");
      expect(spoofed.data).not.toHaveProperty("markedByUserId");
      expect(spoofed.data).not.toHaveProperty("actorUserId");
      expect(spoofed.data).not.toHaveProperty("registrationId");
      expect(spoofed.data.studentId).toBe("22222222-2222-4222-8222-222222222222");
    }
  });
});
