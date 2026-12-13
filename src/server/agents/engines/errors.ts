/** Erreurs communes aux moteurs IA. */
export class EngineError extends Error {}
/** Réponse reçue mais inexploitable (JSON tronqué ou invalide) : l'appelant peut réessayer. */
export class EngineParseError extends EngineError {}
/** Quota du fournisseur atteint : réessayer la même intervention après `waitSeconds`. */
export class EngineRateLimitError extends EngineError {
  constructor(public waitSeconds: number, message: string) {
    super(message);
  }
}
/** Quota du JOUR épuisé sur tous les modèles disponibles : inutile d'attendre quelques secondes. */
export class EngineQuotaExhaustedError extends EngineRateLimitError {}
