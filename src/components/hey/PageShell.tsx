import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** Header and scroll area shared by the full-page views. */
export function PageShell({
  icon: Icon,
  title,
  count,
  actions,
  children,
}: {
  icon: LucideIcon;
  title: string;
  count?: number;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-bg-app">
      <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border-primary shrink-0 bg-bg-primary">
        <div className="flex items-center gap-2 min-w-0">
          <Icon size={18} className="text-accent shrink-0" aria-hidden="true" />
          <h1 className="text-base font-semibold text-text-primary truncate">{title}</h1>
          {!!count && (
            <span className="text-xs text-text-tertiary bg-bg-tertiary px-2 py-0.5 rounded-full tabular-nums">{count}</span>
          )}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
      <div className="flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}
