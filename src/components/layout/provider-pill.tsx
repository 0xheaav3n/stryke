import { getProvider } from "@/server/data-sources/registry";
import { cn } from "@/lib/cn";

/** Rappel permanent de la source des données (statique : ne lit pas la base). */
export function ProviderPill({ compact = false }: { compact?: boolean }) {
  const info = getProvider().info;
  return (
    <div
      className={cn(
        "flex items-center gap-2 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium",
        info.isFictional ? "border-warn/30 bg-warn/10 text-warn" : "border-accent/30 bg-accent/10 text-accent",
      )}
      title={info.description}
    >
      <span className={cn("size-1.5 rounded-full", info.isFictional ? "bg-warn" : "bg-accent")} />
      {compact ? (info.isFictional ? "DEMO" : "Données réelles") : info.isFictional ? `Source : ${info.name}` : (
        <span className="whitespace-normal leading-snug">Données réelles · {info.name}</span>
      )}
    </div>
  );
}
