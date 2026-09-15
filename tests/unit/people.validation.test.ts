import { describe, expect, it } from "vitest";
import { facultyInputSchema, studentInputSchema } from "@/lib/validation/people";

describe("student and faculty validation", () => {
  it("STU-01 accepts a valid student identity", () => {
    const result = studentInputSchema.safeParse({
      registerNumber: " STU-1001 ",
      fullName: "  Test Student A  ",
      officialEmail: "  Student.A@ISSM.example  ",
      mobile: " 9876543210 ",
      status: "ACTIVE",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.registerNumber).toBe("STU-1001");
      expect(result.data.fullName).toBe("Test Student A");
      expect(result.data.officialEmail).toBe("student.a@issm.example");
      expect(result.data.mobile).toBe("9876543210");
    }
  });

  it("does not rewrite register number characters", () => {
    const result = studentInputSchema.safeParse({
      registerNumber: "ISSM/24-001",
      fullName: "Test Student A",
      officialEmail: "a@example.com",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.registerNumber).toBe("ISSM/24-001");
    }
  });

  it("FAC-01 accepts a valid faculty identity", () => {
    const result = facultyInputSchema.safeParse({
      employeeId: " EMP-2001 ",
      fullName: "Test Faculty A",
      officialEmail: "Faculty.A@ISSM.example",
      phone: "",
      department: "  Commerce  ",
      designation: "Assistant Professor",
      status: "ACTIVE",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.employeeId).toBe("EMP-2001");
      expect(result.data.officialEmail).toBe("faculty.a@issm.example");
      expect(result.data.phone).toBeNull();
      expect(result.data.department).toBe("Commerce");
    }
  });

  it("rejects invalid official email", () => {
    expect(
      studentInputSchema.safeParse({
        registerNumber: "STU-1",
        fullName: "Test",
        officialEmail: "not-an-email",
      }).success,
    ).toBe(false);
  });
});
