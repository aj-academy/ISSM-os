import { uniqueUserIds } from "@/lib/timetable/resolve";

export function selectActiveRecipientIds(users: Array<{ id: string; status: string }>) {
  return uniqueUserIds(users.filter((user) => user.status === "ACTIVE").map((user) => user.id));
}
