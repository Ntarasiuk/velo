import { useState, useEffect } from "react";
import type { Editor } from "@tiptap/react";
import { Wand2, Sparkles, ArrowDown, Briefcase } from "lucide-react";
import { isAiAvailable } from "@/services/ai/providerManager";
import {
  composeFromPrompt,
  generateReply,
  transformText,
  type TransformType,
} from "@/services/ai/aiService";
import { useComposerStore } from "@/stores/composerStore";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";

interface AiAssistPanelProps {
  editor: Editor | null;
  isReplyMode: boolean;
  threadMessages?: string[];
}

export function AiAssistPanel({ editor, isReplyMode, threadMessages }: AiAssistPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const setBodyHtml = useComposerStore((s) => s.setBodyHtml);

  // Check availability on mount
  useEffect(() => {
    isAiAvailable().then(setAvailable);
  }, []);

  if (available === null) return null;
  if (!available) return null;

  const applyToEditor = (html: string) => {
    if (!editor) return;
    editor.chain().focus().setContent(html).run();
    setBodyHtml(editor.getHTML());
  };

  const handleCompose = async () => {
    if (!prompt.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const result = await composeFromPrompt(prompt.trim());
      applyToEditor(result);
      setPrompt("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI generation failed");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateReply = async () => {
    if (loading || !threadMessages?.length) return;
    setLoading(true);
    setError(null);
    try {
      const result = await generateReply(threadMessages, prompt.trim() || undefined);
      applyToEditor(result);
      setPrompt("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI generation failed");
    } finally {
      setLoading(false);
    }
  };

  const handleTransform = async (type: TransformType) => {
    if (!editor || loading) return;
    const html = editor.getHTML();
    if (!html || html === "<p></p>") return;
    setLoading(true);
    setError(null);
    try {
      const result = await transformText(html, type);
      applyToEditor(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI transform failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-3 my-2 px-3 py-2.5 rounded-xl bg-bg-tertiary">
      <div className="flex items-center gap-2 mb-2">
        <Sparkles size={12} className="text-accent" aria-hidden="true" />
        <span className="text-[12px] font-semibold text-text-primary">AI Assist</span>
      </div>

      {/* Prompt input */}
      <div className="flex items-center gap-2 mb-2">
        <TextField
          aria-label={isReplyMode ? "Reply instructions" : "What to write"}
          className="flex-1"
          inputClassName="h-7 px-2 py-1 text-xs"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (isReplyMode) handleGenerateReply();
              else handleCompose();
            }
          }}
          placeholder={isReplyMode ? "Instructions for reply (optional)..." : "Describe what to write..."}
          disabled={loading}
        />
        {isReplyMode ? (
          <Button
            variant="primary"
            size="xs"
            onClick={handleGenerateReply}
            disabled={loading || !threadMessages?.length}
          >
            {loading ? "..." : "Generate Reply"}
          </Button>
        ) : (
          <Button
            variant="primary"
            size="xs"
            onClick={handleCompose}
            disabled={loading || !prompt.trim()}
          >
            {loading ? "..." : "Generate"}
          </Button>
        )}
      </div>

      {/* Quick actions */}
      <div className="flex items-center gap-1.5">
        <span className="text-xs text-text-tertiary mr-1">Transform:</span>
        <QuickAction
          icon={<Wand2 className="size-3" />}
          label="Improve"
          onClick={() => handleTransform("improve")}
          disabled={loading}
        />
        <QuickAction
          icon={<ArrowDown className="size-3" />}
          label="Shorter"
          onClick={() => handleTransform("shorten")}
          disabled={loading}
        />
        <QuickAction
          icon={<Briefcase className="size-3" />}
          label="Formal"
          onClick={() => handleTransform("formalize")}
          disabled={loading}
        />
      </div>

      {error && (
        <p className="text-xs text-danger mt-1">{error}</p>
      )}
    </div>
  );
}

function QuickAction({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <Button variant="secondary" size="xs" icon={icon} onClick={onClick} disabled={disabled}>
      {label}
    </Button>
  );
}
