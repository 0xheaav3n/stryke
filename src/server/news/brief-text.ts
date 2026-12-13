import { APP_TIMEZONE } from "@/lib/config";
import { categoryLabel } from "./categories";
import { CONFIRMATION_LABELS, type ConfirmationLevel } from "./assess";

export interface BriefNews {
  articleId: string;
  ref: string;
  matchRefs: string[];
  source: string;
  author: string | null;
  publishedAt: Date | null;
  fetchedAt: Date;
  category: string | null;
  level: string;
  title: string;
  summary: string | null;
  url: string;
  conflict: boolean;
}

const fmt = (d: Date) => d.toLocaleString("fr-FR", { timeZone: APP_TIMEZONE, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const ago = (d: Date, now: Date) => {
  const h = Math.round((now.getTime() - d.getTime()) / 3_600_000);
  return h < 1 ? "moins d'1 h" : h < 48 ? `${h} h` : `${Math.round(h / 24)} j`;
};

/** Texte transmis aux agents (pur, testable). Dit explicitement quand rien n'est disponible et pourquoi. */
export function newsBriefSection(items: BriefNews[], health: { enabled: number; reachable: number; lastSuccessAt: Date | null }, now: Date) {
  const out = ["", "ACTUALITÉS (seule source autorisée pour blessures, suspensions, compositions, déclarations, contexte) :"];
  if (!health.reachable) {
    out.push("Collecte d'actualités indisponible : aucune source n'a encore répondu. Tu ne sais donc RIEN des absences ni du contexte récent : dis-le, ne suppose rien.");
    return out.join("\n");
  }
  out.push(`Collecte : ${health.reachable}/${health.enabled} sources joignables, dernière collecte réussie ${health.lastSuccessAt ? fmt(health.lastSuccessAt) : "inconnue"}.`);
  if (!items.length) {
    out.push("Aucune actualité pertinente rattachée à ces matchs sur les 7 derniers jours. Absence d'information ≠ absence d'absents : signale l'incertitude.");
    return out.join("\n");
  }
  out.push("Niveaux : A officiel · B recoupé par plusieurs éditeurs · C source unique · D rumeur (jamais un fait) · E contestée ou ancienne. Cite par la référence N#.");
  for (const n of items) {
    const level = CONFIRMATION_LABELS[n.level as ConfirmationLevel]?.short ?? n.level;
    const date = n.publishedAt ? `publié ${fmt(n.publishedAt)} (il y a ${ago(n.publishedAt, now)})` : `non daté par la source (collecté ${fmt(n.fetchedAt)})`;
    const body = n.summary && n.summary !== n.title ? ` — ${n.summary.slice(0, 260)}` : "";
    out.push(`[${n.ref}] (${n.matchRefs.join(", ")}) ${n.source}${n.author ? ` · ${n.author}` : ""} · ${date} · ${categoryLabel(n.category)} · niveau ${n.level} (${level})${n.conflict ? " · CONTREDITE par une autre source" : ""} : « ${n.title} »${body}`);
  }
  return out.join("\n");
}
