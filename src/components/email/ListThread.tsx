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

/**
 * Clicks that should leave the open thread alone: controls (they act on it or
 * open another), and menus, popovers and dialogs, which render outside it.
 */
const KEEP_OPEN = 'button, a, input, textarea, select, label, [role="button"], [role="menu"], [role="menuitem"], [role="listbox"], [role="option"], [role="dialog"], [role="alertdialog"], [contenteditable="true"], [data-radix-popper-content-wrapper]';

/** Collapse the open thread on a click outside it that lands on nothing else. */
function useCollapseOnOutsideClick(ref: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let downOutside = false;
    const onDown = (e: PointerEvent) => {
      const el = ref.current;
      downOutside = !!el && e.button === 0 && !el.contains(e.target as Node);
    };
    const onClick = (e: MouseEvent) => {
      // A drag that started inside (selecting text) ends with a click outside: not a collapse.
      if (!downOutside) return;
      downOutside = false;
      const target = e.target as Element | null;
      if (!target?.isConnected || target.closest(KEEP_OPEN)) return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      navigateBack();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("click", onClick);
    };
  }, [ref]);
}

function ExpandedThread({ thread, wide }: { thread: ComponentProps<typeof ThreadCard>["thread"]; wide: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useCollapseOnOutsideClick(ref);
  // The list keeps it in view as it opens (useVirtualRows).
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
