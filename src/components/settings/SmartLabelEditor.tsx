import { useState, useEffect, useCallback, useMemo } from "react";
import { Trash2, Pencil, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { IconButton } from "@/components/ui/IconButton";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { Textarea } from "@/components/ui/Textarea";
import { TextField } from "@/components/ui/TextField";
import { useAccountStore } from "@/stores/accountStore";
import { getLabelsForAccount, type DbLabel } from "@/services/db/labels";
import {
  getSmartLabelRulesForAccount,
  insertSmartLabelRule,
  updateSmartLabelRule,
  deleteSmartLabelRule,
  type DbSmartLabelRule,
} from "@/services/db/smartLabelRules";
import type { FilterCriteria } from "@/services/db/filters";
import { backfillSmartLabels } from "@/services/smartLabels/backfillService";

export function SmartLabelEditor() {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const [rules, setRules] = useState<DbSmartLabelRule[]>([]);
  const [labels, setLabels] = useState<DbLabel[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showCriteria, setShowCriteria] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const [backfillResult, setBackfillResult] = useState<string | null>(null);

  // Form state
  const [labelId, setLabelId] = useState("");
  const [aiDescription, setAiDescription] = useState("");
  const [criteriaFrom, setCriteriaFrom] = useState("");
  const [criteriaTo, setCriteriaTo] = useState("");
  const [criteriaSubject, setCriteriaSubject] = useState("");
  const [criteriaBody, setCriteriaBody] = useState("");
  const [criteriaHasAttachment, setCriteriaHasAttachment] = useState(false);

  const loadRules = useCallback(async () => {
    if (!activeAccountId) return;
    const r = await getSmartLabelRulesForAccount(activeAccountId);
    setRules(r);
  }, [activeAccountId]);

  useEffect(() => {
    if (!activeAccountId) return;
    loadRules();
    getLabelsForAccount(activeAccountId).then((l) =>
      setLabels(l.filter((lb) => lb.type === "user")),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadRules is stable
  }, [activeAccountId]);

  const resetForm = useCallback(() => {
    setLabelId("");
    setAiDescription("");
    setCriteriaFrom("");
    setCriteriaTo("");
    setCriteriaSubject("");
    setCriteriaBody("");
    setCriteriaHasAttachment(false);
    setShowCriteria(false);
    setEditingId(null);
    setShowForm(false);
  }, []);

  const buildCriteria = (): FilterCriteria | undefined => {
    const c: FilterCriteria = {};
    if (criteriaFrom.trim()) c.from = criteriaFrom.trim();
    if (criteriaTo.trim()) c.to = criteriaTo.trim();
    if (criteriaSubject.trim()) c.subject = criteriaSubject.trim();
    if (criteriaBody.trim()) c.body = criteriaBody.trim();
    if (criteriaHasAttachment) c.hasAttachment = true;
    return Object.keys(c).length > 0 ? c : undefined;
  };

  const handleSave = useCallback(async () => {
    if (!activeAccountId || !labelId || !aiDescription.trim()) return;
    const criteria = buildCriteria();

    if (editingId) {
      await updateSmartLabelRule(editingId, {
        labelId,
        aiDescription: aiDescription.trim(),
        criteria: criteria ?? null,
      });
    } else {
      await insertSmartLabelRule({
        accountId: activeAccountId,
        labelId,
        aiDescription: aiDescription.trim(),
        criteria,
      });
    }

    resetForm();
    await loadRules();
  }, [activeAccountId, labelId, aiDescription, editingId, resetForm, loadRules, criteriaFrom, criteriaTo, criteriaSubject, criteriaBody, criteriaHasAttachment]);

  const handleEdit = useCallback((rule: DbSmartLabelRule) => {
    setEditingId(rule.id);
    setLabelId(rule.label_id);
    setAiDescription(rule.ai_description);

    let criteria: FilterCriteria = {};
    if (rule.criteria_json) {
      try { criteria = JSON.parse(rule.criteria_json); } catch { /* empty */ }
    }

    setCriteriaFrom(criteria.from ?? "");
    setCriteriaTo(criteria.to ?? "");
    setCriteriaSubject(criteria.subject ?? "");
    setCriteriaBody(criteria.body ?? "");
    setCriteriaHasAttachment(criteria.hasAttachment ?? false);
    setShowCriteria(Object.keys(criteria).length > 0);
    setShowForm(true);
  }, []);

  const handleDelete = useCallback(async (id: string) => {
    await deleteSmartLabelRule(id);
    if (editingId === id) resetForm();
    await loadRules();
  }, [editingId, resetForm, loadRules]);

  const handleToggleEnabled = useCallback(async (rule: DbSmartLabelRule) => {
    await updateSmartLabelRule(rule.id, { isEnabled: rule.is_enabled !== 1 });
    await loadRules();
  }, [loadRules]);

  const handleBackfill = useCallback(async () => {
    if (!activeAccountId || backfilling) return;
    setBackfilling(true);
    setBackfillResult(null);
    try {
      const count = await backfillSmartLabels(activeAccountId);
      setBackfillResult(`Applied ${count} label${count !== 1 ? "s" : ""} to existing emails.`);
    } catch (err) {
      setBackfillResult("Backfill failed. Check your AI provider settings.");
      console.error("Smart label backfill failed:", err);
    } finally {
      setBackfilling(false);
    }
  }, [activeAccountId, backfilling]);

  const getLabelName = useCallback(
    (id: string) => labels.find((l) => l.id === id)?.name ?? id,
    [labels],
  );

  const labelOptions = useMemo(() => labels.map((l) => ({ value: l.id, label: l.name })), [labels]);

  return (
    <div className="space-y-3">
      {rules.length > 0 && (
        <Button
          variant="ghost"
          size="xs"
          onClick={handleBackfill}
          disabled={backfilling}
          icon={backfilling ? <Loader2 className="size-3 animate-spin" /> : undefined}
          className="-ml-2"
        >
          {backfilling ? "Applying to existing emails..." : "Apply to existing emails"}
        </Button>
      )}

      {backfillResult && (
        <div className="text-xs text-text-tertiary">{backfillResult}</div>
      )}

      {rules.map((rule) => (
        <div
          key={rule.id}
          className="flex items-center justify-between -mx-2 px-2 py-1.5 rounded-md transition-colors hover:bg-bg-hover"
        >
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-medium text-text-primary flex items-center gap-2">
              {getLabelName(rule.label_id)}
              {rule.is_enabled !== 1 && (
                <span className="text-[0.625rem] bg-bg-tertiary text-text-tertiary px-1.5 py-0.5 rounded">
                  Disabled
                </span>
              )}
            </div>
            <div className="text-xs text-text-tertiary truncate">
              {rule.ai_description}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Switch
              checked={rule.is_enabled === 1}
              onCheckedChange={() => handleToggleEnabled(rule)}
              aria-label={`Enable ${getLabelName(rule.label_id)}`}
            />
            <IconButton
              label="Edit smart label"
              size="xs"
              icon={<Pencil className="size-3.5" />}
              onClick={() => handleEdit(rule)}
            />
            <IconButton
              label="Delete smart label"
              size="xs"
              icon={<Trash2 className="size-3.5" />}
              onClick={() => handleDelete(rule.id)}
            />
          </div>
        </div>
      ))}

      {showForm ? (
        <div className="rounded-lg p-3 space-y-3 shadow-[0_0_0_0.5px_var(--color-border-primary)]">
          {labels.length > 0 ? (
            <div>
              <div className="text-xs font-medium text-text-secondary mb-1.5">Label</div>
              <Select
                aria-label="Label"
                options={labelOptions}
                value={labelId || null}
                placeholder="Select a label..."
                onValueChange={setLabelId}
                className="w-full"
              />
            </div>
          ) : (
            <div className="text-xs text-text-tertiary">
              No user labels found. Create a label first.
            </div>
          )}

          <div>
            <div className="text-xs font-medium text-text-secondary mb-1.5">AI Description</div>
            <Textarea
              value={aiDescription}
              onChange={(e) => setAiDescription(e.target.value)}
              placeholder="e.g., Job applications and career opportunities"
              aria-label="AI Description"
              rows={2}
            />
          </div>

          <Collapsible open={showCriteria} onOpenChange={setShowCriteria}>
            <CollapsibleTrigger className="min-h-0 h-6 gap-1 text-xs text-text-secondary hover:text-text-primary">
              {showCriteria ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
              Optional filter criteria
            </CollapsibleTrigger>

            <CollapsiblePanel>
              <div className="mt-2 space-y-1.5">
                <TextField
                  type="text"
                  value={criteriaFrom}
                  onChange={(e) => setCriteriaFrom(e.target.value)}
                  placeholder="From contains..."
                  aria-label="From contains"
                />
                <TextField
                  type="text"
                  value={criteriaTo}
                  onChange={(e) => setCriteriaTo(e.target.value)}
                  placeholder="To contains..."
                  aria-label="To contains"
                />
                <TextField
                  type="text"
                  value={criteriaSubject}
                  onChange={(e) => setCriteriaSubject(e.target.value)}
                  placeholder="Subject contains..."
                  aria-label="Subject contains"
                />
                <TextField
                  type="text"
                  value={criteriaBody}
                  onChange={(e) => setCriteriaBody(e.target.value)}
                  placeholder="Body contains..."
                  aria-label="Body contains"
                />
                <Checkbox
                  checked={criteriaHasAttachment}
                  onCheckedChange={setCriteriaHasAttachment}
                  label="Has attachment"
                />
              </div>
            </CollapsiblePanel>
          </Collapsible>

          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={handleSave} disabled={!labelId || !aiDescription.trim()}>
              {editingId ? "Update" : "Save"}
            </Button>
            <Button variant="secondary" onClick={resetForm}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" size="xs" onClick={() => setShowForm(true)} className="-ml-2">
          + Add smart label
        </Button>
      )}
    </div>
  );
}
