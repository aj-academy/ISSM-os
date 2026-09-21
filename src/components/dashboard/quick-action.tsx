import Link from "next/link";
import { Button } from "@/components/ui/button";

export function QuickAction({
  href,
  label,
  variant = "default",
}: {
  href: string;
  label: string;
  variant?: "default" | "outline";
}) {
  return (
    <Button asChild size="compact" variant={variant}>
      <Link href={href}>{label}</Link>
    </Button>
  );
}
