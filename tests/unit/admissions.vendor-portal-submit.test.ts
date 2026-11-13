import { readFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import type { VendorPortalContext } from "@/server/authz/vendor-portal";

vi.mock("server-only", () => ({}));

const h = vi.hoisted(() => ({
  portal: null as VendorPortalContext | null,
  requireError: null as unknown,
  intake: vi.fn(),
  audit: vi.fn(),
  sources: [] as Array<Record<string, unknown>>,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/server/authz/vendor-portal", async () => {
  const actual = await vi.importActual<typeof import("@/server/authz/vendor-portal")>(
    "@/server/authz/vendor-portal",
  );
  return {
    ...actual,
    requireVendorPortalUser: vi.fn(async () => {
      if (h.requireError) throw h.requireError;
      if (!h.portal) throw new AppError("UNAUTHENTICATED", "Sign in required.");
      return h.portal;
    }),
  };
});

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => ({
    from(table: string) {
      if (table === "admission_lead_sources") {
        return {
          select() {
            return {
              eq() {
                return {
                  eq() {
                    return {
                      maybeSingle: async () => ({
                        data: h.sources[0] ?? null,
                        error: null,
                      }),
                    };
                  },
                };
              },
            };
          },
          insert: async (row: Record<string, unknown>) => {
            h.sources.push(row);
            return { error: null };
          },
        };
      }
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    },
  }),
}));

vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: h.audit }));
vi.mock("@/server/services/admissions/lead-intake", () => ({
  processAdmissionLeadIntake: (...args: unknown[]) => h.intake(...args),
}));

import { submitVendorLeadAction } from "@/server/actions/vendor-portal";
import { submitVendorPortalLead } from "@/server/services/admissions/vendor-portal/submit-lead";

