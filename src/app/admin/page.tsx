import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { sql } from "@/lib/db";
import { ensureScheduleColumns } from "@/lib/newsletter-send";
import { getWelcomeMessage, getWelcomeSentToExistingAt, listWelcomeVersions } from "@/lib/welcome";
import { getNewsletterStats } from "@/lib/newsletter-stats";
import AdminDashboard from "./AdminDashboard";

export const dynamic = "force-dynamic";
// Allow newsletter sends to take up to 60s — covers ~240 recipients at the
// 250ms throttle. For larger lists, switch to a transactional email service.
export const maxDuration = 60;

export default async function AdminPage() {
  const session = await getSession();
  if (!session) redirect("/admin/login");

  const subRows = await sql<{ count: number }[]>`
    SELECT COUNT(*)::int AS count FROM subscribers WHERE status = 'active'
  `;
  const subscribers = subRows[0]?.count ?? 0;

  await ensureScheduleColumns();
  const posts = await sql<
    {
      id: number;
      slug: string;
      title: string;
      sent_at: Date | null;
      recipients_count: number | null;
      created_at: Date;
      scheduled_at: Date | null;
      sending_started_at: Date | null;
      body: string;
      cover_image_url: string | null;
    }[]
  >`
    SELECT id, slug, title, sent_at, recipients_count, created_at,
           scheduled_at, sending_started_at, body, cover_image_url
    FROM newsletter_posts
    ORDER BY created_at DESC
    LIMIT 30
  `;

  const stats = await getNewsletterStats();
  const welcome = await getWelcomeMessage();
  const welcomeSentAt = await getWelcomeSentToExistingAt();
  const welcomeVersions = (await listWelcomeVersions()).map((v) => ({
    id: v.id,
    startsAt: new Date(v.starts_at).toISOString(),
    subject: v.subject,
    body: v.body,
  }));

  return (
    <AdminDashboard
      email={session.email}
      subscribers={subscribers}
      posts={posts}
      stats={stats}
      welcome={welcome}
      welcomeSentAt={welcomeSentAt}
      welcomeVersions={welcomeVersions}
    />
  );
}
