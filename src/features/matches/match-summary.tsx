import { TeamCrest } from "@/components/ui/team-crest";
import { formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { PlayerGame, TeamGame } from "./insights";
import { goalLines, lastFive, matchTrends, playerTrends, readable, record, shotTotals, teamTrends, type Rate } from "./summary";

interface SideTeam {
  name: string;
  shortName: string;
  crestUrl: string | null;
  color: string;
}

const FORM_TONE: Record<string, string> = { V: "bg-pos", N: "bg-ink-3", D: "bg-neg" };
const fr1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

/** Abréviation en 3 lettres (« BAR », « ELC »). */
export function abbr(t: { name: string; shortName: string }) {
  const base = (t.shortName.length <= 4 ? t.shortName : t.name).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const words = base.split(/\s+/).filter((w) => !/^(fc|cf|ac|as|sc|rc|cd|ud|sd|de|la|real|club)$/i.test(w));
  const w = (words[0] ?? base).replace(/[^a-z]/gi, "");
  return w.slice(0, 3).toUpperCase();
}

/**
 * Résumé du match, à lire d'un seul défilement : tout en « X sur 10 » sur les 10 derniers matchs des deux équipes.
 * Fond noir ; les couleurs des clubs ne servent qu'aux données (et teintent les cartes du club concerné).
 * Le vert Stryke est réservé à l'avis du Lab.
 */
export function MatchSummary({
  home,
  away,
  games,
  players,
  expectedGoals,
  positions,
  pick,
}: {
  home: SideTeam;
  away: SideTeam;
  games: { home: TeamGame[]; away: TeamGame[] };
  players: { home: { name: string; games: PlayerGame[] }[]; away: { name: string; games: PlayerGame[] }[] };
  expectedGoals: { home: number; away: number } | null;
  positions: [number | null, number | null];
  pick: { pick: string; probability: number | null; odds: number; value: boolean; expectedValue: number | null } | null;
}) {
  const H = { ...home, ink: readable(home.color), code: abbr(home) };
  const A = { ...away, ink: readable(away.color), code: abbr(away) };
  const side = (s: "home" | "away") => (s === "home" ? H : A);
  if (games.home.length < 3 || games.away.length < 3)
    return <p className="rounded-2xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-2">Pas encore assez de matchs joués pour résumer cette rencontre.</p>;

  const rh = record(games.home), ra = record(games.away);
  const fh = lastFive(games.home), fa = lastFive(games.away);
  const top = matchTrends(games.home, games.away)[0];
  const lines = goalLines(games.home, games.away);
  const sh = shotTotals(games.home), sa = shotTotals(games.away);
  const tt = [...teamTrends(games.home, home.name, "home").slice(0, 1), ...teamTrends(games.away, away.name, "away").slice(0, 1)];
  const pt = playerTrends([...players.home.map((p) => ({ ...p, side: "home" as const })), ...players.away.map((p) => ({ ...p, side: "away" as const }))]);
  const pair = (a: React.ReactNode, b: React.ReactNode) => (
    <>
      <span style={{ color: H.ink }}>{H.code}</span> <b className="text-ink">{a}</b> <span className="text-ink-3">·</span> <span style={{ color: A.ink }}>{A.code}</span> <b className="text-ink">{b}</b>
    </>
  );
  const glow = (c: string, pct = 16) => ({ background: `linear-gradient(90deg, color-mix(in oklab, ${c} ${pct}%, transparent), var(--color-surface) 72%)`, borderLeftColor: c });

  return (
    <div>
      {/* lignes clés */}
      <dl className="divide-y divide-line border-y border-line text-xs">
        {expectedGoals && <Row k="Buts attendus" v={pair(fr1.format(expectedGoals.home), fr1.format(expectedGoals.away))} />}
        <Row k="10 derniers" v={pair(`${rh.won}V ${rh.drawn}N ${rh.lost}D`, `${ra.won}V ${ra.drawn}N ${ra.lost}D`)} />
        <Row k="5 derniers" v={<span className="flex items-center gap-2"><Form f={fh.form} /><Form f={fa.form} /></span>} />
        {(positions[0] != null || positions[1] != null) && <Row k="Classement" v={pair(positions[0] != null ? `${positions[0]}e` : "–", positions[1] != null ? `${positions[1]}e` : "–")} />}
      </dl>

      {/* tendance n°1 */}
      {top && (
        <>
          <Title>Tendance n°1</Title>
          {(() => {
            const lead = top.home.hits / top.home.n >= top.away.hits / top.away.n ? H : A;
            const best = lead === H ? top.home : top.away;
            return (
              <div className="rounded-[20px] border border-l-4 border-line px-4 py-4" style={glow(lead.color, 18)}>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[22px] font-extrabold uppercase leading-none tracking-tight text-balance">{top.title}</p>
                  <p className="figure shrink-0 text-5xl font-bold leading-none" style={{ color: lead.ink }}>
                    {best.hits}/{best.n}
                  </p>
                </div>
                <p className="mt-3 text-[13px] leading-relaxed text-ink-2">
                  <b style={{ color: H.ink }}>{home.name}</b> : {top.phrase} dans {top.home.hits} de ses {top.home.n} derniers matchs. <b style={{ color: A.ink }}>{away.name}</b> : {top.away.hits} sur {top.away.n}.
                </p>
              </div>
            );
          })()}
        </>
      )}

      {/* avis du Lab */}
      {pick && (
        <div className="mt-2.5 flex items-center justify-between gap-3 rounded-2xl border border-accent/30 bg-surface px-4 py-3 text-[13px]">
          <p className="min-w-0">
            <span className="font-semibold text-accent">Le Lab : </span>
            <span className="text-ink">{pick.pick}</span>
            <span className="data text-ink-2">
              {pick.probability != null ? ` · ${Math.round(pick.probability * 100)} %` : ""} · cote {formatOdds(pick.odds)}
            </span>
          </p>
          {pick.value && pick.expectedValue != null && pick.expectedValue > 0 && <span className="shrink-0 rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] text-accent">valeur +{Math.round(pick.expectedValue * 100)} %</span>}
        </div>
      )}

      {/* résultats */}
      <Title>Résultats · 10 derniers</Title>
      <div className="grid grid-cols-3 gap-2 text-center">
        <Tile style={glow(H.color, 12)}>
          <p className="figure text-[26px] font-bold" style={{ color: H.ink }}>{rh.won}/{rh.n}</p>
          <p className="text-[11px] text-ink-2">victoires {home.shortName}</p>
        </Tile>
        <Tile>
          <p className="figure mt-0.5 text-[22px] font-bold text-ink-2">NUL</p>
          <p className="text-[11px] text-ink-2">{H.code} {rh.drawn} · {A.code} {ra.drawn}</p>
        </Tile>
        <Tile style={glow(A.color, 12)}>
          <p className="figure text-[26px] font-bold" style={{ color: A.ink }}>{ra.won}/{ra.n}</p>
          <p className="text-[11px] text-ink-2">victoires {away.shortName}</p>
        </Tile>
      </div>

      {/* buts */}
      <Title>Buts · les deux marquent</Title>
      <div className="space-y-3">
        {lines.map((l) => (
          <div key={l.key}>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm font-semibold">{l.label}</p>
              <p className="data text-[11px]">{pair(`${l.home.hits}/${l.home.n}`, `${l.away.hits}/${l.away.n}`)}</p>
            </div>
            <div className="relative mt-1.5 space-y-1">
              <Bar r={l.home} color={H.color} />
              <Bar r={l.away} color={A.color} />
              <i aria-hidden className="absolute -bottom-0.5 -top-0.5 left-1/2 w-px bg-ink-3" />
            </div>
          </div>
        ))}
        <p className="text-[11px] text-ink-3">10 derniers matchs de chaque équipe · le trait marque 5 sur 10</p>
      </div>

      {/* tirs */}
      {(sh.shots || sh.onTarget) && (
        <>
          <Title>Attaque · 10 derniers</Title>
          <div className="grid grid-cols-3 gap-2">
            <Duo label="Buts / match" a={sh.goalsPerGame != null ? fr1.format(sh.goalsPerGame) : "–"} b={sa.goalsPerGame != null ? fr1.format(sa.goalsPerGame) : "–"} H={H} A={A} />
            <Duo label="Tirs" a={sh.shots ? String(sh.shots.total) : "–"} b={sa.shots ? String(sa.shots.total) : "–"} H={H} A={A} />
            <Duo label="Cadrés" a={sh.onTarget ? String(sh.onTarget.total) : "–"} b={sa.onTarget ? String(sa.onTarget.total) : "–"} H={H} A={A} />
          </div>
        </>
      )}

      {/* forme et séries */}
      <Title>Forme et séries</Title>
      <div className="space-y-2">
        {[
          { t: H, f: fh, r: rh },
          { t: A, f: fa, r: ra },
        ].map(({ t, f, r }) => (
          <div key={t.name} className="rounded-2xl border border-l-[3px] border-line px-3.5 py-3" style={glow(t.color)}>
            <div className="flex items-center gap-2">
              <TeamCrest src={t.crestUrl} short={t.shortName} name={t.name} size="sm" />
              <p className="min-w-0 flex-1 truncate text-sm font-semibold">{t.name}</p>
              <Form f={f.form} />
              <span className="data rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-semibold">{f.points} pts</span>
            </div>
            <p className="mt-1.5 text-xs text-ink-2">
              10 derniers : <b className="text-ink">{r.won}V {r.drawn}N {r.lost}D</b>, marque {fr1.format(goalsFor(t === H ? games.home : games.away))}, encaisse {fr1.format(goalsAgainst(t === H ? games.home : games.away))}
            </p>
          </div>
        ))}
        {tt.map((x) => (
          <div key={x.title} className="rounded-2xl border border-l-[3px] border-line px-3.5 py-3" style={glow(side(x.side).color)}>
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-semibold">{x.title}</p>
              <span className="data shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-semibold">
                {x.rate.hits} SUR {x.rate.n}
              </span>
            </div>
            <p className="mt-1 text-xs text-ink-2">{x.text}</p>
          </div>
        ))}
      </div>

      {/* joueurs */}
      {pt.length > 0 && (
        <>
          <Title>Joueurs · les plus réguliers</Title>
          <div className="space-y-2">
            {pt.map((p) => {
              const t = side(p.side);
              return (
                <div key={`${p.side}-${p.name}`} className="flex items-center gap-3 rounded-2xl border border-l-[3px] border-line px-3.5 py-2.5" style={glow(t.color, 10)}>
                  <TeamCrest src={t.crestUrl} short={t.shortName} name={t.name} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {p.name}
                      <span className="ml-1.5 rounded border border-line-strong px-1 py-px text-[10px] font-semibold" style={{ color: t.ink }}>
                        {t.code}
                      </span>
                    </p>
                    <p className="text-xs text-ink-2">{p.prop}</p>
                  </div>
                  <div className="text-right">
                    <p className="figure inline-block rounded-lg bg-surface-3 px-2 py-0.5 text-lg font-bold">{Math.round((p.rate.hits / p.rate.n) * 100)} %</p>
                    <p className="data mt-0.5 text-[10px] text-ink-3">
                      {p.rate.hits} sur {p.rate.n}
                      {p.streak >= 2 ? ` · ${p.streak} de suite` : ""}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-ink-3">Matchs joués parmi les 10 derniers de l&apos;équipe, quand la fiche détaillée existe.</p>
        </>
      )}
    </div>
  );
}

const goalsFor = (g: TeamGame[]) => (g.length ? g.reduce((a, x) => a + x.gf, 0) / g.length : 0);
const goalsAgainst = (g: TeamGame[]) => (g.length ? g.reduce((a, x) => a + x.ga, 0) / g.length : 0);

function Title({ children }: { children: React.ReactNode }) {
  return <p className="mb-2.5 mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">{children}</p>;
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-3">{k}</dt>
      <dd className="data text-right text-ink-2">{v}</dd>
    </div>
  );
}

function Form({ f }: { f: string }) {
  return (
    <span className="flex gap-[3px]" aria-label={`Forme : ${f}`}>
      {[...f].map((r, i) => (
        <i key={i} className={cn("grid size-[17px] place-items-center rounded text-[9px] font-bold not-italic text-bg", FORM_TONE[r])}>
          {r}
        </i>
      ))}
    </span>
  );
}

function Tile({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div className={cn("rounded-2xl border border-line bg-surface px-1.5 py-3", style && "border-b-[3px]")} style={style ? { ...style, borderLeftColor: undefined, borderBottomColor: style.borderLeftColor as string } : undefined}>
      {children}
    </div>
  );
}

function Bar({ r, color }: { r: Rate; color: string }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
      <div className="h-full rounded-full" style={{ width: `${r.n ? (r.hits / r.n) * 100 : 0}%`, background: color }} />
    </div>
  );
}

function Duo({ label, a, b, H, A }: { label: string; a: string; b: string; H: { ink: string; code: string }; A: { ink: string; code: string } }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-3 py-2.5">
      <p className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-ink-3">{label}</p>
      <p className="mt-1.5 flex items-baseline justify-between text-[11px] text-ink-2">
        {H.code}
        <b className="figure text-[17px]" style={{ color: H.ink }}>{a}</b>
      </p>
      <p className="flex items-baseline justify-between text-[11px] text-ink-2">
        {A.code}
        <b className="figure text-[17px]" style={{ color: A.ink }}>{b}</b>
      </p>
    </div>
  );
}
