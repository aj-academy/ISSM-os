import { redirect } from "next/navigation";
import { isAppError } from "@/lib/errors/app-error";
import { requireActiveUser } from "@/server/authz/require-user";

export const dynamic = "force-dynamic";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  try {
    await requireActiveUser();
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      redirect("/login");
    }
    redirect("/unauthorized");
  }

  return children;
}
