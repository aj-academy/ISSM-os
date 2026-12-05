"use client";

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import {
  AlertTriangle,
  Archive,
  Ban,
  Check,
  Eye,
  FileText,
  FolderOpen,
  History,
  Lock,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Upload,
  Download,
  ExternalLink,
  UserCheck,
  UserX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { IssmSpinner } from "@/components/ux/issm-loader";
import { cn } from "@/lib/utils";

const ICONS = {
  view: Eye,
  edit: Pencil,
  archive: Archive,
  restore: RotateCcw,
  delete: Trash2,
  enable: UserCheck,
  disable: UserX,
  open: ExternalLink,
  academic: FileText,
  documents: FolderOpen,
  publish: Send,
  lock: Lock,
  submit: Check,
  approve: Check,
  reject: Ban,
  upload: Upload,
  download: Download,
  history: History,
  setup: Play,
  warning: AlertTriangle,
  replace: RefreshCw,
} as const;

export type AcademicActionIcon = keyof typeof ICONS;

export type AcademicActionTone =
  | "neutral"
  | "edit"
  | "view"
  | "delete"
  | "enable"
  | "disable"
  | "approve"
  | "reject"
  | "warning";

const TONE_BY_ICON: Partial<Record<AcademicActionIcon, AcademicActionTone>> = {
  edit: "edit",
  view: "view",
  open: "view",
  academic: "view",
  documents: "view",
  download: "view",
  history: "view",
  delete: "delete",
  reject: "reject",
  enable: "enable",
  restore: "enable",
  approve: "approve",
  submit: "approve",
  publish: "approve",
  disable: "disable",
  archive: "disable",
  warning: "warning",
  setup: "edit",
  replace: "edit",
  upload: "edit",
};

const TONE_CLASS: Record<AcademicActionTone, string> = {
  neutral: "",
  edit:
    "border-[var(--issm-info)]/35 text-[var(--issm-info)] hover:bg-[var(--issm-info-soft)] hover:text-[var(--issm-info)]",
  view: "",
  delete: "",
  enable:
    "border-emerald-300/60 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800",
  disable:
    "border-amber-300/60 text-amber-700 hover:bg-amber-50 hover:text-amber-800",
  approve:
    "border-emerald-300/60 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800",
  reject:
    "border-[var(--issm-danger)]/35 text-[var(--issm-danger)] hover:bg-[var(--issm-danger-soft)] hover:text-[var(--issm-danger)]",
  warning:
    "border-amber-300/60 text-amber-700 hover:bg-amber-50 hover:text-amber-800",
};

function resolveTone(
  icon: AcademicActionIcon,
  tone?: AcademicActionTone,
): AcademicActionTone {
  return tone ?? TONE_BY_ICON[icon] ?? "neutral";
}

function toneVariant(
  tone: AcademicActionTone,
): ComponentProps<typeof Button>["variant"] {
  if (tone === "delete" || tone === "reject") return "destructive";
  return "outline";
}

type SharedProps = {
  label: string;
  icon: AcademicActionIcon;
  className?: string;
  disabled?: boolean;
  /** Optional semantic override; defaults from icon. */
  tone?: AcademicActionTone;
  /** Machine-readable action key for tests / analytics (e.g. VIEW, SCHEDULE). */
  "data-action"?: string;
  /** Immutable record identity. Never a table index. */
  "data-record-id"?: string;
};

export function AcademicIconAction({
  label,
  icon,
  onClick,
  disabled,
  className,
  tone,
  variant,
  type = "button",
  loading = false,
  "data-action": dataAction,
  "data-record-id": recordId,
}: SharedProps & {
  onClick?: () => void;
  variant?: ComponentProps<typeof Button>["variant"];
  type?: "button" | "submit";
  loading?: boolean;
}) {
  const Icon = ICONS[icon];
  const resolvedTone = resolveTone(icon, tone);
  const resolvedVariant = variant ?? toneVariant(resolvedTone);
  return (
    <Button
      type={type}
      size="row"
      variant={resolvedVariant}
      disabled={disabled || loading}
      loading={false}
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-busy={loading || undefined}
      data-action={dataAction}
      data-record-id={recordId}
      className={cn(
        "h-8 w-8 min-h-8 min-w-8 px-0",
        TONE_CLASS[resolvedTone],
        className,
      )}
    >
      {loading ? (
        <IssmSpinner className="text-current" />
      ) : (
        <Icon className="h-4 w-4" aria-hidden />
      )}
      <span className="sr-only">{label}</span>
    </Button>
  );
}

export function AcademicIconLink({
  label,
  icon,
  href,
  className,
  tone,
  variant,
  "data-action": dataAction,
  "data-record-id": recordId,
}: SharedProps & {
  href: string;
  variant?: ComponentProps<typeof Button>["variant"];
}) {
  const Icon = ICONS[icon];
  const resolvedTone = resolveTone(icon, tone);
  const resolvedVariant = variant ?? toneVariant(resolvedTone);
  return (
    <Button
      asChild
      size="row"
      variant={resolvedVariant}
      className={cn(
        "h-8 w-8 min-h-8 min-w-8 px-0",
        TONE_CLASS[resolvedTone],
        className,
      )}
    >
      <Link
        href={href}
        aria-label={label}
        title={label}
        data-action={dataAction}
        data-record-id={recordId}
      >
        <Icon className="h-4 w-4" aria-hidden />
        <span className="sr-only">{label}</span>
      </Link>
    </Button>
  );
}

/**
 * Compact row-action cluster. Prefer primary order: Edit → View → Delete,
 * then optional Enable/Disable and additional authorized actions.
 */
export function AcademicIconActions({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex flex-nowrap items-center justify-end gap-1",
        className,
      )}
    >
      {children}
    </div>
  );
}
