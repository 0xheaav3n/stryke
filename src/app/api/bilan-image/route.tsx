import { ImageResponse } from "next/og";
import { getWeekReport } from "@/server/services/week";
import { requireAuth } from "@/server/auth/guard";

/** Image partageable du bilan de la semaine (1080 × 1350), avec ou sans les montants. */
export async function GET(req: Request) {
  await requireAuth();
  const url = new URL(req.url);
  const w = url.searchParams.get("w") ?? undefined;
  const hide = url.searchParams.get("hide") === "1";
  const r = await getWeekReport(w, new Date());
  const money = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2).replace(".", ",")} €`;
  const pct = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : ""}${Math.round(x * 100)} %`);
  const D = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
  const title = `Semaine du ${D.format(new Date(`${r.monday}T12:00:00Z`)).replace(/ .*/, "")} au ${D.format(new Date(`${r.sunday}T12:00:00Z`))}`;
  const max = Math.max(1, ...r.perDay.map((d) => Math.abs(d.profit)));
  const lime = "#c5f368";
  const headline = hide ? pct(r.me.roi) : money(r.me.profit);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "linear-gradient(160deg,#1a2112 0%,#0a0a0b 55%)", color: "#f4f4f5", padding: 80, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 30, letterSpacing: 10, fontWeight: 700 }}>
          <div style={{ width: 40, height: 40, background: lime, borderRadius: 8, display: "flex" }} />
          STRYKE
        </div>
        <div style={{ marginTop: 70, fontSize: 30, color: lime, letterSpacing: 4, textTransform: "uppercase", fontWeight: 700 }}>{title}</div>
        <div style={{ marginTop: 18, fontSize: 96, fontWeight: 800, letterSpacing: -3, lineHeight: 1 }}>{r.me.profit > 0 ? "Belle semaine." : r.me.profit < 0 ? "Semaine difficile." : "Semaine à l'équilibre."}</div>
        <div style={{ marginTop: 10, fontSize: 110, fontWeight: 800, color: r.me.profit >= 0 ? lime : "#ff5d5d", letterSpacing: -3 }}>{headline}</div>
        <div style={{ marginTop: 60, display: "flex", gap: 30 }}>
          {[
            ["Moi", `${r.me.won}/${r.me.n}`, `paris gagnés · ${pct(r.me.roi)}`],
            ["Le Lab", `${r.lab.won}/${r.lab.n}`, `pronos passés · ${pct(r.lab.roi)}`],
          ].map(([who, big, sub]) => (
            <div key={who} style={{ flex: 1, display: "flex", flexDirection: "column", background: "#151617", border: "2px solid #26282c", borderRadius: 36, padding: 40 }}>
              <div style={{ fontSize: 30, color: "#a1a3a8" }}>{who}</div>
              <div style={{ fontSize: 90, fontWeight: 800 }}>{big}</div>
              <div style={{ fontSize: 28, color: "#a1a3a8" }}>{sub}</div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 50, display: "flex", alignItems: "flex-end", gap: 18, height: 200 }}>
          {r.perDay.map((d) => (
            <div key={d.day} style={{ flex: 1, display: "flex", height: d.n ? `${Math.max(8, (Math.abs(d.profit) / max) * 100)}%` : 10, background: d.n === 0 ? "#242528" : d.profit >= 0 ? "#3ccf7a" : "#ff5d5d", borderRadius: 12 }} />
          ))}
        </div>
        <div style={{ marginTop: 12, display: "flex", gap: 18, fontSize: 26, color: "#6e7176" }}>
          {["L", "M", "M", "J", "V", "S", "D"].map((x, i) => (
            <div key={i} style={{ flex: 1, display: "flex", justifyContent: "center" }}>
              {x}
            </div>
          ))}
        </div>
        {r.best && !hide && (
          <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", fontSize: 32, color: "#a1a3a8" }}>
            <span>Meilleur pari · cote {r.best.odds.toFixed(2).replace(".", ",")}</span>
            <span style={{ color: "#3ccf7a", fontWeight: 800 }}>{money(r.best.profit)}</span>
          </div>
        )}
      </div>
    ),
    { width: 1080, height: 1350 },
  );
}
