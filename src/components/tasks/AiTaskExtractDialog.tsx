import { useState, useEffect, useCallback } from "react";
import { X, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Modal } from "@/components/ui/Modal";
import { Select, type SelectOption } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { Textarea } from "@/components/ui/Textarea";
import { extractTask } from "@/services/ai/taskExtraction";
import { insertTask, getIncompleteTaskCount } from "@/services/db/tasks";
import type { TaskPriority } from "@/services/db/tasks";
import type { DbMessage } from "@/services/db/messages";
import { useTaskStore } from "@/stores/taskStore";

const PRIORITY_OPTIONS: readonly SelectOption<TaskPriority>[] = [
  { value: "none", label: "None" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

interface AiTaskExtractDialogProps {
  threadId: string;
  accountId: string;
  messages: DbMessage[];
  onClose: () => void;
  onCreated?: (taskId: string) => void;
}

export function AiTaskExtractDialog({
  threadId,
  accountId,
  messages,
  onClose,
  onCreated,
}: AiTaskExtractDialogProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function extract() {
      try {
        const result = await extractTask(threadId, accountId, messages);
        if (cancelled) return;
        setTitle(result.title);
        setDescription(result.description ?? "");
        setPriority(result.priority);
        if (result.dueDate) {
          const d = new Date(result.dueDate * 1000);
          setDueDate(d.toISOString().split("T")[0] ?? "");
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to extract task");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    extract();
    return () => { cancelled = true; };
  }, [threadId, accountId, messages]);

  const handleCreate = useCallback(async () => {
    if (!title.trim()) return;
    setCreating(true);
    try {
      const dueDateTs = dueDate ? Math.floor(new Date(dueDate).getTime() / 1000) : null;
      const taskId = await insertTask({
        accountId,
        title: title.trim(),
        description: description.trim() || null,
        priority,
        dueDate: dueDateTs,
        threadId,
        threadAccountId: accountId,
      });

      // Update store count
      const count = await getIncompleteTaskCount(accountId);
      useTaskStore.getState().setIncompleteCount(count);

      onCreated?.(taskId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create task");
      setCreating(false);
    }
  }, [title, description, priority, dueDate, accountId, threadId, onCreated, onClose]);

  const header = (
    <div className="flex items-center justify-between px-5 py-4 border-b border-border-secondary">
      <div className="flex items-center gap-2">
        <Sparkles size={16} className="text-accent" />
        <h3 className="text-sm font-semibold text-text-primary">Create Task from Email</h3>
      </div>
      <IconButton label="Close" icon={<X className="size-4" />} size="xs" onClick={onClose} />
    </div>
  );

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Create Task from Email"
      width="w-[480px]"
      panelClassName="overflow-hidden"
      renderHeader={header}
    >
      <div className="px-5 py-4 space-y-4">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-8 gap-3">
            <Loader2 size={24} className="animate-spin text-accent" />
            <p className="text-sm text-text-secondary">Extracting task from email...</p>
          </div>
        ) : error && !title ? (
          <div className="text-center py-8">
            <p className="text-sm text-danger">{error}</p>
          </div>
        ) : (
          <>
            <TextField
              label="Title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />

            <Textarea
              label="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />

            <div className="flex gap-4">
              <div className="flex-1">
                <Select
                  label="Priority"
                  options={PRIORITY_OPTIONS}
                  value={priority}
                  onValueChange={setPriority}
                  className="w-full"
                />
              </div>
              <TextField
                label="Due date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="flex-1"
              />
            </div>

            {error && (
              <p className="text-xs text-danger">{error}</p>
            )}
          </>
        )}
      </div>

      {!loading && title && (
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border-secondary">
          <Button variant="secondary" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" size="md" onClick={handleCreate} disabled={!title.trim() || creating}>
            {creating ? "Creating..." : "Create Task"}
          </Button>
        </div>
      )}
    </Modal>
  );
}
