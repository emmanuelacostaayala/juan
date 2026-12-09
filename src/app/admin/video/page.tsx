import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getVideoFile } from "@/lib/video-file";
import { currentExclusiveVideo } from "@/lib/video";
import { getVideoStats } from "@/lib/video-stats";
import VideoAdmin from "./VideoAdmin";
import VideoStatsPanel from "./VideoStatsPanel";

export const dynamic = "force-dynamic";

export default async function AdminVideoPage() {
  if (!(await getSession())) redirect("/admin/login");
  const file = await getVideoFile();
  const v = currentExclusiveVideo();
  const stats = await getVideoStats(v.id);
  return (
    <>
      <VideoAdmin current={file ? { name: file.name, updatedAt: file.updatedAt } : null} activeTitle={v.title} />
      <VideoStatsPanel title={v.title} stats={stats} />
    </>
  );
}
