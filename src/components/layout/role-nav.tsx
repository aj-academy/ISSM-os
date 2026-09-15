import Link from "next/link";

export function RoleNav({
  links,
  current,
}: {
  links: Array<{ href: string; label: string; key: string }>;
  current: string;
}) {
  return (
    <nav className="flex flex-wrap gap-4 text-sm">
      {links.map((link) => (
        <Link
          key={`${link.key}-${link.href}`}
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
