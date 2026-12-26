import { goalsNeeded, liveProgress } from "@/features/bankroll/live-progress";

/**
 * Notifications du direct (partie pure, testée) : à partir de l'état précédent des matchs suivis (mes paris en
 * cours, mes équipes) et de leur état actuel, les messages à envoyer — but, coup d'envoi, fin de match, carton
 * rouge, rappel avant le match d'une équipe suivie — et le nouvel état à garder.
 */
export type NotifyKind = "goal" | "kickoff" | "end" | "red" | "reminder" | "bet";
export interface NotifyPrefs {
  goal: boolean;
  kickoff: boolean;
  end: boolean;
  red: boolean;
  reminder: boolean;
  bet: boolean;
}
export const DEFAULT_PREFS: NotifyPrefs = { goal: true, kickoff: true, end: true, red: true, reminder: true, bet: true };

export interface WatchedMatch {
  id: string;
  home: string;
  away: string;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  minute: number | null;
  kickoff: Date;
  /** sélections de mes paris en cours sur ce match */
  legs: { market: string; selection: string; label: string }[];
  /** une de mes équipes joue ce match */
  favorite: boolean;
  /** buteurs et cartons rouges connus (le plus récent à la fin) */
  events: { id: number; type: string; side: string; player: string; minute: number }[];
}
export interface WatchState {
  scores: Record<string, { h: number; a: number; s: string }>;
  reds: number[];
  reminded: string[];
}
export interface Note {
  kind: NotifyKind;
  tag: string;
  title: string;
  body: string;
  url: string;
}

const legLine = (m: WatchedMatch, h: number, a: number) =>
  m.legs
    .map((l) => {
      const p = liveProgress(l.market, l.selection, h, a);
      const need = goalsNeeded(l.market, l.selection, h, a);
      const state = p.state === "won" ? "passé ✅" : p.state === "lost" ? "perdu" : need ? `encore ${need} but${need > 1 ? "s" : ""}` : p.state === "winning" ? "en bonne voie" : p.state === "losing" ? "à suivre" : "en cours";
      return `« ${l.label} » : ${state}`;
    })
    .join(" · ");

export function liveNotes(matches: WatchedMatch[], prev: WatchState, now: Date): { notes: Note[]; next: WatchState } {
  const notes: Note[] = [];
  const next: WatchState = { scores: {}, reds: [...prev.reds], reminded: prev.reminded.filter((id) => matches.some((m) => m.id === id)) };
  for (const m of matches) {
    const url = `/matches/${encodeURIComponent(m.id)}`;
    const h = m.homeScore ?? 0, a = m.awayScore ?? 0;
    const was = prev.scores[m.id];
    next.scores[m.id] = { h, a, s: m.status };
    const score = `${m.home} ${h}-${a} ${m.away}`;
    const clock = m.minute ? ` (${m.minute}')` : "";
    const mine = m.legs.length > 0;
    // rappel 1 h avant le match d'une équipe suivie
    const mins = (m.kickoff.getTime() - now.getTime()) / 60_000;
    if (m.status === "SCHEDULED" && m.favorite && mins > 0 && mins <= 65 && !next.reminded.includes(m.id)) {
      next.reminded.push(m.id);
      notes.push({ kind: "reminder", tag: `rappel-${m.id}`, title: `Dans ${Math.max(5, Math.round(mins / 5) * 5)} min · ${m.home} – ${m.away}`, body: mine ? `${m.legs.length} de tes paris en jeu.` : "Ton équipe joue bientôt. L'avis du Lab est sur la fiche du match.", url });
    }
    if (!was) continue; // premier passage : on garde l'état sans rien envoyer
    if (was.s === "SCHEDULED" && m.status === "LIVE") notes.push({ kind: "kickoff", tag: `ko-${m.id}`, title: `Coup d'envoi · ${m.home} – ${m.away}`, body: mine ? `${m.legs.length} de tes paris en jeu.` : "Le match commence.", url });
    if (h + a > was.h + was.a && (m.status === "LIVE" || m.status === "FINISHED")) {
      const side = h > was.h ? "HOME" : "AWAY";
      const scorer = [...m.events].reverse().find((e) => e.type === "GOAL" && e.side === side)?.player;
      notes.push({ kind: "goal", tag: `but-${m.id}-${h}-${a}`, title: `⚽ But ! ${score}${clock}`, body: [scorer, mine ? `Ton pari ${legLine(m, h, a)}.` : null].filter(Boolean).join(". ") || "Le score change.", url });
    }
    for (const e of m.events)
      if (e.type === "RED" && !next.reds.includes(e.id)) {
        next.reds.push(e.id);
        notes.push({ kind: "red", tag: `rouge-${e.id}`, title: `🟥 Carton rouge · ${e.side === "HOME" ? m.home : m.away}`, body: `${e.player} (${e.minute}'). ${score}.`, url });
      }
    if (was.s === "LIVE" && m.status === "FINISHED") notes.push({ kind: "end", tag: `fin-${m.id}`, title: `Fin du match · ${score}`, body: mine ? `Ton pari ${legLine(m, h, a)}.` : "Le match est terminé.", url });
  }
  next.reds = next.reds.slice(-200);
  return { notes, next };
}

/** Pari réglé : « Pari gagné · +43,10 € ». */
export function betNote(b: { id: string; status: string; profit: number; label: string }): Note {
  const money = `${b.profit > 0 ? "+" : b.profit < 0 ? "−" : ""}${Math.abs(b.profit).toFixed(2).replace(".", ",")} €`;
  return b.status === "WON"
    ? { kind: "bet", tag: `pari-${b.id}`, title: `✅ Pari gagné · ${money}`, body: `${b.label} validé.`, url: "/bankroll" }
    : { kind: "bet", tag: `pari-${b.id}`, title: `Pari perdu · ${money}`, body: `${b.label}.`, url: "/bankroll" };
}
