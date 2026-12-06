import { HELP_CATEGORIES } from "@/constants/helpContent";
import { navigateToHelp } from "@/router/navigate";

interface HelpSidebarProps {
  activeTopic: string;
}

export function HelpSidebar({ activeTopic }: HelpSidebarProps) {
  return (
    <nav className="w-52 border-r border-border-secondary p-2 space-y-px overflow-y-auto shrink-0 bg-sidebar-bg">
      {HELP_CATEGORIES.map((category) => {
        const Icon = category.icon;
        const isActive = activeTopic === category.id;
        return (
          <button
            key={category.id}
            aria-current={isActive ? "page" : undefined}
            onClick={() => navigateToHelp(category.id)}
            className={`flex items-center gap-2 w-full h-7 px-2 rounded-md text-[13px] text-left transition-colors ${
              isActive
                ? "bg-accent text-white"
                : "text-text-primary hover:bg-sidebar-hover"
            }`}
          >
            <Icon size={16} className={`shrink-0 ${isActive ? "text-white" : "text-text-secondary"}`} />
            <span>{category.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
