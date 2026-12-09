import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Fotos subidas desde el modo edición (Vercel Blob).
    remotePatterns: [{ protocol: "https", hostname: "*.public.blob.vercel-storage.com" }],
  },
};

export default nextConfig;
