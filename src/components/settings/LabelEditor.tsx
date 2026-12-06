import { useState, useEffect, useCallback } from "react";
import { Trash2, Pencil, ChevronUp, ChevronDown, X } from "lucide-react";
import { useAccountStore } from "@/stores/accountStore";
import { useLabelStore, type Label } from "@/stores/labelStore";
import { LabelForm } from "@/components/labels/LabelForm";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";

// aria-disabled instead of disabled keeps the tooltip reachable; the handlers ignore out-of-range moves.
const REORDER_DISABLED = "aria-disabled:opacity-30 aria-disabled:cursor-not-allowed";

export function LabelEditor() {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const labels = useLabelStore((s) => s.labels);
  const loadLabels = useLabelStore((s) => s.loadLabels);
  const deleteLabel = useLabelStore((s) => s.deleteLabel);
  const reorderLabels = useLabelStore((s) => s.reorderLabels);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeAccountId) {
      loadLabels(activeAccountId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadLabels is a stable store function, only re-run on activeAccountId change
  }, [activeAccountId]);

  const resetForm = useCallback(() => {
    setEditingId(null);
    setShowForm(false);
    setError(null);
  }, []);

  const handleEdit = useCallback((label: Label) => {
    setEditingId(label.id);
    setShowForm(true);
    setError(null);
  }, []);

  const handleDelete = useCallback(async (label: Label) => {
    if (!activeAccountId) return;
    setError(null);
    try {
      await deleteLabel(activeAccountId, label.id);
      if (editingId === label.id) resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete label");
    }
  }, [activeAccountId, deleteLabel, editingId, resetForm]);

  const handleMoveUp = useCallback(async (index: number) => {
    if (!activeAccountId || index === 0) return;
    const newOrder = labels.map((l) => l.id);
    const a = newOrder[index - 1]!;
    const b = newOrder[index]!;
    newOrder[index - 1] = b;
    newOrder[index] = a;
    await reorderLabels(activeAccountId, newOrder);
  }, [activeAccountId, labels, reorderLabels]);

  const handleMoveDown = useCallback(async (index: number) => {
    if (!activeAccountId || index >= labels.length - 1) return;
    const newOrder = labels.map((l) => l.id);
    const a = newOrder[index]!;
    const b = newOrder[index + 1]!;
    newOrder[index] = b;
    newOrder[index + 1] = a;
    await reorderLabels(activeAccountId, newOrder);
  }, [activeAccountId, labels, reorderLabels]);

  const editingLabel = editingId ? labels.find((l) => l.id === editingId) ?? null : null;

  return (
    <div className="space-y-3">
      {error && (
        <div className="flex items-center gap-2 px-3 py-2 bg-danger/10 text-danger text-xs rounded-md">
          <span className="flex-1">{error}</span>
          <IconButton
            label="Dismiss error"
            tooltip={false}
            size="xs"
            icon={<X className="size-3" />}
            onClick={() => setError(null)}
            className="size-5 p-0"
          />
        </div>
      )}

      {labels.length === 0 && !showForm && (
        <p className="text-[13px] text-text-tertiary">No user labels</p>
      )}

      {labels.map((label, index) => (
        <div key={label.id}>
          <div className="flex items-center justify-between -mx-2 px-2 py-1.5 rounded-md transition-colors hover:bg-bg-hover">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              {label.colorBg ? (
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: label.colorBg }}
                />
              ) : (
                <span className="w-3 h-3 rounded-full shrink-0 bg-text-tertiary/30" />
              )}
              <span className="text-[13px] font-medium text-text-primary truncate">
                {label.name}
              </span>
            </div>
            <div className="flex items-center gap-0.5">
              <IconButton
                label="Move up"
                size="xs"
                icon={<ChevronUp className="size-3.5" />}
                onClick={() => handleMoveUp(index)}
                aria-disabled={index === 0 || undefined}
                className={REORDER_DISABLED}
              />
              <IconButton
                label="Move down"
                size="xs"
                icon={<ChevronDown className="size-3.5" />}
                onClick={() => handleMoveDown(index)}
                aria-disabled={index === labels.length - 1 || undefined}
                className={REORDER_DISABLED}
              />
              <IconButton
                label="Edit"
                size="xs"
                icon={<Pencil className="size-3.5" />}
                onClick={() => handleEdit(label)}
              />
              <IconButton
                label="Delete"
                size="xs"
                icon={<Trash2 className="size-3.5" />}
                onClick={() => handleDelete(label)}
              />
            </div>
          </div>
          {/* Inline edit form under the label being edited */}
          {showForm && editingId === label.id && activeAccountId && (
            <div className="mt-1">
              <LabelForm
                accountId={activeAccountId}
                label={editingLabel}
                onDone={resetForm}
              />
            </div>
          )}
        </div>
      ))}

      {/* New label form at bottom */}
      {showForm && !editingId && activeAccountId ? (
        <LabelForm
          accountId={activeAccountId}
          onDone={resetForm}
        />
      ) : !showForm && (
        <Button
          variant="ghost"
          size="xs"
          onClick={() => { setShowForm(true); setEditingId(null); setError(null); }}
          className="-ml-2"
        >
          + Add label
        </Button>
      )}
    </div>
  );
}
