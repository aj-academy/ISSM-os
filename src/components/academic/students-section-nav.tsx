"use client";

import {
  AcademicsDeskSubnav,
  type AcademicsDeskSubnavItem,
} from "@/components/academics/desk/academics-desk-subnav";

const TAB_HREFS = {
  all: "/academics/admin/students",
  handover: "/academics/admin/students/handover",
  transfers: "/academics/admin/students/transfers",
  import: "/academics/admin/students/import",
} as const;

export function StudentsSectionNav({
  active,
  onAddStudent,
  canAdd = false,
}: {
  active: keyof typeof TAB_HREFS;
  /** Opens existing Add Student modal/flow when provided. */
  onAddStudent?: () => void;
  canAdd?: boolean;
}) {
  const items: AcademicsDeskSubnavItem[] = [
    {
      kind: "action",
      label: "Add Student",
      show: Boolean(canAdd && onAddStudent),
      onClick: onAddStudent,
    },
    {
      kind: "link",
      href: TAB_HREFS.all,
      label: "List Students",
      exact: true,
    },
    {
      kind: "link",
      href: TAB_HREFS.handover,
      label: "Confirmed Admissions Intake",
    },
    {
      kind: "link",
      href: TAB_HREFS.transfers,
      label: "Campus Transfers",
    },
    {
      kind: "link",
      href: TAB_HREFS.import,
      label: "Import Students",
    },
  ];

  // Keep `active` for call-site compatibility; path-based active state is authoritative.
  void active;

  return <AcademicsDeskSubnav items={items} ariaLabel="Students" />;
}
