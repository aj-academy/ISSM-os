"use client";

import type { LucideIcon } from "lucide-react";
import {
  BadgeCheck,
  BarChart3,
  Bell,
  BookOpen,
  BookUser,
  Boxes,
  BriefcaseBusiness,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ChartNoAxesCombined,
  CircleUser,
  ClipboardCheck,
  ClipboardList,
  Copy,
  FileArchive,
  FileCheck2,
  FileStack,
  FileWarning,
  FolderOpen,
  GraduationCap,
  IdCard,
  KeyRound,
  LayoutDashboard,
  ListTodo,
  Lock,
  Mail,
  Megaphone,
  MessagesSquare,
  Network,
  Phone,
  Plug,
  School,
  ScrollText,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Users,
  UsersRound,
  Workflow,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Shared Lucide map for Admissions, Placements, and Academics sidebars.
 * Keep feature → icon stable across roles (same feature = same icon).
 */
const ICON_MAP: Record<string, LucideIcon> = {
  LayoutDashboard,
  BookUser,
  Building2,
  BriefcaseBusiness,
  ChartNoAxesCombined,
  ChartNoAxesColumnIncreasing,
  Users,
  ClipboardList,
  ClipboardCheck,
  Copy,
  Phone,
  FileStack,
  FileArchive,
  FileCheck2,
  FileWarning,
  FolderOpen,
  ShieldCheck,
  GraduationCap,
  CalendarCheck,
  CalendarDays,
  MessagesSquare,
  BadgeCheck,
  UserCheck,
  Plug,
  Upload,
  Workflow,
  BarChart3,
  UsersRound,
  Settings,
  Shield,
  School,
  BookOpen,
  Network,
  ListTodo,
  Megaphone,
  Bell,
  Mail,
  Send,
  CircleUser,
  KeyRound,
  IdCard,
  Lock,
  ScrollText,
  Boxes,
  Trash2,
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
