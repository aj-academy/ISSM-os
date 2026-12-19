"use client";

import type { ReactNode } from "react";
import {
  BookOpen,
  ClipboardList,
  GraduationCap,
  Users,
  UserCheck,
  AlertTriangle,
  Layers,
} from "lucide-react";
import { AdmissionsStatCard } from "@/components/admissions/ui/stat-card";

const ICONS = {
  students: Users,
  faculty: UserCheck,
  programmes: BookOpen,
  enrolments: GraduationCap,
  assessments: ClipboardList,
  attention: AlertTriangle,
  structure: Layers,
} as const;

export type AcademicsCommandKpiIcon = keyof typeof ICONS;

/** Selected Admissions Command Center KPI card — academic metrics only. */
export function AcademicsCommandKpi({
  label,
  value,
  href: _href,
  hint,
  tone = "default",
  icon = "structure",
}: {
  label: string;
  value: string | number | null | undefined;
  href?: string;
  hint?: string;
  tone?: "default" | "brand" | "success" | "warning" | "danger";
  icon?: AcademicsCommandKpiIcon;
}) {
  const Icon = ICONS[icon];
  return (
    <AdmissionsStatCard
      label={label}
      value={value}
      hint={hint}
      tone={tone}
      icon={<Icon className="h-4 w-4" aria-hidden />}
      chevron={false}
      data-testid="academics-command-kpi"
    />
  );
}

export function AcademicsCommandKpiGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>;
}
