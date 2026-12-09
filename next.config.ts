import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // El vídeo exclusivo va en private-video (no es público): lo sirve /video/archivo con acceso.
  outputFileTracingIncludes: { "/video/archivo": ["./private-video/**"] },
  images: {
    // Fotos subidas desde el modo edición (Vercel Blob).
    remotePatterns: [{ protocol: "https", hostname: "*.public.blob.vercel-storage.com" }],
  },
};

export default nextConfig;
