import type { FootballDataProvider } from "./types";
import { realProvider } from "./real/provider";

/**
 * Registre des fournisseurs. Ajouter un connecteur réel = l'importer et
 * l'ajouter ici ; rien d'autre ne change dans l'application.
 */
const providers: Record<string, FootballDataProvider> = {
  [realProvider.info.id]: realProvider,
};

/** Données réelles uniquement : il n'existe plus de mode de démonstration. */
export const ACTIVE_PROVIDER_ID = "real";

export function getProvider(id: string = ACTIVE_PROVIDER_ID): FootballDataProvider {
  const p = providers[id];
  if (!p) throw new Error(`Fournisseur de données inconnu : ${id}`);
  return p;
}

export function listProviders() {
  return Object.values(providers).map((p) => p.info);
}
