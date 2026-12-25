import { compCode } from "@/features/standings/logic";

/**
 * Logos des compétitions suivies (football-logos.cc pour les championnats et coupes d'Europe, ESPN pour les coupes nationales)
 * et nom court sous le logo. Une compétition absente de la liste s'affiche avec ses initiales.
 */
/** Logos à jour (football-logos.cc, dans public/logos/leagues). */
const LOCAL = (code: string) => `/logos/leagues/${code}.png`;
/** Logos sombres, affichés en blanc sur le fond noir. */
const DARK = new Set(["CL", "EL", "ECL", "DED", "SPFL"]);

const ESPN = (id: number, dark = true) => `https://a.espncdn.com/i/leaguelogos/soccer/${dark ? "500-dark" : "500"}/${id}.png`;

const LEAGUES: Record<string, { logo: string | null; short: string; code: string }> = {
  FL1: { logo: LOCAL("FL1"), short: "Ligue 1", code: "L1" },
  PL: { logo: LOCAL("PL"), short: "Premier L.", code: "PL" },
  PD: { logo: LOCAL("PD"), short: "LaLiga", code: "Liga" },
  SA: { logo: LOCAL("SA"), short: "Serie A", code: "SA" },
  BL1: { logo: LOCAL("BL1"), short: "Bundesliga", code: "BL" },
  FL2: { logo: LOCAL("FL2"), short: "Ligue 2", code: "L2" },
  ELC: { logo: LOCAL("ELC"), short: "Champ.", code: "Champ" },
  PPL: { logo: LOCAL("PPL"), short: "Portugal", code: "POR" },
  DED: { logo: LOCAL("DED"), short: "Eredivisie", code: "NED" },
  BE1: { logo: LOCAL("BE1"), short: "Belgique", code: "BEL" },
  DSL: { logo: LOCAL("DSL"), short: "Danemark", code: "DK" },
  SPFL: { logo: LOCAL("SPFL"), short: "Écosse", code: "SCO" },
  SAU: { logo: LOCAL("SAU"), short: "Arabie S.", code: "KSA" },
  CL: { logo: LOCAL("CL"), short: "C1", code: "C1" },
  EL: { logo: LOCAL("EL"), short: "C3", code: "C3" },
  ECL: { logo: LOCAL("ECL"), short: "C4", code: "C4" },
  CDF: { logo: ESPN(182), short: "Coupe Fr.", code: "CdF" },
  FAC: { logo: ESPN(40), short: "FA Cup", code: "FA" },
  EFL: { logo: ESPN(41), short: "EFL Cup", code: "EFL" },
  CDR: { logo: ESPN(80), short: "Copa Rey", code: "Copa" },
  CIT: { logo: ESPN(2192, false), short: "Coppa It.", code: "Coppa" },
  DFB: { logo: ESPN(2061), short: "DFB", code: "DFB" },
  KNVB: { logo: ESPN(2196), short: "KNVB", code: "KNVB" },
  TCP: { logo: null, short: "Taça", code: "Taça" },
};

export function leagueInfo(c: { id: string; name: string }) {
  const known = LEAGUES[compCode(c.id)];
  const initials = c.name
    .split(/\s+/)
    .filter((w) => /^[A-Za-zÀ-ÿ0-9]/.test(w))
    .map((w) => w[0]!.toUpperCase())
    .join("")
    .slice(0, 3);
  const code = compCode(c.id);
  return { dark: DARK.has(code), logo: known?.logo ?? null, short: known?.short ?? (c.name.length <= 11 ? c.name : initials), code: known?.code ?? initials, initials };
}
