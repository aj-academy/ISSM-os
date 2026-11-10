import Image from "next/image";
import { cn } from "@/lib/utils";
import {
  ISSM_INSTITUTION_DISPLAY_NAME,
  ISSM_LOGO_INTRINSIC,
  ISSM_LOGO_PUBLIC_PATH,
} from "@/lib/email/institution-branding";

const ASPECT = ISSM_LOGO_INTRINSIC.height / ISSM_LOGO_INTRINSIC.width;

export function IssmLogo({
  className,
  variant = "sidebar",
}: {
  className?: string;
  variant?: "sidebar" | "login";
}) {
  // Horizontal lockup: keep intrinsic proportions (never stretch/crop).
  // Sidebar width matches CSS `.issm-brand-logo` so Next serves an adequate bitmap.
  // Collapsed sidebars scale this same official asset with object-contain (no crest crop).
  const width = variant === "login" ? 220 : 132;
  const height = Math.round(width * ASPECT);
  return (
    <Image
      src={ISSM_LOGO_PUBLIC_PATH}
      alt={`${ISSM_INSTITUTION_DISPLAY_NAME} logo`}
      width={width}
      height={height}
      className={cn("h-auto w-auto max-w-full object-contain", className)}
      priority
    />
  );
}
