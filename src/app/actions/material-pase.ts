"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_PASE, getMaterialPin, getMaterialToken, paseMaterial, tokensMatch } from "@/lib/material";

export async function entrarMaterialAction(
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  const token = String(formData.get("token") || "");
  const codigo = String(formData.get("codigo") || "").trim();
  const real = await getMaterialToken();
  if (!tokensMatch(token, real)) return { error: "Enlace no válido." };
  const pin = await getMaterialPin();
  if (pin && !tokensMatch(codigo.toLowerCase(), pin.toLowerCase())) {
    await new Promise((r) => setTimeout(r, 800));
    return { error: "Código incorrecto." };
  }
  if (pin) {
    (await cookies()).set(COOKIE_PASE, paseMaterial(real, pin), {
      httpOnly: true, secure: true, sameSite: "lax", path: "/material", maxAge: 60 * 60 * 24 * 365,
    });
  }
  redirect(`/material/${token}`);
}
