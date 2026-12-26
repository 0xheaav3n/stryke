import type { MetadataRoute } from "next";
import { APP_NAME, APP_TAGLINE } from "@/lib/config";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${APP_NAME} · ${APP_TAGLINE}`,
    short_name: APP_NAME,
    description: "Analyse football, IA multi-agents locale et bankroll fictive. Usage privé.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0a0a0b",
    theme_color: "#090b0d",
    lang: "fr",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // appui long sur l'icône (Android ; iPhone ne propose pas ces raccourcis pour les apps web)
    shortcuts: [
      { name: "Billet du jour", short_name: "Billet", url: "/#avis-lab", icons: [{ src: "/icons/shortcut-billet.png", sizes: "192x192", type: "image/png" }] },
      { name: "Mes paris", short_name: "Mes paris", url: "/bankroll#paris-titre", icons: [{ src: "/icons/shortcut-paris.png", sizes: "192x192", type: "image/png" }] },
      { name: "Matchs en direct", short_name: "Direct", url: "/live", icons: [{ src: "/icons/shortcut-direct.png", sizes: "192x192", type: "image/png" }] },
      { name: "Rechercher", short_name: "Rechercher", url: "/recherche", icons: [{ src: "/icons/shortcut-recherche.png", sizes: "192x192", type: "image/png" }] },
    ],
  };
}
