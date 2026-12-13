import "server-only";
import { db } from "@/server/db";
import type { EngineStatus } from "@/server/agents/types";
import type { ProviderInfo } from "@/server/data-sources/types";

export interface AlertView {
  id: string;
  level: "INFO" | "WARNING" | "RISK";
  title: string;
  message: string;
  source: string;
  createdAt: Date;
}

/** Alertes système calculées à la volée + alertes stockées. */
export async function getAlerts(input: { now: Date; provider: ProviderInfo; engine: EngineStatus; pendingBets: number; lastSyncAt: Date | null }) {
  const { now } = input;
  const alerts: AlertView[] = [];
  if (input.provider.isFictional) {
    alerts.push({ id: "sys-demo", level: "WARNING", title: "Données fictives", message: "Le fournisseur DEMO est actif : clubs, scores et cotes sont inventés.", source: "système", createdAt: now });
  }
  if (!input.engine.ready) {
    alerts.push({ id: "sys-ollama", level: "INFO", title: input.engine.connected ? "Modèle IA manquant" : "IA locale non connectée", message: input.engine.detail, source: "système", createdAt: now });
  }
  if (input.lastSyncAt && now.getTime() - input.lastSyncAt.getTime() > 24 * 3600_000) {
    alerts.push({ id: "sys-stale", level: "RISK", title: "Données anciennes", message: "Dernière synchronisation il y a plus de 24 h.", source: "système", createdAt: input.lastSyncAt });
  }
  if (input.pendingBets > 0) {
    alerts.push({ id: "sys-pending", level: "INFO", title: `${input.pendingBets} pari${input.pendingBets > 1 ? "s" : ""} en attente`, message: "Ils sont réglés automatiquement à la fin des matchs.", source: "bankroll", createdAt: now });
  }
  const stored = await db.alert.findMany({ orderBy: { createdAt: "desc" }, take: 5 });
  return [...alerts, ...stored.map((a) => ({ ...a, level: a.level as AlertView["level"] }))];
}
