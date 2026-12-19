"use client";

import type { ComponentProps, ReactNode } from "react";
import {
  Ban,
  Eye,
  Pencil,
  MailCheck,
  Power,
  Shield,
  ShieldCheck,
  UserCog,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const ICONS = {
  view: Eye,
  edit: Pencil,
  resend: MailCheck,
  access: Shield,
  admin: ShieldCheck,
  manage: UserCog,
  activate: Power,
  deactivate: Ban,
  close: X,
} as const;

export type SuperAdminActionIcon = keyof typeof ICONS;

export function SuperAdminIconAction({
  label,
  icon,
  onClick,
  disabled,
  className,
  variant = "outline",
  "data-action": dataAction,
}: {
  label: string;
  icon: SuperAdminActionIcon;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  variant?: ComponentProps<typeof Button>["variant"];
  "data-action"?: string;
}) {
  const Icon = ICONS[icon];
  return (
    <Button
      type="button"
      size="row"
      variant={variant}
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      title={label}
      data-action={dataAction}
      className={cn("h-8 w-8 px-0", className)}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      <span className="sr-only">{label}</span>
    </Button>
  );
}

export function SuperAdminIconActions({ children }: { children: ReactNode }) {
  return (
    <div className="inline-flex flex-nowrap items-center justify-end gap-1">{children}</div>
  );
}
