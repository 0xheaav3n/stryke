import type { ProviderSnapshot } from "@/server/validation/provider";

/** Ce qu'un fournisseur sait faire. L'interface affiche ces capacités honnêtement. */
export interface ProviderCapabilities {
  liveScores: boolean;
  lineups: boolean;
  events: boolean;
  stats: boolean;
  odds: boolean;
}

export interface ProviderInfo {
  /** Identifiant stable, utilisé comme préfixe des identifiants stockés ("demo:m-…"). */
  id: string;
  name: string;
  /** true = données inventées. L'interface doit l'afficher partout où elles apparaissent. */
  isFictional: boolean;
  description: string;
  capabilities: ProviderCapabilities;
}

export interface FetchWindow {
  from: Date;
  to: Date;
}

/**
 * Contrat d'un connecteur football.
 * Pour ajouter une source réelle : implémenter cette interface dans
 * src/server/data-sources/<source>/ puis l'enregistrer dans registry.ts.
 * Le reste de l'application ne lit que la base, alimentée par ingest.ts.
 */
export interface FetchContext {
  /** Dernière récupération des cotes pour cette source (pour économiser les crédits d'API). */
  lastOddsFetch: Date | null;
  /** Forcer le rafraîchissement des cotes. */
  forceOdds?: boolean;
}

export interface FootballDataProvider {
  info: ProviderInfo;
  fetchSnapshot(window: FetchWindow, now: Date, ctx?: FetchContext): Promise<ProviderSnapshot>;
}
