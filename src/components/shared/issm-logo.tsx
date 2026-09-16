import Image from "next/image";
import { cn } from "@/lib/utils";

export function IssmLogo({
  className,
  variant = "sidebar",
}: {
  className?: string;
  variant?: "sidebar" | "login";
}) {
  const width = variant === "login" ? 235 : 74;
  return (
    <Image
      src="/issm-logo.png"
      alt="ISSM College"
      width={width}
      height={Math.round(width * 0.35)}
      className={cn("h-auto w-auto max-w-full", className)}
      priority
    />
  );
}
