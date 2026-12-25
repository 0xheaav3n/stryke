import Link from "next/link";
import { Search, Users } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";
import { STATS, POSITION, type StatKey } from "./logic";
import { playerRanking, searchPlayers } from "@/server/services/players";
import { backfillDetails } from "@/server/data-sources/espn-details";
import { knownPhotos, photosFor } from "@/server/services/player-photos";
import { after } from "next/server";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";

const fmt = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 2, minimumFractionDigits: n < 10 && n % 1 ? 2 : 0 });

/** Onglet Joueurs du Classement : classement d'une statistique dans la compétition choisie, et recherche. */
export async function PlayersView({ competition, stat, q, header }: { competition: { id: string; name: string }; stat: StatKey; q: string; header: React.ReactNode }) {
  const now = new Date();
  const base = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ v: "joueurs", c: competition.id, s: stat, ...(q ? { q } : {}) });
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    return `/classement?${p}`;
  };
  const playerHref = (ref: string) => `/classement/joueur/${encodeURIComponent(ref)}?c=${encodeURIComponent(competition.id)}`;

  const search = (
    <form action="/classement" className="relative mb-3" role="search">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
      <input name="q" defaultValue={q} placeholder="Rechercher un joueur…" className="field pl-9" autoComplete="off" enterKeyHint="search" />
      <input type="hidden" name="v" value="joueurs" />
      <input type="hidden" name="c" value={competition.id} />
      <input type="hidden" name="s" value={stat} />
    </form>
  );

  if (q.trim().length >= 2) {
    const found = await searchPlayers(q, now);
    const photos = await knownPhotos(found.map((p) => p.playerRef));
    after(() => photosFor(found.map((p) => ({ playerRef: p.playerRef, name: p.name, team: p.team?.name ?? null })), 6, 15_000).catch(() => {}));
    return (
      <div>
        {search}
        <div className="overflow-hidden rounded-3xl border border-line bg-surface">
          <div className="flex items-center justify-between px-4 pb-2 pt-4 sm:px-5">
            <h2 className="text-lg font-semibold tracking-tight">« {q} »</h2>
            <Link href={base({ q: undefined })} scroll={false} className="text-xs text-ink-3 hover:text-ink">Effacer</Link>
          </div>
          {found.length === 0 ? (
            <p className="px-4 pb-5 text-sm text-ink-3 sm:px-5">Aucun joueur trouvé cette saison.</p>
          ) : (
            found.map((p) => (
              <Link key={p.playerRef} href={playerHref(p.playerRef)} className="flex items-center gap-3 border-t border-line px-4 py-3 hover:bg-surface-2 sm:px-5">
                <PlayerPhoto src={photos.get(p.playerRef)} name={p.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px]">{p.name}</span>
                  <span className="flex items-center gap-1 truncate text-[11px] text-ink-3">
                    {p.team && <TeamCrest src={p.team.crestUrl} short={p.team.shortName} name={p.team.name} size="xs" />}
                    {p.team?.name ?? ""}
                  </span>
                </span>
                <span className="data text-right text-xs text-ink-3">{p.played} match{p.played > 1 ? "s" : ""}<br />{p.goals} but{p.goals > 1 ? "s" : ""} · {p.assists} passe{p.assists > 1 ? "s" : ""}</span>
              </Link>
            ))
          )}
        </div>
      </div>
    );
  }

  const { rows, coverage } = await playerRanking(competition.id, stat, now);
  // après l'affichage (la page n'attend pas) : fiches manquantes de cette compétition, puis photos des joueurs affichés
  after(async () => {
    if (ACTIVE_PROVIDER_ID === "real" && coverage.detailed < coverage.finished) await backfillDetails(competition.id, 12_000).catch(() => 0);
    await photosFor(rows.slice(0, 30).map((r) => ({ playerRef: r.playerRef, name: r.name, team: r.team?.name ?? null })), 8, 15_000).catch(() => {});
  });
  const current = STATS.find((s) => s.key === stat)!;
  const photos = await knownPhotos(rows.map((r) => r.playerRef));
  return (
    <div>
      {search}
      <div className="overflow-hidden rounded-3xl border border-line bg-surface">
        {header}
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-3 sm:px-5">
          {STATS.map((s) => (
            <Link
              key={s.key}
              href={base({ s: s.key })}
              scroll={false}
              className={cn("shrink-0 rounded-full border px-3 py-1.5 text-[12px] font-medium", s.key === stat ? "border-ink bg-ink text-bg" : "border-line text-ink-2 hover:text-ink")}
            >
              {s.label}
            </Link>
          ))}
        </div>
        {rows.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState icon={<Users className="size-5" />} title="Pas encore de stats joueurs">Les fiches des matchs de cette compétition arrivent au fil des mises à jour.</EmptyState>
          </div>
        ) : (
          <table className="w-full text-[15px]">
            <thead>
              <tr className="text-[12px] text-ink-3">
                <th className="w-8 py-2 pl-3 text-left font-medium sm:pl-5" aria-label="Rang" />
                <th className="py-2 pl-1 text-left font-medium">Joueur</th>
                <th className="w-14 py-2 text-center font-medium">Matchs</th>
                <th className="w-14 py-2 text-center font-medium">Moyenne</th>
                <th className="w-12 py-2 pr-3 text-center font-semibold text-ink-2 sm:pr-5">{current.short}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.playerRef} className="relative border-t border-line transition-colors hover:bg-surface-2">
                  <td className="data py-3 pl-3 text-ink-3 sm:pl-5">{i > 0 && rows[i - 1]!.value === r.value ? "" : i + 1}</td>
                  <td className="max-w-0 py-3 pl-1">
                    <Link href={playerHref(r.playerRef)} className="flex min-w-0 items-center gap-2.5 after:absolute after:inset-0">
                      <PlayerPhoto src={photos.get(r.playerRef)} name={r.name} />
                      <span className="min-w-0">
                        <span className="block truncate">{r.name}</span>
                        <span className="flex items-center gap-1 truncate text-[11px] text-ink-3">
                          {r.team && <TeamCrest src={r.team.crestUrl} short={r.team.shortName} name={r.team.name} size="xs" />}
                          {[r.team?.shortName, r.position ? POSITION[r.position] : null].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="data py-3 text-center text-ink-2">{r.played}</td>
                  <td className="data py-3 text-center text-ink-2">{fmt(r.perGame)}</td>
                  <td className="data py-3 pr-3 text-center font-semibold sm:pr-5">{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-3 text-xs text-ink-3">
        Fiches détaillées : {coverage.detailed} matchs sur {coverage.finished} joués cette saison.{coverage.detailed < coverage.finished ? " Les autres arrivent en continu, et à chaque ouverture de cet onglet." : ""} Touche un joueur pour sa fiche.
      </p>
    </div>
  );
}
