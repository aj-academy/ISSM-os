import Link from "next/link";
import { superAdminNavLinks } from "@/lib/navigation/academics-admin-links";

/** @deprecated Sidebar navigation is rendered by IssmAppShell. Kept for legacy imports. */
export function SuperAdminNav({
  current,
}: {
  current: (typeof superAdminNavLinks)[number]["key"];
}) {
  return (
    <nav className="hidden" aria-hidden data-current={current}>
      {superAdminNavLinks.map((link) => (
        <Link key={link.href} href={link.href}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}

export { superAdminNavLinks };
