import type { Metadata, Viewport } from "next";
import { APP_NAME, APP_TAGLINE } from "@/lib/config";
// Polices auto-hébergées (aucune requête externe : l'app reste locale et privée)
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./globals.css";
import { OPENING_GATE, Opening } from "@/components/brand/opening";
import { LaunchCover } from "@/components/brand/launch-cover";

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: `${APP_TAGLINE} — analyse football, IA multi-agents locale et bankroll fictive.`,
  applicationName: APP_NAME,
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "black-translucent" },
  // Balise historique encore lue par iOS pour ouvrir l'app en plein écran depuis l'écran d'accueil.
  other: { "apple-mobile-web-app-capable": "yes" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#090b0d",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full antialiased" suppressHydrationWarning>
      <head>
        {/* avant le premier rendu : pas de cinématique si elle a déjà été vue ou si l'appareil réduit les animations */}
        <script dangerouslySetInnerHTML={{ __html: OPENING_GATE }} />
      </head>
      <body className="min-h-full">
        <Opening />
        {children}
        <LaunchCover />
      </body>
    </html>
  );
}
