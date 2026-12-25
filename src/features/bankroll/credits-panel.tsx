import { ChevronDown, ScrollText } from "lucide-react";

const SOURCES: { what: string; name: string; href: string; note?: string }[] = [
  { what: "Logos des clubs et des championnats", name: "football-logos.cc", href: "https://football-logos.cc", note: "Logos : football-logos.cc" },
  { what: "Photos des joueurs", name: "TheSportsDB", href: "https://www.thesportsdb.com", note: "Photos : TheSportsDB.com" },
  { what: "Calendrier, résultats et classements", name: "football-data.org", href: "https://www.football-data.org", note: "Football data provided by the Football-Data.org API" },
  { what: "Direct, statistiques des matchs, coupes et autres championnats", name: "ESPN", href: "https://www.espn.com/soccer/" },
  { what: "Cotes des bookmakers", name: "The Odds API", href: "https://the-odds-api.com" },
  { what: "Force des clubs (classement Elo)", name: "ClubElo", href: "http://clubelo.com" },
  { what: "Matchs complémentaires", name: "API-Football", href: "https://www.api-football.com" },
  { what: "Historique des résultats et cotes (banc d'essai du Lab)", name: "football-data.co.uk", href: "https://www.football-data.co.uk" },
];

/** Sources et crédits exigés par les fournisseurs (bas de la Bankroll), avec les mentions d'usage. */
export function CreditsPanel() {
  return (
    <details className="group">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 sm:px-5">
        <ScrollText className="size-4 text-ink-3" aria-hidden />
        <span className="min-w-0 flex-1 text-[13px] text-ink-2">Sources, crédits et mentions</span>
        <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 border-t border-line p-4 text-[12px] leading-relaxed text-ink-3 sm:p-5">
        <ul className="space-y-2.5">
          {SOURCES.map((s) => (
            <li key={s.name}>
              <span className="text-ink-2">{s.what}</span>
              {" : "}
              <a href={s.href} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline-offset-2 hover:underline">
                {s.name}
              </a>
              {s.note && <span className="block text-[11px] italic">« {s.note} »</span>}
            </li>
          ))}
        </ul>
        <p>
          Les logos, photos, noms et marques des clubs, joueurs, ligues et fédérations appartiennent à leurs propriétaires. Ils sont affichés à titre
          informatif, sans usage commercial ; Stryke n&apos;est affilié à aucune de ces organisations ni à aucune des sources ci-dessus.
        </p>
        <p>
          Stryke est un outil personnel d&apos;analyse : ni bookmaker, ni conseil en paris. Les probabilités du Lab sont des estimations,
          sans garantie de résultat. Jouer comporte des risques : endettement, dépendance… Appelez le 09 74 75 13 13 (Joueurs Info
          Service, appel non surtaxé).
        </p>
      </div>
    </details>
  );
}
