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
    const frame = requestAnimationFrame(() => {
      const el = scrollElement.querySelector(`[data-thread-id="${CSS.escape(selectedThreadId)}"]`);
      if (el) el.scrollIntoView({ block: "nearest" });
      else if (selectedIndex >= 0) virtualizer.scrollToIndex(selectedIndex, { align: "auto" });
    });
    return () => cancelAnimationFrame(frame);
    // Only a new selection scrolls; rows changing under it must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedThreadId]);

  return virtualizer;
}
