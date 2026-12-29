/**
 * Couleurs d'un club tirées de son écusson (pixels RGBA d'une petite image) : la couleur vive la plus présente,
 * puis une seconde couleur nettement différente. Le blanc, le noir et les gris ne comptent que faute de mieux.
 */

export type Rgb = [number, number, number];

const hex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

function hsl([r, g, b]: Rgb) {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

const distance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Couleurs dominantes (1 ou 2, en « #rrggbb »), ou [] si l'image est vide. */
export function dominantColors(rgba: ArrayLike<number>): string[] {
  const buckets = new Map<string, { n: number; sum: Rgb }>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3]! < 160) continue; // transparent
    const c: Rgb = [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!];
    const k = c.map((v) => v >> 5).join(","); // 8 niveaux par canal
    const b = buckets.get(k) ?? { n: 0, sum: [0, 0, 0] as Rgb };
    b.n++;
    b.sum = [b.sum[0] + c[0], b.sum[1] + c[1], b.sum[2] + c[2]];
    buckets.set(k, b);
  }
  const total = [...buckets.values()].reduce((a, b) => a + b.n, 0);
  if (!total) return [];
  const colors = [...buckets.values()]
    .map((b) => ({ n: b.n, rgb: b.sum.map((v) => v / b.n) as Rgb }))
    .map((c) => ({ ...c, ...hsl(c.rgb) }))
    .filter((c) => c.n / total >= 0.02);
  const vivid = (c: { s: number; l: number }) => c.s >= 0.3 && c.l >= 0.12 && c.l <= 0.85;
  const ranked = [...colors.filter(vivid).sort((a, b) => b.n - a.n), ...colors.filter((c) => !vivid(c)).sort((a, b) => b.n - a.n)];
  const first = ranked[0];
  if (!first) return [];
  const second = ranked.find((c) => c !== first && distance(c.rgb, first.rgb) > 90);
  return [hex(first.rgb), ...(second ? [hex(second.rgb)] : [])];
}

const rgbOf = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
export const luminance = (h: string) => {
  const [r, g, b] = rgbOf(h).map((v) => v / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

const NEUTRAL_HOME = "#9aa0a6";
const NEUTRAL_AWAY = "#5f6368";

/**
 * Couleurs d'affichage des deux équipes sur fond noir : la principale si elle se voit (ni presque noire),
 * sinon la secondaire ; l'équipe à l'extérieur prend sa secondaire si les deux se ressemblent trop.
 */
export function displayColors(home: string[], away: string[]): { home: string; away: string } {
  const visible = (c: string) => luminance(c) >= 0.07;
  const pick = (cs: string[], fallback: string) => cs.find(visible) ?? fallback;
  const h = pick(home, NEUTRAL_HOME);
  let a = pick(away, NEUTRAL_AWAY);
  if (distance(rgbOf(h), rgbOf(a)) < 70) a = away.filter(visible).find((c) => distance(rgbOf(h), rgbOf(c)) >= 70) ?? (h === NEUTRAL_AWAY ? NEUTRAL_HOME : NEUTRAL_AWAY);
  return { home: h, away: a };
}
