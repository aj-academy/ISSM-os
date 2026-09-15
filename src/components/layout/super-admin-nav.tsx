import Link from "next/link";
import { academicsPath } from "@/lib/modules/paths";

const links = [
  { href: academicsPath("/academics/super-admin"), label: "Dashboard", key: "dashboard" },
  { href: academicsPath("/academics/super-admin/academic"), label: "Academic Masters", key: "academic" },
  { href: academicsPath("/academics/super-admin/students"), label: "Students", key: "students" },
  { href: academicsPath("/academics/super-admin/faculty"), label: "Faculty", key: "faculty" },
  { href: academicsPath("/academics/super-admin/mappings"), label: "Mappings", key: "mappings" },
  { href: academicsPath("/academics/super-admin/pending-mappings"), label: "Pending Mappings", key: "pending" },
  { href: academicsPath("/academics/super-admin/scopes"), label: "Scopes", key: "scopes" },
  { href: academicsPath("/academics/super-admin/timetable"), label: "Timetable", key: "timetable" },
  { href: academicsPath("/academics/super-admin/notifications"), label: "Notifications", key: "notifications" },
  { href: academicsPath("/academics/super-admin/delivery"), label: "Delivery", key: "delivery" },
  { href: academicsPath("/academics/super-admin/email"), label: "Email", key: "email" },
  {
    href: academicsPath("/academics/super-admin/placement/companies"),
    label: "Companies",
    key: "placement-companies",
  },
  {
    href: academicsPath("/academics/super-admin/placement/drives"),
    label: "Drives",
    key: "placement-drives",
  },
] as const;

export function SuperAdminNav({
  current,
}: {
  current: (typeof links)[number]["key"];
}) {
  return (
    <nav className="flex flex-wrap gap-4 text-sm">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={
            current === link.key
              ? "font-semibold text-primary"
              : "text-muted-foreground hover:text-foreground"
          }
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
