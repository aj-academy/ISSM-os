import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/academics/admin/students", label: "All Students", key: "all" },
  {
    href: "/academics/admin/students/handover",
    label: "Confirmed Admissions Intake",
    key: "handover",
  },
  {
    href: "/academics/admin/students/transfers",
    label: "Campus Transfers",
    key: "transfers",
  },
  {
    href: "/academics/admin/students/import",
    label: "Bulk Import",
    key: "import",
  },
] as const;

export function StudentsSectionNav({
  active,
}: {
  active: (typeof TABS)[number]["key"];
}) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-0">
      {TABS.map((tab) => {
        const isActive = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            className={cn(
              "cursor-pointer rounded-t-md px-3 py-2 text-[13px] font-medium transition-colors",
              isActive
                ? "border border-b-0 border-[var(--issm-line)] bg-white text-[var(--issm-ink)]"
                : "text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
