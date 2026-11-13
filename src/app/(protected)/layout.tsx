import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isAppError } from "@/lib/errors/app-error";
import { loginPathForNext, safeAppPath } from "@/lib/modules/paths";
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
      const headerStore = await headers();
      const pathname = safeAppPath(headerStore.get("x-issm-pathname"), "");
      const login = loginPathForNext(pathname || null);
      if (!pathname || pathname === login) {
        redirect(login);
      }
      redirect(`${login}?next=${encodeURIComponent(pathname)}`);
    }
    redirect("/unauthorized");
  }

  return children;
}
