import { ExternalLink } from "lucide-react";
import type { DigestItem, DigestKind } from "@/server/news/digest";

export const KIND_LABEL: Record<DigestKind, string> = {
  ABSENCE: "Absent",
  RETOUR: "Retour",
  COMPO: "Compo",
  MERCATO: "Mercato",
  FORME: "Forme",
  CONTEXTE: "Contexte",
};
const KIND_TONE: Record<DigestKind, string> = {
  ABSENCE: "bg-neg/10 text-neg",
  RETOUR: "bg-pos/10 text-pos",
  COMPO: "bg-accent/10 text-accent",
  MERCATO: "bg-surface-2 text-ink-2",
  FORME: "bg-warn/10 text-warn",
  CONTEXTE: "bg-surface-2 text-ink-2",
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "non daté";

/** Liste de points courts : étiquette, club en gras, une phrase, puis la source cliquable. */
export function DigestList({ items }: { items: DigestItem[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((i) => (
        <li key={`${i.articleId}-${i.text.slice(0, 20)}`} className="py-2.5 first:pt-0 last:pb-0">
          <p className="text-sm leading-snug">
            <span className={`mr-1.5 inline-block rounded px-1.5 py-0.5 align-[1px] text-[10px] font-semibold uppercase ${KIND_TONE[i.kind]}`}>{KIND_LABEL[i.kind]}</span>
            {i.team && <strong className="font-semibold">{i.team} · </strong>}
            {i.text}
          </p>
          <a href={i.url} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-ink-3 hover:underline">
            {i.source} · {when(i.publishedAt)} <ExternalLink className="size-3" />
          </a>
        </li>
      ))}
    </ul>
  );
}
