/** Au lancement du serveur Node : prépare la base si besoin, puis démarre l'ordonnanceur d'actualités. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Base en ligne (Turso) : tables créées ou mises à jour avant de servir les pages.
  const { dbConfig } = await import("@/server/db-url");
  if (dbConfig().remote) {
    const { ensureDatabase } = await import("@/server/schema-setup");
    await ensureDatabase().catch((e) => console.error("[base] préparation impossible :", e instanceof Error ? e.message : e));
  }

  // Hébergement sans serveur : pas d'ordonnanceur permanent (la collecte se lance depuis la page Actu).
  const { isServerless } = await import("@/server/runtime");
  if (isServerless()) return;
  const { startNewsScheduler } = await import("@/server/news/scheduler");
  await startNewsScheduler().catch((e) => console.error("[actualités] démarrage impossible :", e));
}
