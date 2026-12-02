import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getMaterialToken, listEntregas } from "@/lib/material";
import MaterialAdmin from "./MaterialAdmin";

export const dynamic = "force-dynamic";

export default async function AdminMaterialPage() {
  const session = await getSession();
  if (!session) redirect("/admin/login?next=material");
  const [token, entregas] = await Promise.all([getMaterialToken(), listEntregas()]);
  return (
    <MaterialAdmin
      token={token}
      entregas={entregas.map((e) => ({ ...e, created_at: e.created_at.toISOString() }))}
    />
  );
}
