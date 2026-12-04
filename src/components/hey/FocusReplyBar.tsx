import { useEffect, useMemo } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { Button } from "../ui/Button";
import { useThreadStore } from "@/stores/threadStore";
import { useUIStore } from "@/stores/uiStore";
import { useSelectedThreadId } from "@/hooks/useRouteNavigation";
import { navigateToLabel } from "@/router/navigate";
import { useShortcutLabel } from "@/hooks/useShortcutLabel";

/**
 * Focus & Reply: step through the Reply Later pile with nothing else on
 * screen. A thread leaves the pile when its reply is sent, and the next one opens.
 */
export function FocusReplyBar() {
  const threads = useThreadStore((s) => s.threads);
  const selectedId = useSelectedThreadId();
  const setFocusReply = useUIStore((s) => s.setFocusReply);
  const replyKey = useShortcutLabel()("action.reply");

  const queue = useMemo(() => threads.filter((t) => t.pile === "reply_later"), [threads]);
  const index = queue.findIndex((t) => t.id === selectedId);

  const exit = () => {
    setFocusReply(false);
    navigateToLabel("reply-later");
  };

  // The open thread was answered (or removed): move on, or finish when the pile is empty.
  useEffect(() => {
    if (index !== -1) return;
    const next = queue[0];
    if (next) navigateToLabel("reply-later", { threadId: next.id });
    else if (threads.length > 0 || selectedId) {
      setFocusReply(false);
      navigateToLabel("reply-later");
    }
  }, [index, queue, threads.length, selectedId, setFocusReply]);

  const go = (delta: number) => {
    const next = queue[(index + delta + queue.length) % queue.length];
    if (next) navigateToLabel("reply-later", { threadId: next.id });
  };

  return (
    <div className="flex items-center gap-2 px-4 h-10 shrink-0 border-b border-border-primary bg-bg-tertiary">
      <span className="text-xs font-semibold text-text-primary">Focus & Reply</span>
      <span className="text-xs text-text-tertiary tabular-nums" role="status">
        {index === -1 ? "" : `${index + 1} of ${queue.length}`}
      </span>
      <span className="text-xs text-text-tertiary hidden @2xl:inline">
        {replyKey ? `Press ${replyKey} to reply. ` : ""}Sending takes it off the pile.
      </span>
      <div className="ml-auto flex items-center gap-0.5">
        <IconButton label="Previous" icon={<ChevronLeft className="size-4" />} disabled={queue.length < 2} onClick={() => go(-1)} />
        <IconButton label="Skip to next" icon={<ChevronRight className="size-4" />} disabled={queue.length < 2} onClick={() => go(1)} />
        <Button variant="secondary" size="sm" icon={<X className="size-3.5" />} onClick={exit}>
          Done
        </Button>
      </div>
    </div>
  );
}
