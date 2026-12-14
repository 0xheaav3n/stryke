import Link from "next/link";
import { CalendarDays, MapPin, Sparkles } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { formatTime } from "@/lib/format";
import { liveLabel } from "@/features/live/labels";
import type { FeaturedMatch } from "@/server/services/home";

/**
 * Image du jour : visuel du match phare, composé par l'application (écussons, terrain stylisé, couleurs de l'app).
 * Aucune photo n'est téléchargée : rien à licencier, et un repli propre si un écusson manque (initiales).
 */
export function FeaturedHero({ m }: { m: FeaturedMatch | null }) {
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
  return (
    <Hero>
      <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.18em] text-accent">
        <Sparkles className="size-3.5" /> Match du jour · {m.competition.name}
      </p>
      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <Side name={m.homeTeam.name} short={m.homeTeam.shortName} crest={m.homeTeam.crestUrl} pos={m.positions[0]} />
        <div className="text-center">
          {score ? (
            <p className="figure text-4xl font-semibold leading-none">
              {m.homeScore}
              <span className="mx-1 text-ink-3">–</span>
              {m.awayScore}
            </p>
          ) : (
            <p className="data text-3xl font-semibold leading-none">{formatTime(m.kickoff)}</p>
          )}
          <p className="mt-1.5 text-[11px] text-ink-3">{live ? <span className="font-medium text-accent">{liveLabel(m)}</span> : done ? "Terminé" : "coup d'envoi"}</p>
        </div>
        <Side name={m.awayTeam.name} short={m.awayTeam.shortName} crest={m.awayTeam.crestUrl} pos={m.positions[1]} />
      </div>
      {m.venue && (
        <p className="mt-3 flex items-center justify-center gap-1 text-[11px] text-ink-3">
          <MapPin className="size-3" /> {m.venue}
        </p>
      )}
      <div className="mt-4 flex justify-center gap-2">
        <Link href={`/matches/${encodeURIComponent(m.id)}`} className="rounded-lg border border-line-strong px-3 py-1.5 text-xs font-medium text-ink-2 hover:text-ink">
          Fiche du match
        </Link>
        {m.status === "SCHEDULED" && (
          <Link href={`/lab?match=${encodeURIComponent(m.id)}`} className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-bg">
            Analyser
          </Link>
        )}
      </div>
    </Hero>
  );
}

function Side({ name, short, crest, pos }: { name: string; short: string; crest: string | null; pos: number | null }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 text-center">
      <TeamCrest src={crest} short={short} name={name} size="lg" />
      <p className="w-full text-sm font-semibold leading-tight">{name}</p>
      {pos != null && <p className="text-[10px] text-ink-3">{pos}e du classement</p>}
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
