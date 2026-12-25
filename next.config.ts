import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // L'ancienne « AI Room » s'appelle désormais le Lab
  async redirects() {
    return [{ source: "/ai-room", destination: "/lab", permanent: true }];
  },
  // aucune lecture automatique de son ou de vidéo sur les pages de Stryke (ni dans un contenu intégré)
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Permissions-Policy", value: "autoplay=(), microphone=(), camera=()" }] }];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
