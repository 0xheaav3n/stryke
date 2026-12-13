/**
 * Sources d'actualité configurées. Uniquement des flux publics ou des API officielles :
 * pas de contournement de paywall, pas de scraping de pages. Les fréquences sont réglables par variables d'environnement.
 */

export type SourceKind = "RSS" | "YOUTUBE_RSS" | "YOUTUBE_API" | "X_API";
export type SourceTier = "PRESS" | "JOURNALIST" | "OFFICIAL" | "SOCIAL";

export interface SourceConfig {
  id: string;
  name: string;
  kind: SourceKind;
  url: string;
  homepage: string;
  language: "fr" | "en";
  tier: SourceTier;
  publisher: string;
  notes?: string;
  /** Clé requise (variable d'environnement) : sans elle la source est désactivée et signalée comme telle. */
  requiresEnv?: string;
}

const num = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && v > 0 ? v : d;
};

export const intervals = () => ({
  RSS: num("NEWS_RSS_MINUTES", 5),
  YOUTUBE_RSS: num("NEWS_YOUTUBE_MINUTES", 15),
  YOUTUBE_API: num("NEWS_YOUTUBE_API_MINUTES", 60),
  X_API: num("NEWS_X_MINUTES", 30),
});

export const SOURCES: SourceConfig[] = [
  { id: "lequipe-football", name: "L'Équipe · Football", kind: "RSS", url: "https://dwh.lequipe.fr/api/edito/rss?path=/Football/", homepage: "https://www.lequipe.fr/Football/", language: "fr", tier: "PRESS", publisher: "L'Équipe" },
  { id: "rmc-football", name: "RMC Sport · Football", kind: "RSS", url: "https://rmcsport.bfmtv.com/rss/football/", homepage: "https://rmcsport.bfmtv.com/football/", language: "fr", tier: "PRESS", publisher: "RMC Sport" },
  {
    id: "sofoot", name: "So Foot", kind: "RSS", url: "https://www.sofoot.com/rss.xml", homepage: "https://www.sofoot.com/", language: "fr", tier: "PRESS", publisher: "So Foot",
    notes: "Adresse du flux non confirmée par la source : si la collecte échoue, remplacez-la par le flux officiel (NEWS_SOFOOT_URL).",
  },
  { id: "bbc-football", name: "BBC Sport · Football", kind: "RSS", url: "https://feeds.bbci.co.uk/sport/football/rss.xml", homepage: "https://www.bbc.com/sport/football", language: "en", tier: "PRESS", publisher: "BBC" },
  {
    id: "athletic-football", name: "The Athletic · Football", kind: "RSS", url: "https://www.nytimes.com/athletic/rss/football/", homepage: "https://www.nytimes.com/athletic/football/", language: "en", tier: "PRESS", publisher: "The Athletic",
    notes: "Contenu sous abonnement : seuls le titre, l'extrait du flux et le lien sont conservés.",
  },
  { id: "guardian-football", name: "The Guardian · Football", kind: "RSS", url: "https://www.theguardian.com/football/rss", homepage: "https://www.theguardian.com/football", language: "en", tier: "PRESS", publisher: "The Guardian" },
  { id: "sky-football", name: "Sky Sports · Football", kind: "RSS", url: "https://www.skysports.com/rss/12040", homepage: "https://www.skysports.com/football", language: "en", tier: "PRESS", publisher: "Sky Sports" },
  { id: "espn-soccer", name: "ESPN · Soccer", kind: "RSS", url: "https://www.espn.com/espn/rss/soccer/news", homepage: "https://www.espn.com/soccer/", language: "en", tier: "PRESS", publisher: "ESPN" },
  {
    id: "molina-youtube", name: "Romain Molina · YouTube", kind: "YOUTUBE_RSS", url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCxfusAsd_n5AMFheiipyaCw", homepage: "https://www.youtube.com/@romainmolina4473", language: "fr", tier: "JOURNALIST", publisher: "Romain Molina",
    notes: "Journaliste d'investigation : ses informations sont des enquêtes d'une source unique (niveau C au mieux sans recoupement).",
  },
  {
    id: "molina-x", name: "Romain Molina · X", kind: "X_API", url: "Romain_Molina", homepage: "https://x.com/Romain_Molina", language: "fr", tier: "JOURNALIST", publisher: "Romain Molina",
    requiresEnv: "X_BEARER_TOKEN", notes: "API officielle X (offre payante) : renseignez X_BEARER_TOKEN pour activer.",
  },
  {
    id: "molina-youtube-api", name: "Romain Molina · YouTube Data API", kind: "YOUTUBE_API", url: "UCxfusAsd_n5AMFheiipyaCw", homepage: "https://www.youtube.com/@romainmolina4473", language: "fr", tier: "JOURNALIST", publisher: "Romain Molina",
    requiresEnv: "YOUTUBE_API_KEY", notes: "Optionnel (le flux RSS suffit) : YOUTUBE_API_KEY active les descriptions complètes de vidéos. Quota : 100 unités par appel.",
  },
];

/** Sources supplémentaires déclarées dans .env : NEWS_EXTRA_FEEDS="id|Nom|url|fr|PRESS|Éditeur;…" (flux RSS officiels de clubs par exemple). */
export function allSources(): SourceConfig[] {
  const extra = (process.env.NEWS_EXTRA_FEEDS ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((line): SourceConfig[] => {
      const [id, name, url, language, tier, publisher] = line.split("|").map((x) => x?.trim());
      if (!id || !name || !url) return [];
      return [{ id, name, kind: "RSS", url, homepage: url, language: language === "en" ? "en" : "fr", tier: (["PRESS", "JOURNALIST", "OFFICIAL", "SOCIAL"].includes(tier) ? tier : "PRESS") as SourceTier, publisher: publisher || name }];
    });
  const sofoot = process.env.NEWS_SOFOOT_URL?.trim();
  return [...SOURCES.map((s) => (s.id === "sofoot" && sofoot ? { ...s, url: sofoot, notes: undefined } : s)), ...extra];
}
