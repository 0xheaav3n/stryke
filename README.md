# Stryke — Football Intelligence System

> *See beyond the game.* (projet « Football AI Room »)

Application web personnelle et locale d'analyse football sur **données réelles** : Direct multi-matchs, Match Center, Lab multi-agents (IA locale via Ollama) et bankroll **fictive**. Aucun pari réel n'est placé ; les paris proposés s'appuient sur des matchs et des cotes réels, et ne sont enregistrés qu'après votre validation.

## Démarrer (Windows, macOS ou Linux)

Prérequis : [Node.js 22 LTS](https://nodejs.org), deux clés gratuites et Ollama.

1. **Clés gratuites** (5 minutes) :
   - football-data.org → <https://www.football-data.org/client/register> (calendrier, scores en direct, classements ; 10 requêtes/min).
   - The Odds API → <https://the-odds-api.com> (cotes réelles de plusieurs bookmakers ; 500 crédits/mois).
2. **Installation** :
   ```bash
   npm install
   copy .env.example .env   # Windows (macOS/Linux : cp .env.example .env)
   ```
   Dans `.env`, renseigner `FOOTBALL_DATA_TOKEN` et `ODDS_API_KEY` (et, pour la Ligue 2 et l'Europa League, `API_FOOTBALL_KEY` : offre gratuite API-Football, 100 requêtes/jour, limitée à hier/aujourd'hui/demain, sans classement). Les clés restent sur le serveur local, jamais dans le navigateur.
3. **IA locale** : installer <https://ollama.com/download>, puis `ollama pull qwen2.5:7b`
   (carte graphique de 12 Go ou plus : `qwen2.5:14b`, et mettre à jour `OLLAMA_MODEL`).
4. **Lancer** :
   ```bash
   npm run setup   # crée la base (aucune donnée fictive)
   npm run dev     # http://localhost:3000
   ```
   Puis **Match Center → Synchroniser** (environ 1 minute : 4 semaines de résultats, calendrier à 7 jours, classements, cotes).

Sur iPhone (même réseau Wi-Fi) : `npm run dev -- -H 0.0.0.0`, puis ouvrir `http://<IP-du-PC>:3000` dans Safari. « Partager → Sur l'écran d'accueil » installe Stryke comme une app (icône et plein écran).

Version optimisée : `npm run build` puis `npm start`.

## En ligne gratuitement (Netlify + Turso)

Stryke peut tourner sur Netlify (offre gratuite) avec une base Turso (offre gratuite) :

1. Turso : créer une base, copier son URL (`libsql://…`) et créer un jeton.
2. Netlify : importer le dépôt GitHub, puis dans *Site configuration → Environment variables* ajouter
   `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `FOOTBALL_DATA_TOKEN`, `ODDS_API_KEY`, `ANTHROPIC_API_KEY` (Claude, facultatif mais recommandé), `GROQ_API_KEY`, `GEMINI_API_KEY` (relais Google Gemini, facultatif), `API_FOOTBALL_KEY` (Ligue 2 et Europa League, facultatif) (et éventuellement `APP_PASSWORD`).
3. Déployer : le build crée et met à jour les tables Turso automatiquement (`scripts/db-prepare.mjs`).
4. Ouvrir le site, se connecter, puis **Match Center → Synchroniser**.

Netlify coupe les requêtes longues : la synchronisation avance donc par petites étapes (une requête externe chacune),
avec une barre de progression et les pauses imposées par la limite de football-data.org (10 requêtes/min).
Avec `ANTHROPIC_API_KEY`, le Lab utilise **Claude** (`claude-opus-5-5`, effort réglable par `CLAUDE_EFFORT`, un match par appel), et Groq prend le relais si Claude est indisponible. Sans cette clé, le Lab utilise **Groq** (offre gratuite, clé `GROQ_API_KEY`) au lieu d'Ollama, avec une chaîne de relais à quotas séparés : `openai/gpt-oss-120b` → `qwen/qwen3.8-27b` → Gemini 3.1 Flash-Lite (si `GEMINI_API_KEY`) → `openai/gpt-oss-20b` → Gemini Flash. `GROQ_MODELS` (liste séparée par des virgules, préfixe `gemini/` pour Google) remplace cette chaîne. Si toute l'IA est épuisée, les spécialistes votent par règles explicites de l'application (affichées comme telles) et le ticket sort quand même.
Un débat avance intervention par intervention tant que sa page est ouverte ; l'état est enregistré entre deux étapes,
donc on peut fermer la page et la rouvrir pour reprendre. Le quota gratuit (environ 8 000 tokens/minute) impose des pauses :
un débat prend 2 à 5 minutes. En local, `GROQ_API_KEY` fait aussi utiliser Groq ; `LLM_PROVIDER=ollama` force l'IA locale.
Sans `TURSO_DATABASE_URL`, l'application utilise le fichier SQLite local comme avant.
Diagnostic (connecté) : `/api/health` indique la base utilisée et les clés présentes, jamais leurs valeurs.

## Accès

L'application est protégée par un code d'accès. Un code est intégré à l'application (seule son empreinte SHA-256 figure dans le code, jamais le code en clair) ; `APP_PASSWORD` dans `.env` le remplace si vous voulez en changer. Toutes les pages, API et actions le vérifient ; la session tient 30 jours dans un cookie signé `httpOnly` qui ne contient pas le code. Changer `APP_PASSWORD` déconnecte tous les appareils. Après 5 essais incorrects, 30 s d'attente.

## Direct (temps réel)

L'onglet **Direct** affiche simultanément tous les matchs du jour des compétitions suivies : en cours (score, mi-temps, minute quand la source la fournit), à venir et terminés. La page s'actualise seule ; un but est mis en évidence à son arrivée ; les fiches de match ouvertes se rafraîchissent aussi.

- Le serveur interroge football-data.org **au plus une fois toutes les 30 s** (`LIVE_REFRESH_SECONDS`), quel que soit le nombre d'écrans ouverts : une seule requête par actualisation, aucun crédit de cotes consommé.
- La fraîcheur affichée (« actualisé il y a 12 s ») est celle de la dernière lecture de la source. Selon l'offre football-data.org, les scores peuvent arriver avec un léger différé ; rien n'est estimé ni simulé.
- Quand un match se termine, les sélections en attente qui le concernent sont réglées automatiquement à partir du score final réel.

## Lab (débats multi-agents)

Ce que voient les agents : classement, 5 derniers résultats, cotes réelles (meilleure cote + moyenne des bookmakers), probabilités sans marge, un modèle de Poisson calculé par l'application et les actualités sourcées rattachées aux matchs. Ce qu'ils n'ont pas : xG, et toute information absente des sources collectées — ils doivent le dire.

Anti-boucle : une intervention qui répète la précédente du même agent est redemandée une fois ; après deux tours sans élément nouveau, l'application arrête le débat (verdict « non concluant », jamais « opportunité » sans proposition valide).

Garde-fous : chaque proposition est vérifiée contre les cotes en base (la cote affichée est toujours la cote réelle, jamais celle écrite par l'IA) ; un match commencé ou sans cote ne peut donner lieu qu'à une analyse, jamais à une proposition ; un « Opportunité » sans proposition valide est ramené à « Aucune opportunité ». Les sélections en attente sont réglées automatiquement à partir des scores finaux réels (1X2, double chance, plus/moins x,5, les deux équipes marquent).

## Actualité (intelligence feed)

L'onglet **Actualité** agrège des flux publics et des API officielles : L'Équipe, RMC Sport, So Foot, BBC Sport, The Athletic, The Guardian, Sky Sports, ESPN, la chaîne YouTube de Romain Molina (flux public) et, avec clé, YouTube Data API et l'API X. Rubriques : Fil, Absences, Compos, Mercato, Vidéos & réseaux, Sources ; recherche par mot-clé et filtres (catégorie, club, compétition, média, joueur, date, enregistrés).

- **Collecte** : un ordonnanceur démarre avec le serveur (RSS toutes les 5 min, YouTube 15 min, réglables), requêtes conditionnelles (ETag / If-Modified-Since), nouvel essai puis délai croissant après échec, dédoublonnage par identifiant de source et URL canonique. Seuls le titre, l'auteur, la date, un extrait court et le lien publiés dans le flux sont conservés : aucun article n'est recopié, aucun paywall contourné, aucune page n'est aspirée.
- **Santé des sources** (onglet Sources) : « En direct » uniquement si la dernière collecte réussie date de moins de deux intervalles ; sinon le retard, l'erreur ou « clé manquante » est affiché.
- **Classification** : 15 catégories (blessure, suspension, compo probable / officielle, retour, fatigue, tactique, changement d'entraîneur, déclaration, tension interne, contexte institutionnel, mercato, motivation, conditions extérieures, arbitrage). D'abord par règles, puis affinée par l'IA locale (Zod) quand Ollama est libre ; un nom cité par l'IA mais absent du texte est rejeté. Les clubs sont reconnus par leur nom ; un nom ambigu (« Manchester ») n'est jamais rattaché.
- **Confirmation** : A officiel · B recoupé par au moins deux éditeurs indépendants · C source unique · D rumeur (conditionnel, « selon », titre interrogatif) · E contredite ou de plus de 7 jours. La réputation d'un média ne vaut pas confirmation. Chaque changement de niveau est historisé ; les contradictions (blessé / de retour) sont enregistrées.
- **Fiche de match** : bloc « Actualité & contexte » (absences, compos, déclarations, tactique, controverses, contradictions) et indicateur d'impact contextuel Faible / Modéré / Important / Critique, justifié par les sources ; « Non évaluable » si aucune source n'a répondu.
- **Lab** : les agents reçoivent une section ACTUALITÉS (références N1, N2… avec source, date, niveau) et doivent les citer ; le Chairman écarte toute affirmation sans source et peut suspendre l'analyse (verdict « Analyse suspendue »). Les sources citées sont jointes à la synthèse.
- **Impact décisionnel** : une information importante (niveau A à C) publiée après une analyse close d'un match à venir est signalée dans le Lab et sur la fiche du match. « Relancer l'analyse » crée une nouvelle version qui explique ce qui a changé ; l'ancienne est conservée.

**Gérer les sources** (Actualité › Sources) : « Ajouter une source » accepte l'adresse d'un site (le flux est recherché dans la page), d'un flux RSS/Atom ou d'une chaîne YouTube ; la source n'est ajoutée que si son flux répond réellement et contient des articles. Choisissez « Source officielle » pour un club ou une ligue : ses informations sont alors classées niveau A. Chaque source peut être désactivée, son adresse remplacée (après vérification) ; les sources ajoutées peuvent être supprimées. Vérifiez auparavant que les conditions d'utilisation du site permettent une lecture automatisée. `NEWS_EXTRA_FEEDS` dans `.env` reste possible.

## Commandes utiles

| Commande | Rôle |
|---|---|
| `npm run db:seed` | Réinitialise agents et réglages (mode réel : supprime toute donnée fictive restante) |
| `npm run db:studio` | Explore la base SQLite |
| `npm test` | Tests (bankroll, combinés, connecteurs, contrôle des propositions) |
| `npm run typecheck` / `npm run lint` | Vérifications |

## Architecture

```
src/app                 pages (Dashboard, Direct, Actualité, Match Center, Lab, Bankroll) + /api/live, /api/debates
src/components          interface réutilisable (layout, ui)
src/features            logique métier par domaine (bankroll, matches, ai-room)
src/server/data-sources fournisseurs football (real/, registry, ingest, settle)
src/server/news         actualités : sources, collecte, classification, confirmation, ordonnanceur, impact
src/server/agents       5 agents, moteur Ollama, dossier factuel, contrôle des propositions, orchestrateur
src/server/validation   schémas Zod (données fournisseurs, saisies utilisateur)
src/server/services     lecture des données pour les pages
src/server/actions      écritures (Server Actions validées)
prisma                  schéma, migrations, seed
```

**Statistiques et xG (Flashscore)** : `src/server/data-sources/flashscore/` lit les flux de données publics de Flashscore
(sans clé, d'après omkarcloud/flashscore-scraper, licence MIT). La mise à jour automatique retrouve chaque match en cours
ou terminé depuis moins de 7 jours dans la liste Flashscore du jour (mêmes équipes, coup d'envoi à moins de 3 h ; un doute = pas
d'appariement), puis enregistre ses statistiques : xG, xGOT, tirs, possession, grosses occasions, passes, cartons…
Elles s'affichent sur la fiche du match, et le Lab reçoit le xG moyen créé et concédé sur les 5 derniers matchs de chaque équipe.
Une requête par étape, en direct toutes les 5 min. `FLASHSCORE_STATS="off"` désactive la source. Il s'agit de lecture
automatisée d'un site : vérifiez que ses conditions d'utilisation vous conviennent.

**Ajouter une source football réelle** : implémenter `FootballDataProvider` (`src/server/data-sources/types.ts`), l'enregistrer dans `registry.ts`. Les données sont validées par Zod puis stockées avec leur source et leur horodatage.

**Moteur IA** : `engines/ollama.ts` appelle `/api/chat` avec un schéma JSON imposé ; `orchestrator.ts` déroule le débat en tâche de fond (sans limite de tours, jusqu'à la décision du Chairman) et l'enregistre intervention par intervention ; la salle se met à jour en direct.

## Logos des clubs et des championnats

Les logos à jour des clubs suivis et de leurs championnats viennent de **[football-logos.cc](https://football-logos.cc)**
(Logos : football-logos.cc). Ils sont rangés dans `public/logos/` et listés dans `src/server/data-sources/crests.json` ;
pour les mettre à jour (nouvelle saison, promus, changement de logo) :

```bash
npx tsx scripts/fetch-logos.ts
```

Le crédit « Logos : football-logos.cc » est obligatoire : il est affiché dans l'application (Bankroll, en bas : « Sources, crédits et mentions »)
et doit y rester. Les logos sont la propriété de leurs clubs, ligues et fédérations ; ils sont utilisés ici à titre
informatif, sans usage commercial ni lien avec ces organisations.

## Stats et photos des joueurs

Les stats des joueurs viennent des fiches ESPN des matchs terminés (toute la saison, complétées par la mise à jour
automatique et à chaque ouverture de Classement › Joueurs). Les photos viennent de **[TheSportsDB](https://www.thesportsdb.com)**
(clé de test publique et gratuite), cherchées une fois par joueur puis gardées en base (table `PlayerPhoto`) ; le crédit
est affiché dans « Sources, crédits et mentions ».

## Règles du projet

- Aucune donnée fictive, aucun mode de démonstration : tout provient de sources réelles identifiées et datées.
- Une source indisponible est signalée comme telle ; une donnée ancienne n'est jamais présentée comme du direct.
- Une rumeur n'est jamais présentée comme un fait confirmé (niveaux de confirmation A à E).
- Une suggestion d'agent n'est jamais enregistrée sans validation de l'utilisateur.

## Déploiement sur Vercel (gratuit)

1. vercel.com → *Continue with GitHub* → **Add New… › Project** → importer le dépôt `stryke`.
2. *Environment Variables* : `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `FOOTBALL_DATA_TOKEN`, `ODDS_API_KEY`,
   `GROQ_API_KEY`, et `CRON_SECRET` (une longue phrase aléatoire, 16 caractères minimum, que vous inventez).
3. **Deploy**. `vercel.json` place les fonctions à Dublin (`dub1`), à côté de la base Turso (Irlande).
4. Mise à jour automatique toutes les 5 minutes, application fermée : l'offre gratuite de Vercel ne lance
   une tâche planifiée qu'une fois par jour, donc on utilise un service de rappel gratuit (ex. cron-job.org) :
   URL `https://<votre-site>.vercel.app/api/cron/refresh`, méthode GET, toutes les 5 minutes,
   en-tête `Authorization: Bearer <CRON_SECRET>`. Application ouverte, le rafraîchissement se fait aussi tout seul.

## Banc d'essai des probabilités

`npx tsx scripts/backtest.ts <dossier de cache>` rejoue des milliers de matchs passés (résultats et cotes de
football-data.co.uk, 7 championnats, plusieurs saisons), chacun avec ce qui était connu la veille, et compare
le marché, le modèle de buts, un Elo recalculé et leurs mélanges. Mesure de décembre 2026 (8 064 matchs) :
le marché, marge retirée par la méthode de Shin, prédit mieux que tout mélange ; le Lab retient donc la
probabilité du marché, et affiche le modèle de buts et l'indice Elo (ClubElo) comme seconds avis.

### Comparaison inter-championnats (Cross-League)

Chaque dossier du Lab commence par le bloc 00 : nature de la compétition (championnat, coupe, Europe, phase, match aller
ou retour retrouvé en base, terrain neutre supposé pour une finale), CLSI des deux clubs (échelle Elo commune : ClubElo,
force mesurée de leur championnat et de leur division, performances dans leur propre championnat), notes d'attaque et
de défense face à un club européen moyen, écart de divisions sans pénalité fixe, probabilité de qualification
(prolongations, tirs au but), stabilité des compositions et incertitude (intervalle, couverture des données). Pour une
coupe, l'Europe ou deux clubs de ligues différentes, ce modèle remplace celui de la ligue ; quand une cote existe, la
probabilité du marché prime. `npx tsx scripts/backtest-clsi.ts <cache>` mesure le CLSI hors échantillon par
championnat, division, écart de force et incertitude. Non validable avec ces données gratuites : coupes, Europe,
écarts de division (football-data.co.uk ne contient que des championnats).
