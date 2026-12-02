"use client";

import { useActionState } from "react";
import { entrarMaterialAction } from "@/app/actions/material-pase";
import s from "./material.module.css";

export default function Puerta({ token }: { token: string }) {
  const [state, action, pending] = useActionState(entrarMaterialAction, { error: null });
  return (
    <form action={action} className={s.puerta}>
      <input type="hidden" name="token" value={token} />
      <label htmlFor="codigo">Escribe tu código para ver el material</label>
      <input id="codigo" name="codigo" autoComplete="off" autoFocus required inputMode="text" />
      <button type="submit" disabled={pending}>{pending ? "Entrando…" : "Entrar"}</button>
      {state.error && <p role="alert">{state.error}</p>}
    </form>
  );
}
