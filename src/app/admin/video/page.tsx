import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getVideoFile } from "@/lib/video-file";
import { currentExclusiveVideo } from "@/lib/video";
import VideoAdmin from "./VideoAdmin";

export const dynamic = "force-dynamic";

export default async function AdminVideoPage() {
  if (!(await getSession())) redirect("/admin/login");
  const file = await getVideoFile();
  const v = currentExclusiveVideo();
  return <VideoAdmin current={file ? { name: file.name, updatedAt: file.updatedAt } : null} activeTitle={v.title} />;
}
