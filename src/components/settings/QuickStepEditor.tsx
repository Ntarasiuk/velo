import { useState, useEffect, useCallback, useMemo } from "react";
import { Trash2, Pencil, Plus, GripVertical } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { IconButton } from "@/components/ui/IconButton";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { TextField } from "@/components/ui/TextField";
import { useAccountStore } from "@/stores/accountStore";
import { getLabelsForAccount, type DbLabel } from "@/services/db/labels";
import {
  getQuickStepsForAccount,
  insertQuickStep,
  updateQuickStep,
  deleteQuickStep,
  type DbQuickStep,
} from "@/services/db/quickSteps";
import {
  ACTION_TYPE_METADATA,
  type QuickStepAction,
  type QuickStepActionType,
} from "@/services/quickSteps/types";
import { ALL_CATEGORIES } from "@/services/db/threadCategories";
import { seedDefaultQuickSteps } from "@/services/quickSteps/defaults";

function describeActions(actionsJson: string): string {
  try {
    const actions = JSON.parse(actionsJson) as QuickStepAction[];
    return actions
      .map((a) => {
        const meta = ACTION_TYPE_METADATA.find((m) => m.type === a.type);
        let label = meta?.label ?? a.type;
        if (a.params?.labelId) label += ` (${a.params.labelId})`;
        if (a.params?.category) label += ` (${a.params.category})`;
        return label;
      })
      .join(" -> ");
  } catch {
    return "Invalid actions";
  }
}

const ACTION_OPTIONS = ACTION_TYPE_METADATA.map((m) => ({ value: m.type, label: m.label }));
const CATEGORY_OPTIONS = ALL_CATEGORIES.map((cat) => ({ value: cat, label: cat }));
const SNOOZE_OPTIONS = [
  { value: "3600000", label: "1 hour" },
  { value: "14400000", label: "4 hours" },
  { value: "86400000", label: "Tomorrow" },
  { value: "172800000", label: "2 days" },
  { value: "604800000", label: "1 week" },
];

