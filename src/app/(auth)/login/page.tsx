import { redirect } from "next/navigation";
import { loginPathForNext } from "@/lib/modules/paths";

export default async function LoginAliasPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  redirect(loginPathForNext(next ?? null));
}
