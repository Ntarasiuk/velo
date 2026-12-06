import { useState, useRef, useCallback } from "react";
import { Sparkles, X, Send, ExternalLink } from "lucide-react";
import { Input } from "@ui-sdk/react/input";
import { askMyInbox, type AskInboxResult } from "@/services/ai/askInbox";
import { useAccountStore } from "@/stores/accountStore";
import { navigateToLabel } from "@/router/navigate";
import { Modal } from "@/components/ui/Modal";
import { IconButton } from "@/components/ui/IconButton";
import { Button } from "@/components/ui/Button";

interface AskInboxProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AskInbox({ isOpen, onClose }: AskInboxProps) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AskInboxResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);

  const handleAsk = useCallback(async () => {
    if (!question.trim() || !activeAccountId || loading) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await askMyInbox(question.trim(), activeAccountId);
      setResult(res);
    } catch (err) {
      console.error("Ask inbox failed:", err);
      setResult({
        answer: "Sorry, something went wrong. Please check your AI configuration and try again.",
        sourceMessages: [],
      });
    } finally {
      setLoading(false);
    }
  }, [question, activeAccountId, loading]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleAsk();
      }
    },
    [handleAsk],
  );

  const handleNavigateToThread = useCallback((threadId: string) => {
    navigateToLabel("all", { threadId });
    onClose();
  }, [onClose]);

  const handleClear = useCallback(() => {
    setQuestion("");
    setResult(null);
    inputRef.current?.focus();
  }, []);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Ask My Inbox"
      width="w-full max-w-lg"
      panelClassName="mt-[10vh] max-h-[70vh] overflow-hidden"
      renderHeader={
        <div className="flex items-center gap-2 pl-5 pr-3 h-11 border-b border-border-secondary shrink-0">
          <Sparkles size={16} className="text-accent" />
          <span className="text-[15px] font-semibold tracking-[-0.01em] text-text-primary flex-1">Ask My Inbox</span>
          <IconButton label="Close" icon={<X />} size="xs" onClick={onClose} tooltip={false} />
        </div>
      }
    >
        {/* Input */}
        <div className="px-5 py-2 border-b border-border-secondary flex items-center gap-2 shrink-0">
          <Input
            ref={inputRef}
            type="text"
            aria-label="Question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question about your emails..."
            className="flex-1 h-8 p-0 border-0 bg-transparent text-[15px] text-text-primary outline-none placeholder:text-text-tertiary"
          />
          <IconButton
            label="Ask"
            icon={<Send className="text-accent" />}
            onClick={handleAsk}
            disabled={!question.trim() || loading}
          />
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto">
          {loading && (
            <div className="flex items-center gap-2 px-4 py-6 text-text-tertiary justify-center">
              <div className="w-4 h-4 border-2 border-accent/30 border-t-accent rounded-full animate-spin" />
              <span className="text-[13px]">Searching your inbox...</span>
            </div>
          )}

          {result && (
            <div className="px-5 py-4 space-y-5">
              {/* Answer */}
              <div className="text-[13px] text-text-primary leading-[1.55] whitespace-pre-wrap select-text">
                {result.answer}
              </div>

              {/* Source messages */}
              {result.sourceMessages.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold text-text-tertiary mb-1.5">
                    Sources ({result.sourceMessages.length})
                  </div>
                  <div className="-mx-2">
                    {result.sourceMessages.slice(0, 5).map((msg) => (
                      <button
                        key={msg.message_id}
                        onClick={() => handleNavigateToThread(msg.thread_id)}
                        className="w-full text-left px-2 py-1.5 rounded-md hover:bg-bg-hover transition-colors group"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-medium text-text-primary truncate">
                            {msg.from_name ?? msg.from_address ?? "Unknown"}
                          </span>
                          <span className="text-[11px] tabular-nums text-text-tertiary shrink-0 ml-2">
                            {new Date(msg.date).toLocaleDateString()}
                          </span>
                        </div>
                        <div className="text-xs text-text-secondary truncate mt-0.5 flex items-center gap-1">
                          {msg.subject ?? "(no subject)"}
                          <ExternalLink size={10} className="opacity-0 group-hover:opacity-100 shrink-0" />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Ask again */}
              <Button variant="ghost" size="xs" onClick={handleClear}>
                Ask another question
              </Button>
            </div>
          )}

          {!loading && !result && (
            <div className="px-5 py-8 text-center text-[13px] text-text-tertiary">
              Ask anything about your emails — meetings, conversations, attachments, and more.
            </div>
          )}
        </div>
    </Modal>
  );
}
