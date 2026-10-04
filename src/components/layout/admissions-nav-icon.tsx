"use client";

import type { LucideIcon } from "lucide-react";
import {
  BadgeCheck,
  BarChart3,
  BookUser,
  BriefcaseBusiness,
  Building2,
  CalendarCheck,
  ChartNoAxesCombined,
  ClipboardList,
  FileStack,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  Plug,
  Settings,
  Shield,
  ShieldCheck,
  Upload,
  UserCheck,
  Users,
  UsersRound,
  Workflow,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ICON_MAP: Record<string, LucideIcon> = {
  LayoutDashboard,
  BookUser,
  Building2,
  BriefcaseBusiness,
  ChartNoAxesCombined,
  Users,
  ClipboardList,
  FileStack,
  FolderOpen,
  ShieldCheck,
  GraduationCap,
  CalendarCheck,
  BadgeCheck,
  UserCheck,
  Plug,
  Upload,
  Workflow,
  BarChart3,
  UsersRound,
  Settings,
  Shield,
};

export function AdmissionsNavIcon({
  name,
  className,
}: {
  name?: string;
  className?: string;
}) {
  const Icon = (name && ICON_MAP[name]) || LayoutDashboard;
  return <Icon className={cn("h-4 w-4 shrink-0", className)} aria-hidden strokeWidth={1.75} />;
}
