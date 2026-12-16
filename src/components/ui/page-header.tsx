export function PageHeader({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && (
          <p className="mb-1.5 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.14em] text-ink-3">
            <span aria-hidden className="h-px w-4 bg-accent/70" />
            {eyebrow}
          </p>
        )}
        <h1 className="text-[26px] font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-ink-2">{description}</p>}
      </div>
      {action}
    </div>
  );
}
