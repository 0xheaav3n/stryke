import { cn } from "@/lib/cn";

export function EmptyState({ icon, title, children, className }: { icon: React.ReactNode; title: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-xl border border-dashed border-line px-6 py-8 text-center", className)}>
      <div className="mb-3 grid size-10 place-items-center rounded-full border border-line bg-surface-2 text-ink-3">{icon}</div>
      <p className="text-sm font-medium text-ink">{title}</p>
      {children && <div className="mt-1 max-w-sm text-xs leading-relaxed text-ink-3">{children}</div>}
    </div>
  );
}
