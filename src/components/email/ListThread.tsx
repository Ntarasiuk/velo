import { memo, useEffect, useRef, type ComponentProps } from "react";
import { ChevronUp } from "lucide-react";
import { ThreadCard } from "./ThreadCard";
import { ThreadView } from "./ThreadView";
import { useUIStore } from "@/stores/uiStore";
import { navigateBack } from "@/router/navigate";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";

/**
 * A row in a thread list. With the reading pane off, the selected thread opens
 * in place, Google Inbox style, instead of in a separate pane.
 */
export const ListThread = memo(function ListThread(props: ComponentProps<typeof ThreadCard>) {
  const expandInline = useUIStore((s) => s.readingPanePosition === "hidden");
  if (expandInline && props.isSelected) return <ExpandedThread thread={props.thread} />;
  return <ThreadCard {...props} />;
});

function ExpandedThread({ thread }: { thread: ComponentProps<typeof ThreadCard>["thread"] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [thread.id]);

  return (
    <div
      ref={ref}
      className="my-2 overflow-hidden rounded-lg border border-border-primary bg-bg-primary shadow-lg ring-1 ring-accent/20"
    >
      <button
        type="button"
        onClick={navigateBack}
        aria-label="Collapse conversation"
        className="flex w-full items-center justify-end gap-1 px-3 h-6 text-xs text-text-tertiary hover:text-text-primary hover:bg-bg-hover"
      >
        <ChevronUp className="size-3.5" aria-hidden="true" />
        Collapse
      </button>
      <ErrorBoundary name="InlineThread">
        <ThreadView thread={thread} />
      </ErrorBoundary>
    </div>
  );
}
