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
export const ListThread = memo(function ListThread({
  wide = false,
  ...props
}: ComponentProps<typeof ThreadCard> & {
  /** Let the open thread spill past the list's edges, like Google Inbox. */
  wide?: boolean;
}) {
  const expandInline = useUIStore((s) => s.readingPanePosition === "hidden");
  if (expandInline && props.isSelected) return <ExpandedThread thread={props.thread} wide={wide} />;
  return <ThreadCard {...props} />;
});

function ExpandedThread({ thread, wide }: { thread: ComponentProps<typeof ThreadCard>["thread"]; wide: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [thread.id]);

  return (
    <div
      ref={ref}
      className={`overflow-hidden rounded-lg border border-border-primary bg-bg-primary shadow-xl ring-1 ring-accent/20 transition-[margin] duration-200 ${
        wide ? "relative z-10 my-4 -mx-2 @2xl:-mx-5 @6xl:-mx-14" : "my-2"
      }`}
    >
      <button
        type="button"
        onClick={navigateBack}
        aria-label="Collapse conversation"
        className="flex w-full items-center justify-end gap-1 px-3 h-7 text-[11px] text-text-tertiary transition-colors hover:text-text-primary"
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
