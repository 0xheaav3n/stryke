import "server-only";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { followedCodes } from "@/server/data-sources/real/provider";

/**
 * Périmètre de l'application : uniquement les compétitions suivies (grands championnats européens et coupes
 * d'Europe par défaut, réglables avec FOOTBALL_COMPETITIONS ; Ligue 2 et Europa League via API-Football). Les matchs d'autres compétitions restés en base
 * ne sont plus affichés.
 */
export const followedCompetitionRefs = () => followedCodes().map((c) => `fd-c-${c}`);

export const followedMatchWhere = () =>
  ACTIVE_PROVIDER_ID === "real" ? { competition: { sourceRef: { in: followedCompetitionRefs() } } } : {};

export const followedCompetitionWhere = () => (ACTIVE_PROVIDER_ID === "real" ? { sourceRef: { in: followedCompetitionRefs() } } : {});
