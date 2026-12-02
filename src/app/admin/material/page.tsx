import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { ensureMaterialPin, getMaterialToken, listEntregas } from "@/lib/material";
import MaterialAdmin from "./MaterialAdmin";

export const dynamic = "force-dynamic";

export default async function AdminMaterialPage() {
  const session = await getSession();
  if (!session) redirect("/admin/login?next=material");
  // En serie: la primera llamada crea las tablas y no deben crearse dos veces a la vez.
  const token = await getMaterialToken();
  const entregas = await listEntregas();
  const pin = await ensureMaterialPin();
  return (
    <MaterialAdmin
      token={token}
      pin={pin}
      entregas={entregas.map((e) => ({ ...e, created_at: e.created_at.toISOString() }))}
    />
  );
}
