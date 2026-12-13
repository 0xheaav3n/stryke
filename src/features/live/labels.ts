/** Libellé de l'état d'un match en direct, uniquement à partir de ce que la source fournit. */
export function liveLabel(m: { status: string; livePhase: string | null; minute: number | null; injuryTime: number | null }) {
  const clock = m.minute != null ? `${m.minute}'${m.injuryTime ? `+${m.injuryTime}` : ""}` : null;
  switch (m.livePhase) {
    case "PAUSED":
      return "Mi-temps";
    case "PENALTY_SHOOTOUT":
      return "Tirs au but";
    case "EXTRA_TIME":
      return clock ? `Prol. ${clock}` : "Prolongation";
    default:
      return clock ?? "En cours";
  }
}

/** Empreinte de l'état d'un match : change dès que le score, la minute ou le statut change. */
export const liveSignature = (m: { status: string; homeScore: number | null; awayScore: number | null; minute: number | null; livePhase: string | null }) =>
  [m.status, m.homeScore, m.awayScore, m.minute, m.livePhase].join("|");
