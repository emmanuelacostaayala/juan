import { NextResponse, type NextRequest } from "next/server";
import { cancelNews4ResendOnce, testScheduledOnce, scheduleStatus, sendDueScheduled } from "@/lib/newsletter-send";
import { checkBounces } from "@/lib/newsletter-bounces";
import { getVideoFile } from "@/lib/video-file";
import { applyDueWelcomeVersions } from "@/lib/welcome";

/*
 * Aviso periódico (cada 5 min, desde .github/workflows/newsletter-programada.yml):
 * envía las newsletters programadas cuya hora ya llegó y activa la bienvenida
 * programada que toque. No hace nada más: solo
 * puede enviar lo que se programó en /admin, y nunca dos veces. Si CRON_SECRET
 * está configurado en Vercel, exige «Authorization: Bearer <CRON_SECRET>».
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    await cancelNews4ResendOnce();
    const test = await testScheduledOnce().catch((e) => { console.error("[newsletter] prueba", e); return false; });
    const welcome = await applyDueWelcomeVersions();
    const sent = await sendDueScheduled();
    const pending = await scheduleStatus();
    const bounces = await checkBounces();
    // Estado del vídeo exclusivo (solo si está y cuánto ocupa; nunca su dirección).
    const file = await getVideoFile();
    const video = file ? { size: file.size, updatedAt: file.updatedAt } : null;
    return NextResponse.json({ ok: true, sent, welcome, pending, test, video, bounces });
  } catch (err) {
    console.error("[newsletter] cron failed", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
