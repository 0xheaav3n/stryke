import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { formatOdds, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { DuoBackdrop } from "@/features/matches/duo-backdrop";
import type { Glance } from "@/server/services/glance";
import { liveLabel } from "@/features/live/labels";
import type { FeaturedMatch } from "@/server/services/home";

/**
 * Image du jour : visuel du match phare, composé par l'application (écussons, terrain stylisé, couleurs de l'app).
 * Aucune photo n'est téléchargée : rien à licencier, et un repli propre si un écusson manque (initiales).
 */
export function FeaturedHero({ m, colors, glance, now }: { m: FeaturedMatch | null; colors: { home: string; away: string }; glance?: Glance; now: Date }) {
  if (!m)
    return (
      <Hero>
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <CalendarDays className="size-6 text-accent" />
          <p className="text-lg font-semibold">Pas de match aujourd&apos;hui</p>
          <p className="max-w-xs text-sm text-ink-2">Aucune rencontre des compétitions suivies n&apos;est programmée dans les prochaines 24 heures.</p>
          <Link href="/matches" className="mt-1 text-sm font-medium text-accent">
            Voir le calendrier ›
          </Link>
        </div>
      </Hero>
    );
  const live = m.status === "LIVE";
  const done = m.status === "FINISHED";
  const score = (live || done) && m.homeScore != null && m.awayScore != null;
  const probs = !live && !done ? glance?.probs ?? null : null;
  const left = m.status === "SCHEDULED" ? m.kickoff.getTime() - now.getTime() : 0;
  const countdown = left > 0 ? (left < 3600_000 ? `dans ${Math.max(1, Math.round(left / 60_000))} min` : `dans ${Math.floor(left / 3600_000)} h ${String(Math.round((left % 3600_000) / 60_000)).padStart(2, "0")}`) : null;
  return (
    <Link href={`/matches/${encodeURIComponent(m.id)}`} className="relative block overflow-hidden rounded-3xl border border-line bg-surface px-4 pb-4 pt-3.5 active:scale-[0.99] sm:px-6">
      <DuoBackdrop home={colors.home} away={colors.away} strength={0.75} fade="var(--color-surface)" />
      <div className="relative">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate text-ink/80">{m.competition.name} · À la une</span>
          {glance?.pick ? <span className="shrink-0 rounded-full bg-accent/15 px-2.5 py-0.5 font-medium text-accent">Prono du Lab</span> : live ? <span className="shrink-0 rounded-full bg-neg/20 px-2.5 py-0.5 font-semibold text-neg">{liveLabel(m)}</span> : null}
        </div>
        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <Side name={m.homeTeam.name} short={m.homeTeam.shortName} crest={m.homeTeam.crestUrl} pos={m.positions[0]} />
          <div className="text-center">
            {score ? (
              <p className={cn("figure text-4xl font-semibold leading-none", live && "text-accent")}>
                {m.homeScore}
                <span className="mx-1 text-ink/50">–</span>
                {m.awayScore}
              </p>
            ) : (
              <p className="figure text-4xl font-semibold leading-none">{formatTime(m.kickoff)}</p>
            )}
            <p className="mt-1.5 text-[11px] text-ink/70">{live ? "en direct" : done ? "Terminé" : countdown ?? "coup d'envoi"}</p>
          </div>
          <Side name={m.awayTeam.name} short={m.awayTeam.shortName} crest={m.awayTeam.crestUrl} pos={m.positions[1]} />
        </div>
        {probs && (
          <div className="mt-4">
            <div className="flex h-1.5 gap-[3px]">
              <i className="block rounded-full" style={{ flex: probs[0], background: colors.home }} />
              <i className="block rounded-full bg-line-strong" style={{ flex: probs[1] }} />
              <i className="block rounded-full" style={{ flex: probs[2], background: colors.away }} />
            </div>
            <div className="data mt-1.5 flex justify-between text-xs font-semibold">
              <span>{Math.round(probs[0] * 100)} %</span>
              <span className="font-normal text-ink-3">nul {Math.round(probs[1] * 100)} %</span>
              <span>{Math.round(probs[2] * 100)} %</span>
            </div>
          </div>
        )}
        {glance?.pick && (
          <p className="mt-3 truncate rounded-xl bg-black/25 px-3 py-2 text-xs text-ink-2">
            <span className="font-semibold text-accent">{glance.pick.label}</span>
            {glance.pick.probability != null ? ` · ${Math.round(glance.pick.probability * 100)} %` : ""} · cote {formatOdds(glance.pick.odds)}
          </p>
        )}
      </div>
    </Link>
  );
}

function Side({ name, short, crest, pos }: { name: string; short: string; crest: string | null; pos: number | null }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 text-center">
      <TeamCrest src={crest} short={short} name={name} size="lg" className="drop-shadow-[0_6px_14px_rgba(0,0,0,0.5)]" />
      <p className="w-full text-sm font-semibold leading-tight">{name}</p>
      {pos != null && <p className="text-[10px] text-ink/60">{pos}e du classement</p>}
    </div>
  );
}

function Hero({ children }: { children: React.ReactNode }) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-accent/20 bg-surface px-4 py-5 sm:px-6">
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(80% 90% at 50% 0%, rgba(197,243,104,0.16), transparent 65%), radial-gradient(60% 60% at 100% 100%, rgba(79,140,255,0.10), transparent 70%)" }} />
      {/* terrain stylisé */}
      <svg aria-hidden viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 size-full opacity-[0.07]">
        <g fill="none" stroke="currentColor" strokeWidth="1.5" className="text-ink">
          <rect x="10" y="10" width="380" height="180" rx="4" />
          <line x1="200" y1="10" x2="200" y2="190" />
          <circle cx="200" cy="100" r="34" />
          <rect x="10" y="55" width="52" height="90" />
          <rect x="338" y="55" width="52" height="90" />
        </g>
      </svg>
      <div className="relative">{children}</div>
    </section>
  );
}
