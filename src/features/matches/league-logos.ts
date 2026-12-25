import { compCode } from "@/features/standings/logic";

/**
 * Logos des compétitions suivies (images publiques d'ESPN, version pour fond sombre quand elle existe)
 * et nom court sous le logo. Une compétition absente de la liste s'affiche avec ses initiales.
 */
const ESPN = (id: number, dark = true) => `https://a.espncdn.com/i/leaguelogos/soccer/${dark ? "500-dark" : "500"}/${id}.png`;

const LEAGUES: Record<string, { logo: string | null; short: string; code: string }> = {
  FL1: { logo: ESPN(9), short: "Ligue 1", code: "L1" },
  PL: { logo: ESPN(23), short: "Premier L.", code: "PL" },
  PD: { logo: ESPN(15), short: "LaLiga", code: "Liga" },
  SA: { logo: ESPN(12), short: "Serie A", code: "SA" },
  BL1: { logo: ESPN(10), short: "Bundesliga", code: "BL" },
  FL2: { logo: ESPN(96), short: "Ligue 2", code: "L2" },
  ELC: { logo: ESPN(24), short: "Champ.", code: "Champ" },
  PPL: { logo: ESPN(14), short: "Portugal", code: "POR" },
  DED: { logo: ESPN(11), short: "Eredivisie", code: "NED" },
  BE1: { logo: ESPN(6), short: "Belgique", code: "BEL" },
  DSL: { logo: null, short: "Danemark", code: "DK" },
  SPFL: { logo: ESPN(45), short: "Écosse", code: "SCO" },
  SAU: { logo: ESPN(2488), short: "Arabie S.", code: "KSA" },
  CL: { logo: ESPN(2), short: "C1", code: "C1" },
  EL: { logo: ESPN(2310), short: "C3", code: "C3" },
  ECL: { logo: ESPN(20296), short: "C4", code: "C4" },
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
  return { logo: known?.logo ?? null, short: known?.short ?? (c.name.length <= 11 ? c.name : initials), code: known?.code ?? initials, initials };
}
