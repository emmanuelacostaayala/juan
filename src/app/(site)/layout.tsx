import Header from "@/components/Header";
import Footer from "@/components/Footer";
import ContentProvider from "@/components/cms/ContentProvider";
import { getSiteContent } from "@/lib/content";

// Los textos e imágenes editados desde el modo edición se leen de la base de
// datos. Al publicar se refresca al instante; si no, como mucho cada minuto.
export const revalidate = 60;

export default async function SiteLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const content = await getSiteContent();
  return (
    <ContentProvider initial={content}>
      <Header />
      {children}
      <Footer />
    </ContentProvider>
  );
}
