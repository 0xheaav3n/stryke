import { compCode } from "@/features/standings/logic";

/**
 * Logos des compétitions suivies (images publiques d'ESPN, version pour fond sombre quand elle existe)
 * et nom court sous le logo. Une compétition absente de la liste s'affiche avec ses initiales.
 */
const ESPN = (id: number, dark = true) => `https://a.espncdn.com/i/leaguelogos/soccer/${dark ? "500-dark" : "500"}/${id}.png`;

const LEAGUES: Record<string, { logo: string | null; short: string }> = {
  FL1: { logo: ESPN(9), short: "Ligue 1" },
  PL: { logo: ESPN(23), short: "Premier L." },
  PD: { logo: ESPN(15), short: "LaLiga" },
  SA: { logo: ESPN(12), short: "Serie A" },
  BL1: { logo: ESPN(10), short: "Bundesliga" },
  FL2: { logo: ESPN(96), short: "Ligue 2" },
  ELC: { logo: ESPN(24), short: "Champ." },
  PPL: { logo: ESPN(14), short: "Portugal" },
  DED: { logo: ESPN(11), short: "Eredivisie" },
  BE1: { logo: ESPN(6), short: "Belgique" },
  CL: { logo: ESPN(2), short: "C1" },
  EL: { logo: ESPN(2310), short: "C3" },
  ECL: { logo: ESPN(20296), short: "C4" },
  CDF: { logo: ESPN(182), short: "Coupe Fr." },
  FAC: { logo: ESPN(40), short: "FA Cup" },
  EFL: { logo: ESPN(41), short: "EFL Cup" },
  CDR: { logo: ESPN(80), short: "Copa Rey" },
  CIT: { logo: ESPN(2192, false), short: "Coppa It." },
  DFB: { logo: ESPN(2061), short: "DFB" },
  KNVB: { logo: ESPN(2196), short: "KNVB" },
  TCP: { logo: null, short: "Taça" },
};

export function leagueInfo(c: { id: string; name: string }) {
  const known = LEAGUES[compCode(c.id)];
  const initials = c.name
    .split(/\s+/)
    .filter((w) => /^[A-Za-zÀ-ÿ0-9]/.test(w))
    .map((w) => w[0]!.toUpperCase())
    .join("")
    .slice(0, 3);
  return { logo: known?.logo ?? null, short: known?.short ?? (c.name.length <= 11 ? c.name : initials), initials };
}
