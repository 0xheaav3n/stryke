import { cn } from "@/lib/cn";

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("sheen rounded-2xl border border-line bg-surface", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  icon,
  action,
  hint,
}: {
  title: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 pt-4 sm:px-5">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-sm font-medium text-ink">
          {icon && <span className="text-ink-3">{icon}</span>}
          {title}
        </h2>
        {hint && <div className="mt-0.5 text-xs text-ink-3">{hint}</div>}
      </div>
      {action && <div className="shrink-0 whitespace-nowrap">{action}</div>}
    </div>
  );
}
