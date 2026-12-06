import { memo, useEffect, useCallback, useRef, useState, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Inbox, Bell, Tag, Users, Newspaper, type LucideIcon } from "lucide-react";
import { ALL_CATEGORIES, getCategoryUnreadCounts } from "@/services/db/threadCategories";
import { queryKeys } from "@/services/query/keys";
import { Tabs, TabsList, TabsTab } from "@/components/ui/Tabs";

export interface CategoryTabsProps {
  activeCategory: string;
  onCategoryChange: (category: string) => void;
  unreadCounts?: Record<string, number>;
}

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Primary: Inbox,
  Updates: Bell,
  Promotions: Tag,
  Social: Users,
  Newsletters: Newspaper,
};

/** One segment. Overrides the underline tab's look; the count badge becomes quiet tertiary text. */
const SEGMENT =
  "h-6! flex-1 justify-center rounded-[5px] px-2.5! text-[12px]! font-medium! text-text-secondary! transition-[background-color,color,box-shadow] duration-150 ease-out hover:text-text-primary! data-selected:bg-bg-primary data-selected:text-text-primary! data-selected:shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.12)] dark:data-selected:bg-white/15! [&>span:last-child:not(:first-child)]:bg-transparent! [&>span:last-child:not(:first-child)]:px-0! [&>span:last-child:not(:first-child)]:text-[11px]! [&>span:last-child:not(:first-child)]:tabular-nums [&>span:last-child:not(:first-child)]:text-text-tertiary!";

function scrollTabIntoView(e: MouseEvent<HTMLElement>) {
  e.currentTarget.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
}

/**
 * The inbox's category tabs with their unread badges. The counts are a query
 * of their own, so a count change re-renders the tabs and not the list.
 */
export const InboxCategoryTabs = memo(function InboxCategoryTabs({
  accountId,
  ...props
}: Omit<CategoryTabsProps, "unreadCounts"> & { accountId: string | null }) {
  const { data } = useQuery({
    queryKey: queryKeys.counts.categoryUnread(accountId),
    queryFn: async () => Object.fromEntries(await getCategoryUnreadCounts(accountId)),
  });
  return <CategoryTabs {...props} unreadCounts={data} />;
});

export function CategoryTabs({ activeCategory, onCategoryChange, unreadCounts }: CategoryTabsProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkOverflow = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 1);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    checkOverflow();
    const ro = new ResizeObserver(checkOverflow);
    ro.observe(el);
    el.addEventListener("scroll", checkOverflow, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", checkOverflow);
    };
  }, [checkOverflow]);

  const handleValueChange = useCallback(
    (value: unknown) => {
      if (typeof value === "string") onCategoryChange(value);
    },
    [onCategoryChange],
  );

  return (
    <Tabs value={activeCategory} onValueChange={handleValueChange} className="relative shrink-0 px-3 py-2 border-b border-border-secondary">
      {canScrollLeft && (
        <div className="absolute left-3 top-2 bottom-2 w-6 rounded-l-md bg-gradient-to-r from-bg-tertiary to-transparent z-10 pointer-events-none" />
      )}
      {canScrollRight && (
        <div className="absolute right-3 top-2 bottom-2 w-6 rounded-r-md bg-gradient-to-l from-bg-tertiary to-transparent z-10 pointer-events-none" />
      )}
      {/* A macOS segmented control: a filled track, the chosen segment raised in white.
          The shared underline indicator (the list's trailing span) is hidden. */}
      <TabsList
        ref={scrollRef}
        aria-label="Categories"
        className="flex w-full gap-px overflow-x-auto hide-scrollbar rounded-md bg-bg-tertiary p-0.5 data-[orientation=horizontal]:px-0.5 [&>span:last-child]:hidden"
      >
        {ALL_CATEGORIES.map((cat) => {
          const Icon = CATEGORY_ICONS[cat];
          return (
            <TabsTab
              key={cat}
              value={cat}
              icon={Icon ? <Icon /> : undefined}
              count={unreadCounts?.[cat]}
              onClick={scrollTabIntoView}
              className={SEGMENT}
            >
              {cat}
            </TabsTab>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
