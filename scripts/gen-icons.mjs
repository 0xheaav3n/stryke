// Génère l'icône « maskable » (Android), les icônes des raccourcis et les écrans de lancement iPhone
// à partir de public/icons/icon-512.png. À relancer seulement si l'icône change : node scripts/gen-icons.mjs
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const BG = "#0a0a0b";
const LIME = "#c5f368";
const src = "public/icons/icon-512.png";
mkdirSync("public/icons/splash", { recursive: true });

// maskable : l'icône dans la zone sûre (80 %), fond plein jusqu'aux bords
const inner = await sharp(src).resize(410, 410).toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: BG } }).composite([{ input: inner, gravity: "center" }]).png().toFile("public/icons/icon-maskable-512.png");

// raccourcis (appui long sur l'icône) : pictogramme lime sur fond sombre
const glyph = {
  billet: '<path d="M14 26a6 6 0 0 0 0-12V10h36v4a6 6 0 0 0 0 12v4H14z" transform="translate(0 12)" fill="none" stroke="LIME" stroke-width="4" stroke-linejoin="round"/><path d="M32 24v16" stroke="LIME" stroke-width="4" stroke-dasharray="4 4"/>',
  paris: '<rect x="10" y="18" width="44" height="28" rx="6" fill="none" stroke="LIME" stroke-width="4"/><circle cx="32" cy="32" r="6" fill="none" stroke="LIME" stroke-width="4"/>',
  direct: '<circle cx="32" cy="32" r="6" fill="LIME"/><path d="M20 20a17 17 0 0 0 0 24M44 20a17 17 0 0 1 0 24M13 13a27 27 0 0 0 0 38M51 13a27 27 0 0 1 0 38" fill="none" stroke="LIME" stroke-width="4" stroke-linecap="round"/>',
  recherche: '<circle cx="28" cy="28" r="14" fill="none" stroke="LIME" stroke-width="4"/><path d="M38 38l12 12" stroke="LIME" stroke-width="5" stroke-linecap="round"/>',
};
for (const [name, g] of Object.entries(glyph)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${BG}"/>${g.replaceAll("LIME", LIME)}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(`public/icons/shortcut-${name}.png`);
}

// écrans de lancement iPhone (portrait) : fond sombre, logo au centre
const SPLASH = [
  [1320, 2868, 3], [1206, 2622, 3], [1290, 2796, 3], [1179, 2556, 3], [1284, 2778, 3], [1170, 2532, 3], [1125, 2436, 3], [1242, 2688, 3], [828, 1792, 2], [750, 1334, 2],
];
for (const [w, h] of SPLASH) {
  const size = Math.round(w * 0.28);
  const logo = await sharp(src).resize(size, size).toBuffer();
  await sharp({ create: { width: w, height: h, channels: 4, background: BG } }).composite([{ input: logo, gravity: "center" }]).png({ compressionLevel: 9 }).toFile(`public/icons/splash/${w}x${h}.png`);
}
console.log("icônes générées");
