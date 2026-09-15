export function DashboardLoading({ label }: { label: string }) {
  return <p className="p-8 text-sm text-muted-foreground">{label}</p>;
}

export function DashboardError({ message }: { message: string }) {
  return <p className="text-sm text-destructive">{message}</p>;
}

export function DashboardUnconfigured() {
  return <p className="text-sm text-muted-foreground">Database is not configured.</p>;
}
