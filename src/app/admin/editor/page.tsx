import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";

// Acceso directo al modo edición de la web (lo usa el botón «Admin web» de EME).
export const dynamic = "force-dynamic";

export default async function AdminEditorPage() {
  const session = await getSession();
  redirect(session ? "/?editar=1" : "/admin/login?next=editor");
}
