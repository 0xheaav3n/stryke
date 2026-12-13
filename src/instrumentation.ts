/** Démarre l'ordonnanceur d'actualités une fois, au lancement du serveur Node. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startNewsScheduler } = await import("@/server/news/scheduler");
  await startNewsScheduler().catch((e) => console.error("[actualités] démarrage impossible :", e));
}
