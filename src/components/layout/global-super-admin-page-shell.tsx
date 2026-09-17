import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SessionUser } from "@/server/authz/require-user";

export function GlobalSuperAdminPageShell({
  session,
  title,
  sidebarCurrent,
  description,
  children,
}: {
  session: SessionUser;
  title: string;
  sidebarCurrent: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <DashboardShell
      title={title}
      roleLabel="Global Super Admin"
      productLabel="Global Platform"
      userName={session.user.full_name}
      sidebarCurrent={sidebarCurrent}
      pageSubtitle="Global Super Admin"
    >
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          {children ? <CardContent>{children}</CardContent> : null}
        </Card>
      </div>
    </DashboardShell>
  );
}
