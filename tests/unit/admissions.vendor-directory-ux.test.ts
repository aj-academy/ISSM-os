import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { canManageAdmissionVendors } from "@/lib/admissions/access";
import { canonicalIntakeMobile } from "@/lib/admissions/lead-intake-helpers";
import { nextAdmissionVendorCode } from "@/lib/admissions/vendor-code";

describe("vendor directory professional UX contracts", () => {
  const root = process.cwd();

  it("ships additive migration for contact + invite audit fields", () => {
    const sql = readFileSync(
      join(root, "supabase/migrations/20261101120000_admissions_vendor_directory_fields.sql"),
      "utf8",
    );
    expect(sql).toContain("company_name");
    expect(sql).toContain("website");
    expect(sql).toContain("primary_contact_name");
    expect(sql).toContain("mobile_canonical");
    expect(sql).toContain("invite_status");
    expect(sql).toContain("last_invite_error");
    expect(sql).toContain("NOT_SENT");
    expect(sql).toContain("SENT");
    expect(sql).toContain("FAILED");
    expect(sql).toContain("ACCEPTED");
    expect(sql).toMatch(/never DELIVERED/);
    expect(sql).not.toMatch(/invite_status in \([^)]*DELIVERED/);
    expect(sql).not.toMatch(/\bpassword\b/i);
    expect(sql).not.toMatch(/service.?role/i);
  });

  it("directory UI is modal-based create, not inline giant form", () => {
    const ui = readFileSync(
      join(root, "src/components/admissions/vendors-admin-workspace.tsx"),
      "utf8",
    );
    expect(ui).toContain("Create Vendor");
    expect(ui).toContain("Save & Create Login");
    expect(ui).toContain("Delete Vendor Login?");
    expect(ui).toContain("Retry Invite");
    expect(ui).toContain("Portal Login");
    expect(ui).toContain("Invite Status");
    expect(ui).not.toContain("alert(");
  });

  it("delete account preserves vendor history and guards multi-role identities", () => {
    const source = readFileSync(
      join(root, "src/server/services/admissions/vendor-users.ts"),
      "utf8",
    );
    expect(source).toContain("deleteVendorUserAccount");
    expect(source).toContain("preserved_identity_due_to_other_roles");
    expect(source).toContain("auth.admin.deleteUser");
    expect(source).toContain("admissions_staff_memberships");
    expect(source).toContain("user_module_roles");
  });

  it("password reset uses resetPasswordForEmail (sends mail), not generateLink-only", () => {
    const source = readFileSync(
      join(root, "src/server/services/admissions/vendor-users.ts"),
      "utf8",
    );
    expect(source).toContain("resetPasswordForEmail");
    expect(source).not.toMatch(/generateLink\(\s*\{\s*type:\s*"recovery"/);
  });

  it("keeps Vendor Portal inactive when Auth invite email fails", () => {
    const source = readFileSync(
      join(root, "src/server/services/admissions/vendor-users.ts"),
      "utf8",
    );
    expect(source).toContain('inviteStatus === "FAILED" ? "INACTIVE" : "ACTIVE"');
    expect(source).toContain("Vendor Portal access was not activated");
    expect(source).toContain('invite_status ?? "") !== "FAILED"');
  });

  it("normalizes Indian mobile for vendor directory storage", () => {
    expect(canonicalIntakeMobile("+91 98765 43210")).toBe("9876543210");
    expect(canonicalIntakeMobile("09876543210")).toBe("9876543210");
  });

  it("keeps auto vendor codes sequential", () => {
    expect(nextAdmissionVendorCode(["VP-000009"])).toBe("VP-000010");
  });

  it("denies manager/counsellor vendor admin; allows admissions head path", () => {
    expect(
      canManageAdmissionVendors(["FACULTY"], true, [], "ADMISSIONS_MANAGER"),
    ).toBe(false);
    expect(
      canManageAdmissionVendors(["FACULTY"], true, [], "ADMISSIONS_COUNSELLOR"),
    ).toBe(false);
    expect(
      canManageAdmissionVendors(
        ["MODULE_ADMIN"],
        true,
        [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }],
        null,
      ),
    ).toBe(true);
  });
});