export function QuickStepEditor() {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const [quickSteps, setQuickSteps] = useState<DbQuickStep[]>([]);
  const [labels, setLabels] = useState<DbLabel[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [shortcut, setShortcut] = useState("");
  const [icon, setIcon] = useState("");
  const [continueOnError, setContinueOnError] = useState(false);
  const [actions, setActions] = useState<QuickStepAction[]>([]);

  const loadQuickSteps = useCallback(async () => {
    if (!activeAccountId) return;
    // Seed defaults if needed
    await seedDefaultQuickSteps(activeAccountId);
    const qs = await getQuickStepsForAccount(activeAccountId);
    setQuickSteps(qs);
  }, [activeAccountId]);

  useEffect(() => {
    if (!activeAccountId) return;
    loadQuickSteps();
    getLabelsForAccount(activeAccountId).then((l) =>
      setLabels(l.filter((lb) => lb.type === "user")),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadQuickSteps is stable, only re-run on activeAccountId change
  }, [activeAccountId]);

  const resetForm = useCallback(() => {
    setName("");
    setDescription("");
    setShortcut("");
    setIcon("");
    setContinueOnError(false);
    setActions([]);
    setEditingId(null);
    setShowForm(false);
  }, []);

  const handleSave = useCallback(async () => {
    if (!activeAccountId || !name.trim() || actions.length === 0) return;

    if (editingId) {
      await updateQuickStep(editingId, {
        name: name.trim(),
        description: description.trim() || undefined,
        shortcut: shortcut.trim() || null,
        icon: icon.trim() || undefined,
        continueOnError,
        actions,
      });
    } else {
      await insertQuickStep({
        accountId: activeAccountId,
        name: name.trim(),
        description: description.trim() || undefined,
        shortcut: shortcut.trim() || undefined,
        icon: icon.trim() || undefined,
        continueOnError,
        actions,
      });
    }

    resetForm();
    await loadQuickSteps();
  }, [activeAccountId, name, description, shortcut, icon, continueOnError, actions, editingId, resetForm, loadQuickSteps]);

  const handleEdit = useCallback((qs: DbQuickStep) => {
    setEditingId(qs.id);
    setName(qs.name);
    setDescription(qs.description ?? "");
    setShortcut(qs.shortcut ?? "");
    setIcon(qs.icon ?? "");
    setContinueOnError(qs.continue_on_error === 1);

    try {
      setActions(JSON.parse(qs.actions_json) as QuickStepAction[]);
    } catch {
      setActions([]);
    }

    setShowForm(true);
  }, []);

  const handleDelete = useCallback(async (id: string) => {
    await deleteQuickStep(id);
    if (editingId === id) resetForm();
    await loadQuickSteps();
  }, [editingId, resetForm, loadQuickSteps]);

  const handleToggleEnabled = useCallback(async (qs: DbQuickStep) => {
    await updateQuickStep(qs.id, { isEnabled: qs.is_enabled !== 1 });
    await loadQuickSteps();
  }, [loadQuickSteps]);

  const addAction = useCallback(() => {
    setActions((prev) => [...prev, { type: "archive" }]);
  }, []);

  const removeAction = useCallback((index: number) => {
    setActions((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const updateAction = useCallback((index: number, type: QuickStepActionType) => {
    setActions((prev) => {
      const next = [...prev];
      const meta = ACTION_TYPE_METADATA.find((m) => m.type === type);
      next[index] = { type, ...(meta?.requiresParams ? { params: {} } : {}) };
      return next;
    });
  }, []);

  const updateActionParams = useCallback((index: number, params: QuickStepAction["params"]) => {
    setActions((prev) => {
      const next = [...prev];
      const existing = next[index];
      if (existing) {
        next[index] = { ...existing, params: { ...existing.params, ...params } };
      }
      return next;
    });
  }, []);

  const labelOptions = useMemo(() => labels.map((l) => ({ value: l.id, label: l.name })), [labels]);

  return (
    <div className="space-y-3">
      {quickSteps.map((qs) => (
        <div
          key={qs.id}
          className="flex items-center justify-between -mx-2 px-2 py-1.5 rounded-md transition-colors hover:bg-bg-hover"
        >
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <GripVertical size={12} className="text-text-tertiary shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-medium text-text-primary flex items-center gap-2">
                {qs.name}
                {qs.shortcut && (
                  <kbd className="text-[0.625rem] bg-bg-tertiary text-text-tertiary px-1.5 py-0.5 rounded font-sans">
                    {qs.shortcut}
                  </kbd>
                )}
                {qs.is_enabled !== 1 && (
                  <span className="text-[0.625rem] bg-bg-tertiary text-text-tertiary px-1.5 py-0.5 rounded">
                    Disabled
                  </span>
                )}
              </div>
              <div className="text-xs text-text-tertiary truncate">
                {describeActions(qs.actions_json)}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Switch
              checked={qs.is_enabled === 1}
              onCheckedChange={() => handleToggleEnabled(qs)}
              aria-label={`Enable ${qs.name}`}
            />
            <IconButton
              label="Edit quick step"
              size="xs"
              icon={<Pencil className="size-3.5" />}
              onClick={() => handleEdit(qs)}
            />
            <IconButton
              label="Delete quick step"
              size="xs"
              icon={<Trash2 className="size-3.5" />}
              onClick={() => handleDelete(qs.id)}
            />
          </div>
        </div>
      ))}

      {showForm ? (
        <div className="rounded-lg p-3 space-y-3 shadow-[0_0_0_0.5px_var(--color-border-primary)]">
          <TextField
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Quick step name"
            aria-label="Quick step name"
          />
          <TextField
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            aria-label="Description"
          />

          <div className="flex gap-3">
            <TextField
              label="Shortcut (optional)"
              type="text"
              value={shortcut}
              onChange={(e) => setShortcut(e.target.value)}
              placeholder="e.g. Ctrl+Shift+1"
              className="flex-1"
              inputClassName="font-mono"
            />
            <TextField
              label="Icon (optional)"
              type="text"
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              placeholder="e.g. Archive, Star"
              className="flex-1"
            />
          </div>

          <div>
            <div className="text-xs font-medium text-text-secondary mb-1.5">Action chain</div>
            <div className="space-y-2">
              {actions.map((action, index) => {
                const needsLabelParam = action.type === "applyLabel" || action.type === "removeLabel";
                const needsCategoryParam = action.type === "moveToCategory";
                const needsSnoozeDuration = action.type === "snooze";

                return (
                  <div key={index} className="flex items-start gap-2">
                    <span className="text-xs text-text-tertiary mt-1.5 w-5 text-right shrink-0">
                      {index + 1}.
                    </span>
                    <div className="flex-1 space-y-1">
                      <Select
                        aria-label={`Action ${index + 1}`}
                        options={ACTION_OPTIONS}
                        value={action.type}
                        onValueChange={(v) => updateAction(index, v as QuickStepActionType)}
                        className="w-full"
                      />
                      {needsLabelParam && labels.length > 0 && (
                        <Select
                          aria-label={`Action ${index + 1} label`}
                          options={labelOptions}
                          value={action.params?.labelId || null}
                          placeholder="Select label..."
                          onValueChange={(v) => updateActionParams(index, { labelId: v })}
                          className="w-full"
                        />
                      )}
                      {needsCategoryParam && (
                        <Select
                          aria-label={`Action ${index + 1} category`}
                          options={CATEGORY_OPTIONS}
                          value={action.params?.category || null}
                          placeholder="Select category..."
                          onValueChange={(v) => updateActionParams(index, { category: v })}
                          className="w-full"
                        />
                      )}
                      {needsSnoozeDuration && (
                        <Select
                          aria-label={`Action ${index + 1} snooze duration`}
                          options={SNOOZE_OPTIONS}
                          value={action.params?.snoozeDuration ? String(action.params.snoozeDuration) : null}
                          placeholder="Select duration..."
                          onValueChange={(v) => updateActionParams(index, { snoozeDuration: Number(v) })}
                          className="w-full"
                        />
                      )}
                    </div>
                    <IconButton
                      label="Remove action"
                      size="xs"
                      icon={<Trash2 className="size-3" />}
                      onClick={() => removeAction(index)}
                    />
                  </div>
                );
              })}
            </div>
            <Button variant="ghost" size="xs" icon={<Plus className="size-3" />} onClick={addAction} className="mt-2 -ml-2">
              Add action
            </Button>
          </div>

          <Checkbox
            checked={continueOnError}
            onCheckedChange={setContinueOnError}
            label="Continue on error (run remaining actions even if one fails)"
          />

          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={handleSave} disabled={!name.trim() || actions.length === 0}>
              {editingId ? "Update" : "Save"}
            </Button>
            <Button variant="secondary" onClick={resetForm}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" size="xs" onClick={() => setShowForm(true)} className="-ml-2">
          + Add quick step
        </Button>
      )}
    </div>
  );
}
