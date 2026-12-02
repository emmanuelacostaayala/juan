import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import AdminLoginForm from "./AdminLoginForm";

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  // ?next=editor → al entrar, va directo al modo edición de la web.
  const raw = (await searchParams).next;
  const next = raw === "editor" || raw === "material" ? raw : undefined;
  const session = await getSession();
  if (session) redirect(next === "editor" ? "/?editar=1" : next === "material" ? "/admin/material" : "/admin");
  return <AdminLoginForm next={next} />;
}
