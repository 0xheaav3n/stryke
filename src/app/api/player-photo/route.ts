import sharp from "sharp";

/**
 * Photo d'un joueur réduite et mise en cache : l'image TheSportsDB est lue une fois, réduite (WebP, 96 ou 240 px)
 * puis gardée par le navigateur et le CDN pendant un an. Seules les images de TheSportsDB sont acceptées.
 */
const ALLOWED = /^https:\/\/r2\.thesportsdb\.com\/images\/media\/player\/(cutout|thumb)\/[\w.-]+$/;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const u = searchParams.get("u") ?? "";
  const big = searchParams.get("s") === "xl";
  if (!ALLOWED.test(u)) return new Response("image refusée", { status: 400 });
  try {
    const res = await fetch(`${u}/${big ? "small" : "tiny"}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return new Response(null, { status: 404, headers: { "cache-control": "public, max-age=3600" } });
    const out = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize({ width: big ? 240 : 96, withoutEnlargement: true })
      .webp({ quality: 72 })
      .toBuffer();
    return new Response(new Uint8Array(out), {
      headers: { "content-type": "image/webp", "cache-control": "public, max-age=31536000, s-maxage=31536000, immutable" },
    });
  } catch {
    return new Response(null, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
