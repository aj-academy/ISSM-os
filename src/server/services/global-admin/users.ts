import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type DirectoryUser = {
  id: string;
  email: string;
  full_name: string;
  status: string;
};

export async function listInstitutionUsers(limit = 100): Promise<DirectoryUser[]> {
  await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("users")
    .select("id, email, full_name, status")
    .order("full_name", { ascending: true })
    .limit(limit);

  if (error) {
    logger.error("Failed to list users for GSA directory", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  return (data ?? []) as DirectoryUser[];
}
