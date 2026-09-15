import Link from "next/link";

const links = [
  { href: "/super-admin", label: "Dashboard", key: "dashboard" },
  { href: "/super-admin/academic", label: "Academic Masters", key: "academic" },
  { href: "/super-admin/students", label: "Students", key: "students" },
  { href: "/super-admin/faculty", label: "Faculty", key: "faculty" },
  { href: "/super-admin/mappings", label: "Mappings", key: "mappings" },
  { href: "/super-admin/pending-mappings", label: "Pending Mappings", key: "pending" },
  { href: "/super-admin/scopes", label: "Scopes", key: "scopes" },
  { href: "/super-admin/timetable", label: "Timetable", key: "timetable" },
  { href: "/super-admin/notifications", label: "Notifications", key: "notifications" },
  { href: "/super-admin/delivery", label: "Delivery", key: "delivery" },
  { href: "/super-admin/email", label: "Email", key: "email" },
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
