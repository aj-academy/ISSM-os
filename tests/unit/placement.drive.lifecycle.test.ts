import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanTransitionDrive,
  assertDraftEditable,
  assertDriveSchedule,
  assertDriveUpdatable,
  canTransitionDrive,
} from "@/lib/placement/drive-lifecycle";

describe("placement drive lifecycle", () => {
  it("allows DRAFT to OPEN", () => {
    expect(canTransitionDrive("DRAFT", "OPEN")).toBe(true);
    expect(() => assertCanTransitionDrive("DRAFT", "OPEN")).not.toThrow();
  });

  it("rejects DRAFT to COMPLETED", () => {
    expect(canTransitionDrive("DRAFT", "COMPLETED")).toBe(false);
    expect(() => assertCanTransitionDrive("DRAFT", "COMPLETED")).toThrow(AppError);
  });

  it("allows OPEN to REGISTRATION_CLOSED", () => {
    expect(canTransitionDrive("OPEN", "REGISTRATION_CLOSED")).toBe(true);
  });

  it("rejects OPEN to COMPLETED", () => {
    expect(canTransitionDrive("OPEN", "COMPLETED")).toBe(false);
    expect(() => assertCanTransitionDrive("OPEN", "COMPLETED")).toThrow(AppError);
  });

  it("allows REGISTRATION_CLOSED to IN_PROGRESS", () => {
    expect(canTransitionDrive("REGISTRATION_CLOSED", "IN_PROGRESS")).toBe(true);
  });

  it("allows IN_PROGRESS to COMPLETED", () => {
    expect(canTransitionDrive("IN_PROGRESS", "COMPLETED")).toBe(true);
  });

  it("treats COMPLETED as terminal", () => {
    expect(canTransitionDrive("COMPLETED", "OPEN")).toBe(false);
    expect(canTransitionDrive("COMPLETED", "CANCELLED")).toBe(false);
    expect(() => assertCanTransitionDrive("COMPLETED", "OPEN")).toThrow(AppError);
  });

  it("treats CANCELLED as terminal", () => {
    expect(canTransitionDrive("CANCELLED", "OPEN")).toBe(false);
    expect(canTransitionDrive("CANCELLED", "DRAFT")).toBe(false);
    expect(() => assertCanTransitionDrive("CANCELLED", "OPEN")).toThrow(AppError);
  });

  it("rejects material editing of a non-DRAFT drive", () => {
    expect(() => assertDraftEditable("DRAFT")).not.toThrow();
    expect(() => assertDraftEditable("OPEN")).toThrow(AppError);
    expect(() => assertDraftEditable("COMPLETED")).toThrow(AppError);
  });

  it("allows requirement updates on DRAFT or OPEN, not later statuses", () => {
    expect(() => assertDriveUpdatable("DRAFT")).not.toThrow();
    expect(() => assertDriveUpdatable("OPEN")).not.toThrow();
    expect(() => assertDriveUpdatable("REGISTRATION_CLOSED")).toThrow(AppError);
    expect(() => assertDriveUpdatable("IN_PROGRESS")).toThrow(AppError);
    expect(() => assertDriveUpdatable("COMPLETED")).toThrow(AppError);
  });

  it("enforces OPEN schedule requirements", () => {
    expect(() =>
      assertDriveSchedule({
        registrationOpensAt: null,
        registrationDeadline: null,
        driveStartAt: null,
        driveEndAt: null,
        requireOpenFields: true,
      }),
    ).toThrow(AppError);

    expect(() =>
      assertDriveSchedule({
        registrationOpensAt: "2099-12-01T10:00:00.000Z",
        registrationDeadline: "2099-12-10T10:00:00.000Z",
        driveStartAt: "2099-12-12T10:00:00.000Z",
        driveEndAt: "2099-12-13T10:00:00.000Z",
        requireOpenFields: true,
        now: new Date("2026-09-15T00:00:00.000Z"),
      }),
    ).not.toThrow();

    expect(() =>
      assertDriveSchedule({
        registrationOpensAt: "2020-01-01T10:00:00.000Z",
        registrationDeadline: "2020-01-02T10:00:00.000Z",
        driveStartAt: "2020-01-03T10:00:00.000Z",
        driveEndAt: null,
        requireOpenFields: true,
        now: new Date("2026-09-15T00:00:00.000Z"),
      }),
    ).toThrow(AppError);
  });
});
