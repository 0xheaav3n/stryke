import type { Metadata, Viewport } from "next";
import { APP_NAME, APP_TAGLINE } from "@/lib/config";
// Polices auto-hébergées (aucune requête externe : l'app reste locale et privée)
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./globals.css";
import { OPENING_GATE, Opening } from "@/components/brand/opening";
import { LaunchCover } from "@/components/brand/launch-cover";
import { THEME_GATE } from "@/components/theme/theme";

// écrans de lancement de l'app installée sur iPhone (largeur, hauteur en pixels, densité), générés par scripts/gen-icons.mjs
const SPLASH: [number, number, number][] = [
  [1320, 2868, 3], [1206, 2622, 3], [1290, 2796, 3], [1179, 2556, 3], [1284, 2778, 3], [1170, 2532, 3], [1125, 2436, 3], [1242, 2688, 3], [828, 1792, 2], [750, 1334, 2],
];

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: `${APP_TAGLINE} — analyse football, IA multi-agents locale et bankroll fictive.`,
  applicationName: APP_NAME,
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "black-translucent", startupImage: SPLASH.map(([w, h, r]) => ({ url: `/icons/splash/${w}x${h}.png`, media: `(device-width: ${w / r}px) and (device-height: ${h / r}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)` })) },
  // Balise historique encore lue par iOS pour ouvrir l'app en plein écran depuis l'écran d'accueil.
  other: { "apple-mobile-web-app-capable": "yes" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f5f2" },
    { media: "(prefers-color-scheme: dark)", color: "#090b0d" },
  ],
};

const MUTE_ALL = `(function(){try{var P=HTMLMediaElement.prototype;var stop=function(m){try{m.muted=true;m.volume=0;m.pause();}catch(e){}};P.play=function(){stop(this);return Promise.resolve();};document.addEventListener("play",function(e){if(e.target instanceof HTMLMediaElement)stop(e.target);},true);["AudioContext","webkitAudioContext"].forEach(function(k){var A=window[k];if(!A)return;A.prototype.resume=function(){return Promise.resolve();};var M=function(o){var c=new A(o);try{c.suspend();}catch(e){}return c;};M.prototype=A.prototype;window[k]=M;});}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full antialiased" suppressHydrationWarning>
      <head>
        {/* thème choisi (clair ou sombre), appliqué avant le premier rendu */}
        <script dangerouslySetInnerHTML={{ __html: THEME_GATE }} />
        {/* avant le premier rendu : pas de cinématique si elle a déjà été vue ou si l'appareil réduit les animations */}
        <script dangerouslySetInnerHTML={{ __html: OPENING_GATE }} />
        {/* Stryke est muet : tout son ou vidéo qui tenterait de jouer sur la page est coupé aussitôt */}
        <script dangerouslySetInnerHTML={{ __html: MUTE_ALL }} />
      </head>
      <body className="min-h-full">
        <Opening />
        {children}
        <LaunchCover />
      </body>
    </html>
  );
}
