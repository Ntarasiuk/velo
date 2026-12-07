import { memo } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Menu, MenuContent, MenuGroup, MenuGroupLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/Menu";
import { useUIStore } from "@/stores/uiStore";

type GroupChoice = "none" | "seen" | "sender" | "domain" | "subject" | "time";

const SHOW = [
  ["all", "All Mail"],
  ["unread", "Unread"],
  ["read", "Read"],
] as const;
const GROUP = [
  ["none", "None"],
  ["seen", "New for You"],
  ["sender", "Sender"],
  ["domain", "Domain"],
  ["subject", "Subject"],
  ["time", "Date"],
] as const;
const PANE = [
  ["right", "Right"],
  ["bottom", "Below"],
  ["hidden", "Off (open in list)"],
] as const;
const DENSITY = [
  ["compact", "Compact"],
  ["default", "Standard"],
  ["spacious", "Roomy"],
] as const;

const SHORT: Record<string, string> = { unread: "Unread", read: "Read", seen: "New for You", sender: "Sender", domain: "Domain", subject: "Subject", time: "Date" };

const LABEL = "px-2 pt-1.5 pb-0.5 text-[11px] font-semibold text-text-tertiary";

/**
 * Every way of looking at the list in one place, like the View menu of a Mac
 * app: what to show, how to group it, where to read and how dense the rows
 * are. The button names only what differs from the default.
 */
export const ViewMenu = memo(function ViewMenu() {
  const readFilter = useUIStore((s) => s.readFilter);
  const groupBy = useUIStore((s) => s.groupBy);
  const newForYou = useUIStore((s) => s.newForYou);
  const pane = useUIStore((s) => s.readingPanePosition);
  const density = useUIStore((s) => s.emailDensity);
  const split = useUIStore((s) => s.inboxViewMode === "split");

  const group: GroupChoice = newForYou && groupBy === "none" ? "seen" : groupBy;
  const summary = [readFilter !== "all" && SHORT[readFilter], group !== "none" && SHORT[group]].filter(Boolean).join(" · ");

  const ui = useUIStore.getState;
  return (
    <Menu>
      <MenuTrigger
        aria-label="View options"
        className="h-7! gap-1.5! border-0! bg-transparent! px-2! text-[12px]! font-normal! text-text-secondary! hover:bg-bg-hover! hover:text-text-primary! data-open:bg-bg-hover! data-open:text-text-primary!"
      >
        <SlidersHorizontal className="size-3.5" aria-hidden="true" />
        {summary && <span className="max-w-40 truncate">{summary}</span>}
      </MenuTrigger>
      <MenuContent align="end" className="w-52">
        <MenuGroup>
          <MenuGroupLabel className={LABEL}>Show</MenuGroupLabel>
          <MenuRadioGroup value={readFilter} onValueChange={(v) => ui().setReadFilter(v as typeof readFilter)}>
            {SHOW.map(([v, l]) => <MenuRadioItem key={v} value={v}>{l}</MenuRadioItem>)}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel className={LABEL}>Group By</MenuGroupLabel>
          <MenuRadioGroup
            value={group}
            onValueChange={(v) => {
              const choice = v as GroupChoice;
              ui().setNewForYou(choice === "seen");
              ui().setGroupBy(choice === "seen" ? "none" : choice);
            }}
          >
            {GROUP.map(([v, l]) => <MenuRadioItem key={v} value={v}>{l}</MenuRadioItem>)}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel className={LABEL}>Reading Pane</MenuGroupLabel>
          <MenuRadioGroup value={pane} onValueChange={(v) => ui().setReadingPanePosition(v as typeof pane)}>
            {PANE.map(([v, l]) => <MenuRadioItem key={v} value={v}>{l}</MenuRadioItem>)}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel className={LABEL}>Rows</MenuGroupLabel>
          <MenuRadioGroup value={density} onValueChange={(v) => ui().setEmailDensity(v as typeof density)}>
            {DENSITY.map(([v, l]) => <MenuRadioItem key={v} value={v}>{l}</MenuRadioItem>)}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuRadioGroup value={split ? "split" : "unified"} onValueChange={(v) => ui().setInboxViewMode(v as "split" | "unified")}>
          <MenuRadioItem value="split">Inbox Categories</MenuRadioItem>
          <MenuRadioItem value="unified">One Inbox</MenuRadioItem>
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
});
