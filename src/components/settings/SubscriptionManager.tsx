import { memo, useState, useEffect, useCallback, useMemo } from "react";
import { useAccountStore } from "@/stores/accountStore";
import {
  getSubscriptions,
  executeUnsubscribe,
  parseUnsubscribeHeaders,
  type SubscriptionEntry,
} from "@/services/unsubscribe/unsubscribeManager";
import { MailMinus, Search, Loader2 } from "lucide-react";
import { formatRelativeDate } from "@/utils/date";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { TextField } from "@/components/ui/TextField";

export function SubscriptionManager() {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const [subscriptions, setSubscriptions] = useState<SubscriptionEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [unsubscribingIds, setUnsubscribingIds] = useState<Set<string>>(() => new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!activeAccountId) return;
    setLoading(true);
    getSubscriptions(activeAccountId)
      .then((subs) => setSubscriptions(subs))
      .catch((err) => console.error("Failed to load subscriptions:", err))
      .finally(() => setLoading(false));
  }, [activeAccountId]);

  const handleUnsubscribe = useCallback(async (sub: SubscriptionEntry) => {
    if (!activeAccountId || !sub.latest_unsubscribe_header) return;
    setUnsubscribingIds((prev) => new Set(prev).add(sub.from_address));
    try {
      const result = await executeUnsubscribe(
        activeAccountId,
        "", // threadId not critical for tracking
        sub.from_address,
        sub.from_name,
        sub.latest_unsubscribe_header,
        sub.latest_unsubscribe_post,
      );
      if (result.success) {
        setSubscriptions((prev) =>
          prev.map((s) =>
            s.from_address === sub.from_address
              ? { ...s, status: "unsubscribed" }
              : s,
          ),
        );
      }
    } catch (err) {
      console.error("Failed to unsubscribe:", err);
    } finally {
      setUnsubscribingIds((prev) => {
        const next = new Set(prev);
        next.delete(sub.from_address);
        return next;
      });
    }
  }, [activeAccountId]);

  const handleBulkUnsubscribe = useCallback(async () => {
    const toUnsubscribe = subscriptions.filter(
      (s) => selectedIds.has(s.from_address) && s.status !== "unsubscribed",
    );
    for (const sub of toUnsubscribe) {
      await handleUnsubscribe(sub);
    }
    setSelectedIds(new Set());
  }, [selectedIds, subscriptions, handleUnsubscribe]);

  const toggleSelect = useCallback((addr: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(addr)) next.delete(addr);
      else next.add(addr);
      return next;
    });
  }, []);

  const filtered = useMemo(() => {
    if (!searchQuery) return subscriptions;
    const q = searchQuery.toLowerCase();
    return subscriptions.filter((s) =>
      s.from_address.toLowerCase().includes(q) ||
      (s.from_name?.toLowerCase().includes(q) ?? false),
    );
  }, [subscriptions, searchQuery]);

  if (!activeAccountId) {
    return <p className="text-[13px] text-text-tertiary">No active account selected.</p>;
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 justify-center text-text-tertiary">
        <Loader2 size={16} className="animate-spin" />
        <span className="text-[13px]">Loading subscriptions...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-text-tertiary pointer-events-none z-10"
            aria-hidden="true"
          />
          <TextField
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search senders..."
            aria-label="Search senders"
            inputClassName="pl-8"
          />
        </div>
        {selectedIds.size > 0 && (
          <Button variant="danger" onClick={handleBulkUnsubscribe}>
            Unsubscribe ({selectedIds.size})
          </Button>
        )}
      </div>

      <p className="text-xs text-text-tertiary">
        {subscriptions.length} sender{subscriptions.length !== 1 ? "s" : ""} detected with unsubscribe headers.
      </p>

      <div className="space-y-1 max-h-[500px] overflow-y-auto">
        {filtered.map((sub) => (
          <SubscriptionRow
            key={sub.from_address}
            sub={sub}
            isLoading={unsubscribingIds.has(sub.from_address)}
            isSelected={selectedIds.has(sub.from_address)}
            onToggleSelect={toggleSelect}
            onUnsubscribe={handleUnsubscribe}
          />
        ))}
        {filtered.length === 0 && (
          <p className="text-[13px] text-text-tertiary py-4 text-center">
            {searchQuery ? "No matching senders found." : "No subscriptions detected yet. Subscriptions appear as emails are synced."}
          </p>
        )}
      </div>
    </div>
  );
}

interface SubscriptionRowProps {
  sub: SubscriptionEntry;
  isLoading: boolean;
  isSelected: boolean;
  onToggleSelect: (addr: string) => void;
  onUnsubscribe: (sub: SubscriptionEntry) => Promise<void>;
}

const SubscriptionRow = memo(function SubscriptionRow({
  sub,
  isLoading,
  isSelected,
  onToggleSelect,
  onUnsubscribe,
}: SubscriptionRowProps) {
  const parsed = useMemo(
    () => parseUnsubscribeHeaders(sub.latest_unsubscribe_header, sub.latest_unsubscribe_post),
    [sub.latest_unsubscribe_header, sub.latest_unsubscribe_post],
  );
  const isUnsubscribed = sub.status === "unsubscribed";
  const handleToggle = useCallback(() => onToggleSelect(sub.from_address), [onToggleSelect, sub.from_address]);
  const handleUnsubscribe = useCallback(() => onUnsubscribe(sub), [onUnsubscribe, sub]);

  return (
    <div
      className={`flex items-center gap-3 py-2.5 px-3 rounded-lg transition-colors ${
        isSelected ? "bg-accent/10" : "bg-bg-secondary hover:bg-bg-hover"
      }`}
    >
      <Checkbox
        checked={isSelected}
        onCheckedChange={handleToggle}
        disabled={isUnsubscribed}
        aria-label={`Select ${sub.from_name ?? sub.from_address}`}
        className="shrink-0"
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-text-primary truncate font-medium">
            {sub.from_name ?? sub.from_address}
          </span>
          {isUnsubscribed && (
            <span className="text-[0.625rem] px-1.5 rounded-full bg-success/15 text-success">
              Unsubscribed
            </span>
          )}
          {parsed.hasOneClick && !isUnsubscribed && (
            <span className="text-[0.625rem] px-1.5 rounded-full bg-accent/15 text-accent">
              One-click
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs text-text-tertiary mt-0.5">
          <span className="truncate">{sub.from_address}</span>
          <span className="shrink-0">{sub.message_count} emails</span>
          <span className="shrink-0">{formatRelativeDate(sub.latest_date)}</span>
        </div>
      </div>
      {!isUnsubscribed && (
        <Button
          variant="secondary"
          size="xs"
          onClick={handleUnsubscribe}
          disabled={isLoading}
          icon={isLoading ? <Loader2 className="size-3 animate-spin" /> : <MailMinus className="size-3" />}
        >
          {isLoading ? "..." : "Unsubscribe"}
        </Button>
      )}
    </div>
  );
});
