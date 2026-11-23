"use client";

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import {
  Archive,
  Eye,
  FileText,
  FolderOpen,
  Lock,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  Upload,
  Download,
  ExternalLink,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const ICONS = {
  view: Eye,
  edit: Pencil,
  archive: Archive,
  restore: RotateCcw,
  delete: Trash2,
  open: ExternalLink,
  academic: FileText,
  documents: FolderOpen,
  publish: Send,
  lock: Lock,
  submit: Check,
  upload: Upload,
  download: Download,
} as const;

export type AcademicActionIcon = keyof typeof ICONS;

type SharedProps = {
  label: string;
  icon: AcademicActionIcon;
  className?: string;
  disabled?: boolean;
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
  variant = "outline",
  type = "button",
  "data-action": dataAction,
  "data-record-id": recordId,
}: SharedProps & {
  onClick?: () => void;
  variant?: ComponentProps<typeof Button>["variant"];
  type?: "button" | "submit";
}) {
  const Icon = ICONS[icon];
  return (
    <Button
      type={type}
      size="row"
      variant={variant}
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      title={label}
      data-action={dataAction}
      data-record-id={recordId}
      className={cn("h-8 w-8 px-0", className)}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      <span className="sr-only">{label}</span>
    </Button>
  );
}

export function AcademicIconLink({
  label,
  icon,
  href,
  className,
  variant = "outline",
  "data-action": dataAction,
  "data-record-id": recordId,
}: SharedProps & {
  href: string;
  variant?: ComponentProps<typeof Button>["variant"];
}) {
  const Icon = ICONS[icon];
  return (
    <Button asChild size="row" variant={variant} className={cn("h-8 w-8 px-0", className)}>
      <Link href={href} aria-label={label} title={label} data-action={dataAction} data-record-id={recordId}>
        <Icon className="h-3.5 w-3.5" aria-hidden />
        <span className="sr-only">{label}</span>
      </Link>
    </Button>
  );
}

export function AcademicIconActions({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("inline-flex flex-nowrap items-center justify-end gap-1", className)}>
      {children}
    </div>
  );
}
