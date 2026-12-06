import { useState, useCallback, useRef, useEffect } from "react";
import { Sparkles, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { isAiAvailable } from "@/services/ai/providerManager";
import { summarizeThread } from "@/services/ai/aiService";
import { deleteAiCache } from "@/services/db/aiCache";
import type { DbMessage } from "@/services/db/messages";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { IconButton } from "@/components/ui/IconButton";

interface ThreadSummaryProps {
  threadId: string;
  accountId: string;
  messages: DbMessage[];
}

export function ThreadSummary({ threadId, accountId, messages }: ThreadSummaryProps) {
  const [summary, setSummary] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [available, setAvailable] = useState(false);
  const checkedRef = useRef(false);

  useEffect(() => {
    if (checkedRef.current) return;
    checkedRef.current = true;
    if (messages.length < 2) return;
    isAiAvailable().then(setAvailable);
  }, [messages.length]);

  const loadingRef = useRef(false);
  const loadSummary = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      const result = await summarizeThread(threadId, accountId, messages);
      setSummary(result);
    } catch (err) {
      console.error("Failed to summarize thread:", err);
      setSummary(null);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [threadId, accountId, messages]);

  // Auto-load summary when available
  useEffect(() => {
    if (!available || messages.length < 2 || summary !== null || loadingRef.current) return;
    loadSummary();
  }, [available, messages.length, summary, loadSummary]);

  const handleRefresh = useCallback(async () => {
    await deleteAiCache(accountId, threadId, "summary");
    setSummary(null);
    setLoading(true);
    try {
      const result = await summarizeThread(threadId, accountId, messages);
      setSummary(result);
    } catch (err) {
      console.error("Failed to refresh summary:", err);
    } finally {
      setLoading(false);
    }
  }, [threadId, accountId, messages]);

  if (!available || messages.length < 2) return null;

  return (
    <Collapsible
      open={!collapsed}
      onOpenChange={(open) => setCollapsed(!open)}
      className="mx-8 mt-3 mb-1 px-3 py-2.5 rounded-lg bg-bg-tertiary/70"
    >
      <div className="flex items-center gap-2">
        <CollapsibleTrigger className="flex flex-1 min-h-0 items-center gap-2 text-left">
          <Sparkles size={14} className="text-accent shrink-0" />
          <span className="text-[12px] font-medium text-text-secondary flex-1">AI Summary</span>
          {collapsed ? <ChevronDown size={14} className="text-text-tertiary" /> : <ChevronUp size={14} className="text-text-tertiary" />}
        </CollapsibleTrigger>
        {summary && (
          <IconButton
            label="Refresh summary"
            size="xs"
            icon={<RefreshCw className={`size-3 ${loading ? "animate-spin" : ""}`} />}
            onClick={handleRefresh}
            className="-my-1"
          />
        )}
      </div>
      <CollapsiblePanel className="mt-1.5 pl-[22px] text-text-primary">
        {loading && !summary && (
          <div className="flex items-center gap-2 text-text-tertiary">
            <div className="w-3 h-3 border-2 border-text-tertiary/30 border-t-text-tertiary rounded-full animate-spin" />
            <span className="text-[12px]">Generating summary...</span>
          </div>
        )}
        {summary && <p className="text-[12px] leading-[1.5]">{summary}</p>}
      </CollapsiblePanel>
    </Collapsible>
  );
}
