import { cn } from "@/lib/utils";

export type IntegrationProviderIconKind =
  | "meta"
  | "google"
  | "sheets"
  | "api"
  | "portal"
  | "other"
  | "whatsapp"
  | "mail"
  | "phone"
  | "pay";

const ICON_SURFACE: Record<IntegrationProviderIconKind, string> = {
  meta: "bg-[var(--issm-blue)]/12 text-[var(--issm-blue)]",
  google: "bg-[var(--issm-amber)]/14 text-[var(--issm-amber)]",
  sheets: "bg-[var(--issm-green)]/14 text-[var(--issm-green)]",
  api: "bg-[var(--issm-navy)]/10 text-[var(--issm-navy)]",
  portal: "bg-[var(--issm-brand)]/12 text-[var(--issm-brand-dark)]",
  other: "bg-[var(--issm-bg)] text-[var(--issm-muted)]",
  whatsapp: "bg-[var(--issm-green)]/16 text-[var(--issm-green)]",
  mail: "bg-[var(--issm-blue)]/12 text-[var(--issm-blue)]",
  phone: "bg-[var(--issm-navy)]/10 text-[var(--issm-navy)]",
  pay: "bg-[var(--issm-amber)]/16 text-[var(--issm-amber)]",
};

function Glyph({ icon }: { icon: IntegrationProviderIconKind }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: "h-5 w-5",
    "aria-hidden": true as const,
  };

  switch (icon) {
    case "meta":
      return (
        <svg {...common}>
          <path d="M7.5 15.5c1.2-3.8 2.4-7.5 4.5-7.5s3.3 3.7 4.5 7.5" />
          <path d="M4 14c1.5-4.5 3.2-8.5 5.5-8.5 1.4 0 2.5 1.6 3.5 4" />
          <path d="M20 14c-1.5-4.5-3.2-8.5-5.5-8.5-1.4 0-2.5 1.6-3.5 4" />
        </svg>
      );
    case "google":
      return (
        <svg {...common}>
          <path d="M12 11.5v2.8h6.3A6.3 6.3 0 1 1 12 5.7a6.1 6.1 0 0 1 4.3 1.7l2-2A9 9 0 1 0 12 21a8.8 8.8 0 0 0 8.8-7.7c0-.5 0-1.1-.1-1.8H12Z" />
        </svg>
      );
    case "sheets":
      return (
        <svg {...common}>
          <rect x="4.5" y="3.5" width="15" height="17" rx="2" />
          <path d="M8 8h8M8 12h8M8 16h5" />
        </svg>
      );
    case "api":
      return (
        <svg {...common}>
          <path d="M8 8 4.5 12 8 16" />
          <path d="M16 8 19.5 12 16 16" />
          <path d="M13.5 6.5 10.5 17.5" />
        </svg>
      );
    case "portal":
      return (
        <svg {...common}>
          <path d="M4.5 10.5 12 4.5l7.5 6V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19v-8.5Z" />
          <path d="M10 20.5v-6h4v6" />
        </svg>
      );
    case "whatsapp":
      return (
        <svg {...common}>
          <path d="M12 4.5a7.5 7.5 0 0 0-6.5 11.2L4.5 19.5l4-1A7.5 7.5 0 1 0 12 4.5Z" />
          <path d="M9.2 10.2c.3-.5.6-.5.9-.5h.3c.2 0 .4 0 .5.4l.7 1.7c.1.2 0 .4-.1.6l-.4.5c-.1.1-.2.3 0 .5.3.5.9 1.2 1.8 1.7.5.3.7.2.9 0l.6-.7c.2-.2.4-.2.6-.1l1.6.7c.3.1.4.3.4.5v.4c0 .3-.2.7-.5.9-.5.4-1.3.5-2.2.2-2.2-.7-3.9-2.5-4.8-4.6-.3-.8-.3-1.5 0-2Z" />
        </svg>
      );
    case "mail":
      return (
        <svg {...common}>
          <rect x="3.5" y="6" width="17" height="12" rx="2" />
          <path d="m4.5 8 7.5 5 7.5-5" />
        </svg>
      );
    case "phone":
      return (
        <svg {...common}>
          <path d="M8 4.5h2.2l1.1 3.2-1.4 1.4a11 11 0 0 0 5 5l1.4-1.4 3.2 1.1V18a1.5 1.5 0 0 1-1.5 1.5A12.5 12.5 0 0 1 4.5 7 1.5 1.5 0 0 1 6 5.5H8Z" />
        </svg>
      );
    case "pay":
      return (
        <svg {...common}>
          <rect x="3.5" y="6" width="17" height="12" rx="2" />
          <path d="M3.5 10h17" />
          <path d="M7 14.5h3" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="7.5" />
          <path d="M12 9v3.5l2 1.5" />
        </svg>
      );
  }
}

/** Client-safe provider glyph with a tinted rounded surface (no emoji). */
export function IntegrationProviderIcon({
  icon,
  className,
}: {
  icon: IntegrationProviderIconKind;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--issm-line)]",
        ICON_SURFACE[icon],
        className,
      )}
    >
      <Glyph icon={icon} />
    </span>
  );
}
