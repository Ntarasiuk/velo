import { useCallback, useEffect, useMemo } from "react";
import { defaultRangeExtractor, useVirtualizer, type Range, type Virtualizer } from "@tanstack/react-virtual";

/**
 * Row heights come from the virtualizer's ResizeObserver, which reports them
 * after layout. A row that has just mounted keeps its cached or estimated
 * height, so mounting rows never forces a synchronous layout.
 */
function measureFromObserver(
  el: HTMLDivElement,
  entry: ResizeObserverEntry | undefined,
  instance: Virtualizer<HTMLElement, HTMLDivElement>,
): number {
  if (entry) {
    const box = entry.borderBoxSize?.[0];
    return Math.round(box ? box.blockSize : el.offsetHeight);
  }
  const index = instance.indexFromElement(el);
  return instance.itemSizeCache.get(instance.options.getItemKey(index)) ?? instance.options.estimateSize(index);
}

interface VirtualRowsOptions<R> {
  rows: R[];
  /** The element that scrolls the list; rows render once it is set. */
  scrollElement: HTMLElement | null;
  rowKey: (row: R) => string;
  estimateSize: (row: R) => number;
  /** The thread a row shows, if any. */
  threadIdOf: (row: R) => string | null;
  selectedThreadId: string | null;
  /** The thread open inline in the list (reading pane off), if any. Opening one brings it to the middle of the view. */
  openThreadId?: string | null;
  /** Space after the last row, inside the scrolled content. */
  paddingEnd?: number;
}

/**
 * Virtualize a flat list of rows inside an outer scroll element. Rows are
 * measured as they render. The selected thread's row always stays mounted
 * (an open inline thread keeps its state), and selecting a thread scrolls
 * its row into view.
 */
export function useVirtualRows<R>({
  rows,
  scrollElement,
  rowKey,
  estimateSize,
  threadIdOf,
  selectedThreadId,
  openThreadId = null,
  paddingEnd = 0,
}: VirtualRowsOptions<R>) {
  const getItemKey = useCallback((i: number) => rowKey(rows[i]!), [rows, rowKey]);
  const estimate = useCallback((i: number) => estimateSize(rows[i]!), [rows, estimateSize]);

  const selectedIndex = useMemo(
    () => (selectedThreadId ? rows.findIndex((r) => threadIdOf(r) === selectedThreadId) : -1),
    [rows, threadIdOf, selectedThreadId],
  );
  const rangeExtractor = useCallback(
    (range: Range) => {
      const indexes = defaultRangeExtractor(range);
      if (selectedIndex < 0 || selectedIndex >= range.count || indexes.includes(selectedIndex)) return indexes;
      return [...indexes, selectedIndex].sort((a, b) => a - b);
    },
    [selectedIndex],
  );

  const virtualizer = useVirtualizer<HTMLElement, HTMLDivElement>({
    count: rows.length,
    enabled: scrollElement !== null,
    getScrollElement: () => scrollElement,
    // A list mounting into an already scrolled element starts where it is, not at the top.
    initialOffset: () => scrollElement?.scrollTop ?? 0,
    estimateSize: estimate,
    getItemKey,
    rangeExtractor,
    measureElement: measureFromObserver,
    overscan: 8,
    paddingEnd,
    // Scrolling only re-renders when the visible range changes; the virtualizer
    // writes each row's `top` itself.
    directDomUpdates: true,
    directDomUpdatesMode: "position",
  });

  // Keyboard navigation moves the selection; bring its row into view. The
  // selected row is always mounted; the index is the fallback. Waits a frame:
  // a thread opening inline resizes rows, and the virtualizer re-places them
  // once the ResizeObserver reports, so scrolling sooner would aim at stale spots.
  useEffect(() => {
    if (!selectedThreadId || !scrollElement) return;
    const find = () => scrollElement.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(selectedThreadId)}"]`);
    if (selectedThreadId === openThreadId) return followOpenThread(scrollElement, find, () => {
      if (selectedIndex >= 0) virtualizer.scrollToIndex(selectedIndex, { align: "center" });
    });
    const frame = requestAnimationFrame(() => {
      const el = find();
      if (el) el.scrollIntoView({ block: "nearest" });
      else if (selectedIndex >= 0) virtualizer.scrollToIndex(selectedIndex, { align: "auto" });
    });
    return () => cancelAnimationFrame(frame);
    // Only a new selection scrolls; rows changing under it must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedThreadId]);

  return virtualizer;
}

/** How long an opened thread is kept in place while rows above it collapse and its messages load. */
const FOLLOW_MS = 1200;
const TOP_GAP = 12;

/**
 * Keep a thread that just opened inline in the middle of the view (its top
 * near the top when it is taller than the view) while the layout settles: the
 * previously open thread collapses above it and its own messages load. Each
 * frame reads layout once, then writes scrollTop only if it moved. Stops at
 * once when the user scrolls.
 */
function followOpenThread(scroller: HTMLElement, find: () => HTMLElement | null, mountIt: () => void): () => void {
  let frame = 0;
  let mounted = false;
  const until = performance.now() + FOLLOW_MS;
  const stop = () => {
    cancelAnimationFrame(frame);
    scroller.removeEventListener("wheel", stop);
    scroller.removeEventListener("touchmove", stop);
    scroller.removeEventListener("keydown", stop);
    scroller.removeEventListener("pointerdown", stop);
  };
  const tick = () => {
    const el = find();
    if (!el) {
      if (!mounted) {
        mounted = true;
        mountIt();
      }
    } else {
      const box = el.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      const free = view.height - box.height;
      const offset = free > 2 * TOP_GAP ? free / 2 : TOP_GAP;
      const delta = box.top - view.top - offset;
      if (Math.abs(delta) > 1) scroller.scrollTop += delta;
    }
    if (performance.now() < until) frame = requestAnimationFrame(tick);
    else stop();
  };
  scroller.addEventListener("wheel", stop, { passive: true });
  scroller.addEventListener("touchmove", stop, { passive: true });
  scroller.addEventListener("keydown", stop);
  scroller.addEventListener("pointerdown", stop);
  frame = requestAnimationFrame(tick);
  return stop;
}
