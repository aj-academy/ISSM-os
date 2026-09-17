import type { ReactNode } from "react";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminLayout({ children }: { children: ReactNode }) {
  await guardGlobalSuperAdminRoute();
  return children;
}
