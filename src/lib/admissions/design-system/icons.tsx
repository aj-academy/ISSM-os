import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BadgeCheck,
  Bell,
  Briefcase,
  ClipboardCheck,
  ClipboardList,
  FileCheck2,
  FileText,
  Filter,
  Handshake,
  Import,
  LayoutDashboard,
  Mail,
  MessageCircle,
  Phone,
  Search,
  Settings,
  ShieldCheck,
  Upload,
  UserRound,
  Users,
  Plug,
  CalendarClock,
  BarChart3,
} from "lucide-react";

/**
 * Canonical Lucide mapping for Admissions chrome / actions.
 * Prefer these over ad-hoc icon picks so Prompt 03+ screens stay consistent.
 * WhatsApp/message icon is present for UI affordance only — no send integration in this wave.
 */
export const ADMISSIONS_ICONS = {
  dashboard: LayoutDashboard,
  leads: Users,
  applications: ClipboardList,
  phone: Phone,
  message: MessageCircle,
  email: Mail,
  followUp: CalendarClock,
  assessment: ClipboardCheck,
  interview: Briefcase,
  documents: FileText,
  offers: FileCheck2,
  confirmation: BadgeCheck,
  handover: Handshake,
  reports: BarChart3,
  settings: Settings,
  integrations: Plug,
  staff: UserRound,
  notifications: Bell,
  filter: Filter,
  search: Search,
  import: Import,
  upload: Upload,
  security: ShieldCheck,
  activity: Activity,
} as const satisfies Record<string, LucideIcon>;

export type AdmissionsIconName = keyof typeof ADMISSIONS_ICONS;

export function AdmissionsIcon({
  name,
  className,
  "aria-hidden": ariaHidden = true,
}: {
  name: AdmissionsIconName;
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}) {
  const Icon = ADMISSIONS_ICONS[name];
  return <Icon className={className ?? "h-4 w-4"} aria-hidden={ariaHidden} />;
}
