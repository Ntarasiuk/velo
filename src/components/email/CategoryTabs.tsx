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
    <Tabs value={activeCategory} onValueChange={handleValueChange} className="relative shrink-0">
      {canScrollLeft && (
        <div className="absolute left-0 top-0 bottom-0 w-6 bg-gradient-to-r from-bg-secondary to-transparent z-10 pointer-events-none" />
      )}
      {canScrollRight && (
        <div className="absolute right-0 top-0 bottom-0 w-6 bg-gradient-to-l from-bg-secondary to-transparent z-10 pointer-events-none" />
      )}
      <TabsList ref={scrollRef} aria-label="Categories" className="overflow-x-auto hide-scrollbar">
        {ALL_CATEGORIES.map((cat) => {
          const Icon = CATEGORY_ICONS[cat];
          return (
            <TabsTab
              key={cat}
              value={cat}
              icon={Icon ? <Icon /> : undefined}
              count={unreadCounts?.[cat]}
              onClick={scrollTabIntoView}
            >
              {cat}
            </TabsTab>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
