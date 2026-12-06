import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";

type EmptyStateProps = {
  title: string;
  subtitle?: string;
} & (
  | { icon: LucideIcon; illustration?: never }
  | { illustration: ComponentType<{ size?: number; className?: string }>; icon?: never }
);

export function EmptyState({ title, subtitle, ...rest }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center h-full text-text-tertiary px-4">
      {"illustration" in rest && rest.illustration ? (
        <rest.illustration size={140} className="mb-4 opacity-80" />
      ) : "icon" in rest && rest.icon ? (
        (() => { const Icon = rest.icon; return <Icon size={44} strokeWidth={1.25} className="mb-3 opacity-35" />; })()
      ) : null}
      <p className="text-[15px] font-semibold tracking-[-0.01em] text-text-secondary">{title}</p>
      {subtitle && <p className="text-[13px] mt-1 text-center max-w-[32ch] leading-[1.45]">{subtitle}</p>}
    </div>
  );
}
