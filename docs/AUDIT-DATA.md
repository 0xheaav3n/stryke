# Audit des données et du Lab (14 décembre 2026)

Inventaire de ce que l'application utilise aujourd'hui, de ce qui manque, et des pistes classées par intérêt.
Chiffres relevés sur la base réelle et sur le Lab en production.

## 1. Ce que l'application a aujourd'hui

| Donnée | Source | Couverture | État |
|---|---|---|---|
| Calendrier, scores, direct | football-data.org (gratuit) | Premier League, Championship, Liga, Serie A, Bundesliga, Ligue 1, Ligue des champions ; 14 jours à venir, 8 semaines passées | Bon. Minute de jeu pas toujours fournie en direct. |
| Classements | football-data.org | Les 6 championnats | Bon. |
| Cotes | The Odds API, bookmakers agréés en France | 1N2 et Plus/Moins 2,5 / 3,5 / 4,5 buts | Partiel : environ la moitié des matchs à venir ont une cote à un instant donné (les bookmakers publient tard, et les crédits limitent les rafraîchissements). |
| Actualités | 8 flux RSS publics (L'Équipe, RMC, So Foot, BBC, Guardian, Sky, ESPN, The Athletic) | Titres et résumés, classés A à E | Utile mais surtout des niveaux C/D (presse, rumeurs) ; peu d'infos de composition fiables. |
| Ligue 2, Europa League | API-Football (gratuit) | Hier, aujourd'hui, demain uniquement | **Bloqué** : compte API-Football suspendu. Code prêt, inactif. |
| Statistiques de match (tirs, xG, possession) | — | — | **Absent** (0 ligne en base) : aucune source gratuite branchée. |
| Compositions, blessures structurées | — | — | **Absent** : seulement via les actualités. |

Budget des sources gratuites : football-data 10 requêtes/min ; The Odds API 500 crédits/mois (environ 430 restants) ;
Groq et Gemini, quotas gratuits par jour (relais automatique entre modèles, puis règles de l'application).

## 2. Le calcul des tickets

- Chance retenue = 75 % avis des bookmakers (marge retirée) + 25 % modèle maison.
- Modèle maison : buts marqués et encaissés (loi de Poisson), pondérés par la récence et le classement.
  Il s'écarte en moyenne de 7 points des bookmakers : il sert de contrôle, pas d'oracle.
- **Aucune preuve de performance pour l'instant** : le bilan du Lab n'a encore aucune option réglée
  (toutes en attente des matchs du 18 au 20 décembre). Il faut 4 à 6 semaines de suivi pour juger.

## 3. Problèmes constatés dans le Lab (corrigés dans cette version)

| Problème | Correction |
|---|---|
| Les analyses s'empilent : 6 analyses des mêmes 6 matchs en une soirée, toutes affichées en onglets au titre identique. | Le dernier pronostic est mis en avant ; les relances sur les mêmes matchs sont masquées (« 6 analyses plus anciennes masquées ») ; historique replié, avec noms des matchs et dates. |
| Bouton de lancement noyé, résultat difficile à trouver. | Ordre de la page : 1. Nouveau pronostic, 2. discussion en cours, 3. dernier pronostic (verdict + 3 tickets + discussion), 4. historique. |
| Bulles illisibles : codes (C9, M3, N3), sigles (EV, p_modèle), 4 à 8 votes par message, textes de 400 à 1 300 caractères. | Fil de discussion façon messagerie : une phrase d'argument par spécialiste, ses avis en lignes courtes (« ✓ Victoire de Cardiff · 2,60 — forme solide »), 3 avis visibles puis « + N autres avis ». Codes et sigles traduits automatiquement ; consignes de l'IA réécrites (12 mots max, pas de sigle). |
| Tickets remplis de jargon (marché / modèle / retenue, espérance, ¼ Kelly). | « 6 chances sur 10 · cote un peu trop basse pour être rentable · pas de mise conseillée ». Les chiffres détaillés restent dans « Détails des calculs ». |
| La salle animée (personnages, lecture pas à pas) ralentissait la lecture. | Remplacée par le fil de discussion, en direct comme après coup. |

## 4. Ce qui manque, par ordre d'intérêt

1. **Statistiques de tirs et cotes de clôture de référence** — fichiers CSV gratuits de football-data.co.uk
   (téléchargement proposé par le site, mis à jour deux fois par semaine) : tirs, tirs cadrés, corners, cartons,
   et cotes de clôture de plusieurs bookmakers dont Pinnacle, pour tous les championnats suivis **et la Ligue 2**.
   Apport : modèle fondé sur les tirs (plus stable que les buts), vraie mesure de la qualité des cotes prises
   (CLV contre Pinnacle), historique Ligue 2 et calendrier du week-end avec cotes. Coût : zéro ; à valider :
   conditions d'utilisation du site (usage privé non commercial), et autoriser l'hôte dans l'environnement de test.
2. **Ligue 2 et Europa League** — soit réactiver le compte API-Football (limité à J-1/J+1), soit s'appuyer sur
   football-data.co.uk (point 1) pour la Ligue 2.
3. **Marché « les deux équipes marquent »** — le modèle sait déjà le calculer ; il suffit de demander ce marché
   à The Odds API (un crédit de plus par appel). À faire en surveillant le budget mensuel.
4. **Fatigue et calendrier** — déjà en base : nombre de jours de repos, match de coupe d'Europe en semaine.
   À ajouter au modèle et au dossier des spécialistes (aucune nouvelle source nécessaire).
5. **Calibrage sur résultats réels** — une fois 100 à 200 options réglées : vérifier que « 6 chances sur 10 »
   gagne bien environ 6 fois sur 10, et ajuster le poids du modèle (25 %) en conséquence.
6. **Éviter les relances inutiles** — si la même période est relancée moins de 2 h après, avec les mêmes cotes,
   proposer de rouvrir l'analyse existante plutôt que de consommer du quota d'IA.
7. **Compositions et blessures fiables** — aucune source gratuite stable aujourd'hui ; les actualités restent la
   seule voie (niveau A/B seulement pour peser sur un vote).

## 5. Ce qui ne changera pas

- Aucun chiffre inventé : les probabilités viennent de l'application, l'IA vote et explique.
- Aucun pari enregistré sans validation de l'utilisateur ; aucun argent réel.
- Aucune clé côté navigateur, aucun contournement de paywall, aucune donnée fictive.
