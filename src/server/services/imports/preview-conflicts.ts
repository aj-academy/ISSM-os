import "server-only";

import { runBoundedPool } from "@/lib/imports/bounded-pool";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";

const LOOKUP_CHUNK = 100;
const LOOKUP_CONCURRENCY = 5;

type RoleRow = { user_id: string; roles: { code?: string } | Array<{ code?: string }> | null };

/**
 * Early warning for emails that clearly belong to staff or to another institution.
 * It never clears an account for use: `createStudent` repeats every ownership check
 * when the row is imported. If this lookup fails, preview continues without it.
 */
export async function findPreviewAccountConflicts(
  institutionId: string,
  emails: string[],
): Promise<Map<string, string>> {
  const conflicts = new Map<string, string>();
  const unique = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += LOOKUP_CHUNK) chunks.push(unique.slice(i, i + LOOKUP_CHUNK));
  try {
    const service = createServiceRoleClient({ requestTimeoutMs: 10_000 });
    await runBoundedPool(chunks, LOOKUP_CONCURRENCY, async (chunk) => {
      const users = await service.from("users").select("id, email, institution_id").in("email", chunk);
      if (users.error) throw users.error;
      const accounts = users.data ?? [];
      if (accounts.length === 0) return;
      const ids = accounts.map((row) => String(row.id));
      const [faculty, roles, moduleRoles] = await Promise.all([
        service.from("faculty_profiles").select("user_id").in("user_id", ids),
        service.from("user_roles").select("user_id, roles(code)").in("user_id", ids),
        service.from("user_module_roles").select("user_id, roles(code)").in("user_id", ids),
      ]);
      const failed = faculty.error ?? roles.error ?? moduleRoles.error;
      if (failed) throw failed;
      const staff = new Set((faculty.data ?? []).map((row) => String(row.user_id)));
      for (const row of [...(roles.data ?? []), ...(moduleRoles.data ?? [])] as unknown as RoleRow[]) {
        const codes = Array.isArray(row.roles) ? row.roles : [row.roles];
        if (codes.some((role) => role?.code && role.code !== "STUDENT")) staff.add(String(row.user_id));
      }
      for (const account of accounts) {
        const email = String(account.email).toLowerCase();
        if (String(account.institution_id ?? "") !== institutionId) {
          conflicts.set(
            email,
            "This email is already associated with an account in another institution. Use a different email.",
          );
        } else if (staff.has(String(account.id))) {
          conflicts.set(
            email,
            "This email belongs to an existing staff account and cannot be registered as a student. Use the student's own email.",
          );
        }
      }
    });
  } catch (error) {
    logger.error("Import preview account check failed", {
      code: (error as { code?: string } | null)?.code ?? "LOOKUP_FAILED",
    });
  }
  return conflicts;
}