function activePortal(): VendorPortalContext {
  return {
    session: {
      user: {
        id: "user-vendor-a",
        institution_id: "inst-a",
        email: "vendor.a@example.com",
        full_name: "Vendor A",
        status: "ACTIVE",
        phone: null,
        disabled_at: null,
        last_login_at: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      roles: [],
      moduleRoles: [],
    },
    institutionId: "inst-a",
    vendor: {
      id: "vendor-a",
      institution_id: "inst-a",
      code: "VP-A",
      name: "Vendor A",
      contact_email: "vendor.a@example.com",
      company_name: null,
      website: null,
      primary_contact_name: "Vendor Contact",
      mobile: "9876543210",
      mobile_canonical: "9876543210",
      notes: null,
      config: {},
      status: "ACTIVE",
      created_by: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    membership: {
      id: "mem-a",
      institution_id: "inst-a",
      vendor_id: "vendor-a",
      user_id: "user-vendor-a",
      status: "ACTIVE",
      invite_email: "vendor.a@example.com",
      invite_status: "SENT",
      invite_requested_at: "2026-01-01T00:00:00Z",
      invite_requested_by: null,
      last_invite_attempt_at: "2026-01-01T00:00:00Z",
      last_invite_error: null,
      invite_accepted_at: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  };
}

function browserLikeForm(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

describe("vendor portal submit P0", () => {
  beforeEach(() => {
    h.portal = activePortal();
    h.requireError = null;
    h.intake.mockReset();
    h.audit.mockReset();
    h.sources = [{ code: "VENDOR_VP_A" }];
  });

  it("authenticated browser FormData (absent optional keys) succeeds without login redirect", async () => {
    h.intake.mockResolvedValue({
      result: "CREATED",
      leadId: "lead-1",
      intakeEventId: "evt-1",
      receiptCode: "VR-TEST-1",
    });

    // /vendor/leads/new does not include offeringId / externalReference → historically FormData.get()=null.
    const fd = browserLikeForm({
      studentName: "Portal Submit Candidate",
      mobile: "9876501111",
      email: "",
      programmeCode: "",
      city: "",
      state: "",
      notes: "",
      vendorReference: "P0-SUBMIT-001",
    });

    const result = await submitVendorLeadAction(fd);

    expect(result.ok).toBe(true);
    expect(String(result.message)).toMatch(/Lead submitted successfully/i);
    expect(h.intake).toHaveBeenCalledTimes(1);
    expect(h.intake.mock.calls[0]![0]).toMatchObject({
      provider: "VENDOR_PORTAL",
      vendorId: "vendor-a",
      institutionId: "inst-a",
      mobile: "9876501111",
    });
  });

  it("rejects unauthenticated submit without creating intake", async () => {
    h.portal = null;
    h.requireError = new AppError("UNAUTHENTICATED", "Sign in required.");

    const result = await submitVendorLeadAction(
      browserLikeForm({ studentName: "X", mobile: "9876501112" }),
    );

    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/sign in/i);
    expect(h.intake).not.toHaveBeenCalled();
  });

  it("rejects suspended vendor submit", async () => {
    h.requireError = new AppError("FORBIDDEN", "Your vendor access has been suspended.");

    const result = await submitVendorLeadAction(
      browserLikeForm({ studentName: "X", mobile: "9876501113" }),
    );

    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/suspended/i);
    expect(h.intake).not.toHaveBeenCalled();
  });

  it("cannot spoof vendor/institution via form fields", async () => {
    h.intake.mockResolvedValue({
      result: "CREATED",
      leadId: "lead-2",
      intakeEventId: "evt-2",
      receiptCode: "VR-TEST-2",
    });

    const fd = browserLikeForm({
      studentName: "Spoof Attempt",
      mobile: "9876501114",
      institutionId: "inst-evil",
      vendorId: "vendor-evil",
      vendor_id: "vendor-evil",
    });

    await submitVendorLeadAction(fd);

    const payload = h.intake.mock.calls[0]![0] as {
      institutionId: string;
      vendorId: string;
    };
    expect(payload.institutionId).toBe("inst-a");
    expect(payload.vendorId).toBe("vendor-a");
  });

  it("accepted submission reaches intake processor with linked lead_id contract", async () => {
    h.intake.mockResolvedValue({
      result: "CREATED",
      leadId: "lead-linked",
      existingLeadId: null,
      intakeEventId: "evt-3",
      receiptCode: "VR-TEST-3",
    });

    const submitted = await submitVendorPortalLead(
      {
        studentName: "Linked Lead",
        mobile: "9876501115",
        email: null,
        offeringId: null,
        externalReference: null,
      },
      activePortal(),
    );

    expect(submitted.outcome).toBe("ACCEPTED");
    expect(submitted.receiptCode).toBe("VR-TEST-3");
    expect(h.intake).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "VENDOR_PORTAL",
        vendorId: "vendor-a",
      }),
    );
    const intakeResult = await h.intake.mock.results[0]!.value;
    expect(intakeResult).toMatchObject({ result: "CREATED", leadId: "lead-linked" });
  });

  it("duplicate result uses existing intake path once (no parallel lead create)", async () => {
    h.intake.mockResolvedValue({
      result: "DUPLICATE",
      leadId: null,
      existingLeadId: "lead-existing",
      intakeEventId: "evt-dup",
      receiptCode: "VR-TEST-DUP",
    });

    const submitted = await submitVendorPortalLead(
      { studentName: "Dup Candidate", mobile: "9876501116" },
      activePortal(),
    );

    expect(submitted.outcome).toBe("DUPLICATE");
    expect(h.intake).toHaveBeenCalledTimes(1);
    expect(h.intake.mock.calls[0]![0].provider).toBe("VENDOR_PORTAL");
  });

  it("action rethrows Next redirect control-flow instead of mapping to ActionResult", async () => {
    h.intake.mockImplementation(() => {
      const err = new Error("NEXT_REDIRECT");
      (err as { digest?: string }).digest = "NEXT_REDIRECT;replace;/vendor/leads";
      throw err;
    });

    await expect(
      submitVendorLeadAction(
        browserLikeForm({ studentName: "Redirect Candidate", mobile: "9876501117" }),
      ),
    ).rejects.toThrow(/NEXT_REDIRECT/);
  });

  it("guardVendorPortalRoute sends only a missing session to vendor login", () => {
    const source = readFileSync(
      join(process.cwd(), "src/server/authz/vendor-portal.ts"),
      "utf8",
    );
    const settle = readFileSync(
      join(process.cwd(), "src/server/authz/settle-auth-failure.ts"),
      "utf8",
    );
    expect(source).toContain('settleRouteAuthFailure(error, "VENDOR")');
    expect(source).not.toMatch(/redirect\("\/vendor\/login"\)/);
    expect(settle).toMatch(/error\.code === "UNAUTHENTICATED"/);
    expect(settle).toMatch(/throw error/);
    expect(settle).toContain("ACCESS_DENIED_PATH");
  });

  it("submit action coerces FormData via admissionsFormPayload (source contract)", () => {
    const source = readFileSync(
      join(process.cwd(), "src/server/actions/vendor-portal.ts"),
      "utf8",
    );
    expect(source).toContain("admissionsFormPayload");
    expect(source).toContain("isNavigationRedirect");
    expect(source).not.toMatch(/formData\.get\("offeringId"\)/);
    expect(source).not.toMatch(/formData\.get\("externalReference"\)/);
  });
});
