/**
 * Adresse de la base : Turso (en ligne, ex. Netlify) si TURSO_DATABASE_URL est défini,
 * sinon le fichier SQLite local. Même moteur (libSQL) dans les deux cas.
 * Le jeton Turso reste côté serveur, jamais envoyé au navigateur.
 */
export function dbConfig() {
  const remote = process.env.TURSO_DATABASE_URL?.trim();
  if (remote) return { url: remote, authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined, remote: true as const };
  return { url: process.env.DATABASE_URL?.trim() || "file:./prisma/dev.db", authToken: undefined, remote: false as const };
}
