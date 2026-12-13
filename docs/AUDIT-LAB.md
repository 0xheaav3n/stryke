# Audit du Lab Stryke — 13 décembre 2026

## Résumé en une phrase

Aujourd'hui, le Lab **habille de mots des probabilités peu fiables** : les chiffres viennent d'un modèle trop simple et de l'IA,
qui calcule mal ; la « valeur » affichée est donc le plus souvent un artefact. Il faut inverser la logique :
**l'application calcule, l'IA vérifie et explique**.

---

## Mise en œuvre (Lab v2, 13 décembre 2026)

| Proposition | État |
|---|---|
| Moteur de calcul (marché sans marge 75 % + modèle 25 %, EV, valeur stricte) | **Fait** — `src/server/agents/quant-engine.ts` |
| Modèle amélioré (récence, bilan de saison, avantage du terrain de la ligue, rapprochement de la moyenne, Dixon-Coles) | **Fait** — écart moyen au marché 6,9 pts contre 7,3 (150 sélections 1X2). Gain modeste : un modèle fondé sur les seuls buts reste loin du marché, d'où son poids limité à 25 % |
| Spécialistes qui votent (POUR / CONTRE / VETO du Scout avec actualité N# de niveau A–C), chacun dans son domaine | **Fait** — 4 interventions + conclusion du Chairman ; l'IA ne fixe plus aucun chiffre |
| Garde-fou : tout pourcentage absent du dossier est marqué « chiffre non vérifié » | **Fait** — `src/server/agents/guards.ts` |
| Ticket construit par l'application à partir des chiffres et des votes (Prudent 1,40–1,95 p ≥ 55 %, Équilibré 1,95–3,6 p ≥ 30 %, Audacieux 3,6–10, 2 à 4 sélections) | **Fait** |
| Mise conseillée ¼ Kelly plafonnée à 2 % du capital, « aucune mise » sans avantage | **Fait** |
| Cotes rafraîchies au lancement si elles ont plus de 3 h (et s'il reste plus de 40 crédits) | **Fait** |
| Lignes Plus/Moins 1,5 et 3,5 | **Partiel** — 2,5 / 3,5 / 4,5 quand les bookmakers les publient dans le marché principal ; la ligne 1,5 demande l'endpoint « alternate_totals » (une requête par match), trop coûteux pour l'offre gratuite |
| Suivi automatique des options (réussite, ROI, CLV par niveau, votes des spécialistes) | **Fait** — carte « Bilan du Lab » |
| API-Football (Europa League, compositions, blessures, minute du direct) | **En attente** d'une clé `API_FOOTBALL_KEY` |

---

## 1. Ce que fait le Lab aujourd'hui

1. Choix de 2 à 6 matchs cotés (Aujourd'hui / Demain / 48 h).
2. Dossier factuel : classement, 5 derniers résultats, cotes (meilleure + moyenne), modèle de Poisson, actualités.
3. Quatre agents IA parlent (Data Scientist, Scout, Quant, Contrarian), le Quant propose 3 à 5 sélections.
4. Le Chairman (IA) compose 3 options ; l'application vérifie chaque cote et complète un niveau manquant.
5. Affichage : cote, « chance estimée » (donnée par l'IA) et « valeur » (= chance × cote − 1).

## 2. Constats (mesurés)

| # | Constat | Gravité | Preuve |
|---|---|---|---|
| 1 | **Le modèle statistique s'écarte trop du marché** | Critique | Sur 150 sélections 1X2 réelles en base : écart moyen modèle/marché **7,3 pts** (médiane 4,5 pts), **35 écarts > 10 pts**. Le modèle annonce une « valeur » > 5 % sur **54 sélections sur 150 (36 %)** — irréaliste face à des bookmakers efficients (une vraie valeur est rare, typiquement 2–5 % des sélections). |
| 2 | **Les probabilités finales viennent de l'IA**, pas d'un calcul | Critique | `estimatedProbability` est saisie par le modèle de langage ; ex. ticket du 13/12 : explication « cote 2,32 » pour une cote réelle de 2,45 ; probabilités en % au lieu de 0–1 (corrigé). |
| 3 | Modèle de Poisson naïf | Élevée | Totaux de la saison (pas de domicile/extérieur séparés, pas de pondération récente, pas de correction des nuls type Dixon-Coles, avantage du terrain fixe ×1,1/×0,9 identique partout, aucun « rétrécissement » vers la moyenne en début de saison). |
| 4 | Marchés limités | Élevée | Seulement 1X2 et Plus/Moins. Vérifié le 13/12 : chez les bookmakers français, The Odds API ne fournit ni double chance ni nul remboursé, et « les deux équipes marquent » seulement chez NetBet. Les prudents doivent donc se construire autrement (favori + plus de 1,5 but, ou deux favoris), d'où des prudents trop bas (1,15–1,33) aujourd'hui. |
| 5 | Cotes vieilles au moment de l'analyse | Moyenne | Rafraîchies 1 fois / 24 h par compétition (quota gratuit 500 crédits/mois). Un ticket peut reposer sur une cote qui a bougé. |
| 6 | Contexte faible | Moyenne | Pas de compositions ni de blessures structurées (source gratuite) ; le Scout ne lit que des titres d'articles. Il ne peut pas « bloquer » un pari quand un joueur clé est absent. |
| 7 | **Aucune mesure de performance** | Élevée | « Performances des agents » : 0 pari. Les tickets ne sont pas suivis : impossible de savoir si le Lab gagne ou perd, par niveau de risque. |
| 8 | Pas de mise conseillée | Moyenne | Le ticket ne dit pas combien miser ; aucune gestion de bankroll (Kelly fractionné). |
| 9 | Rôles redondants, coût en quota | Moyenne | Data Scientist et Quant font la même chose ; ~5 appels IA par analyse (1 à 4 min), quota Groq de 200 000 jetons/jour vite atteint. |
| 10 | Combinés sans contrôle de corrélation | Faible | Une seule sélection par match (bien), mais pas d'alerte sur des sélections liées (ex. même scénario de match). |

## 3. Propositions — « Lab v2 »

### Principe
**L'application calcule toutes les probabilités et toutes les cotes ; l'IA n'invente plus aucun chiffre.**
L'IA sert à : lire l'actualité (absences, compos) pour **écarter ou rétrograder** une sélection, rédiger l'explication courte.

### 3.1 Probabilités fiables (le cœur)
1. **Probabilité du marché** : moyenne sans marge des bookmakers français (Winamax, Betclic, Unibet, PMU, NetBet) — c'est la meilleure estimation disponible gratuitement.
2. **Modèle maison amélioré** : Poisson attaque/défense **domicile et extérieur séparés**, matchs récents pondérés (demi-vie ~ 8 matchs), **rétrécissement** vers la moyenne de la ligue, avantage du terrain **mesuré par championnat**, correction Dixon-Coles des petits scores.
3. **Mélange** : probabilité finale = 75 % marché + 25 % modèle (réglable). Résultat : plus de « fausses valeurs » à +15 %.
4. **Valeur** signalée seulement si (a) espérance > +3 % à la meilleure cote, (b) modèle et marché vont dans le même sens, (c) cote récente (< 6 h).
5. **Calibration mesurée** (score de Brier) sur les matchs terminés : on règle le mélange avec des chiffres, pas à l'intuition.

### 3.2 Tickets construits par l'application
- Génération de toutes les sélections possibles + optimisation sous contraintes :
  - **Prudent** : cote 1,40–1,90, probabilité ≥ 60 %, au plus 2 sélections ;
  - **Équilibré** : cote 2–3,5, probabilité ≥ 35 % ;
  - **Audacieux** : cote 4–10, 2 à 4 sélections, la meilleure espérance.
- Pas deux sélections contradictoires entre options ; une sélection par match.
- **Mise conseillée** : Kelly au quart, plafonnée à 2 % de la bankroll (rien n'est joué sans validation).

### 3.3 Rôle de l'IA (plus court, plus utile)
- **Scout** : pour chaque sélection candidate, cherche dans l'actualité un fait qui la contredit (absent, rotation, coupe d'Europe en milieu de semaine) → *garde / rétrograde / écarte*, avec la source.
- **Contrarian** : un seul risque concret par option.
- **Chairman** : 1 phrase de conclusion par option. Les chiffres affichés sont ceux de l'application.
- 3 appels IA au lieu de 5 → analyse en ~30 s, moins de quota.

### 3.4 Données à ajouter
- **Marchés** : ajouter les lignes Plus/Moins 1,5 et 3,5 déjà fournies (prudents naturels : « plus de 1,5 but » ~1,25–1,40) ; « les deux équipes marquent » seulement si au moins 2 bookmakers la cotent. Double chance et nul remboursé ne sont pas fournis pour les bookmakers français.
- **Cotes fraîches** : rafraîchissement des matchs du jour à l'ouverture de l'analyse si cote > 3 h.
- **API-Football** (gratuit : 100 requêtes/jour) : compositions, blessures, minute et buteurs en direct, **Ligue Europa** (absente de l'offre gratuite de football-data.org).

### 3.5 Suivi des performances
- Chaque option de chaque ticket est **suivie automatiquement** (suivi fictif, distinct de la bankroll, jamais un pari enregistré) et réglée au coup de sifflet final.
- Tableau : taux de réussite, rendement et **CLV** (cote prise vs cote de clôture) par niveau de risque, sur 7 / 30 jours.

## 4. Feuille de route proposée

| Étape | Contenu | Effort | Gain |
|---|---|---|---|
| 1 | Probabilités calculées par l'app (marché + modèle amélioré), IA sans chiffres | 1 session | Fin des fausses valeurs ; tickets cohérents |
| 2 | Tickets optimisés + mise conseillée | 1 session | Prudent vraiment ~1,5, choix justifiés |
| 3 | Suivi automatique des tickets + tableau de performance | 1 session | On sait enfin si le Lab gagne |
| 4 | Lignes Plus/Moins 1,5 / 3,5 dans les tickets + cotes fraîches avant analyse | ½ session | Prudents autour de 1,5 (crédits The Odds API) |
| 5 | API-Football : compos, blessures, direct détaillé, Ligue Europa | 1 session | Contexte réel, Europa League ; nécessite une clé gratuite |

## 5. Coûts et limites

- The Odds API gratuit : 500 crédits/mois. 6 compétitions × 2 marchés × 1 fois/jour ≈ 360 crédits/mois. Ajouter 3 marchés
  ou rafraîchir plus souvent demande l'offre à 30 $/mois (20 000 crédits).
- Groq gratuit : 200 000 jetons/jour (gros modèle) ; le Lab v2 en consomme ~3× moins.
- Aucune méthode ne garantit un gain : l'objectif réaliste est de **ne proposer que des paris honnêtement chiffrés** et de **mesurer** les résultats.
