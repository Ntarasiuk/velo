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
    <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-bg-primary">
      <div className="flex items-center justify-between gap-3 px-5 h-12 border-b border-border-secondary shrink-0 bg-bg-primary">
        <div className="flex items-center gap-2 min-w-0">
          <Icon size={16} className="text-text-secondary shrink-0" aria-hidden="true" />
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-text-primary truncate">{title}</h1>
          {!!count && (
            <span className="text-[12px] text-text-tertiary tabular-nums">{count}</span>
          )}
        </div>
        {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
      </div>
      <div className="flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}
