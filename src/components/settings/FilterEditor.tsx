import { useState, useEffect, useCallback, useMemo } from "react";
import { Trash2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { IconButton } from "@/components/ui/IconButton";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { TextField } from "@/components/ui/TextField";
import { useAccountStore } from "@/stores/accountStore";
import { getLabelsForAccount, type DbLabel } from "@/services/db/labels";
import {
  getFiltersForAccount,
  insertFilter,
  updateFilter,
  deleteFilter,
  type DbFilterRule,
  type FilterCriteria,
  type FilterActions,
} from "@/services/db/filters";

const NO_LABEL = "__none__";

export function FilterEditor() {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const [filters, setFilters] = useState<DbFilterRule[]>([]);
  const [labels, setLabels] = useState<DbLabel[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Form state
  const [name, setName] = useState("");
  const [criteriaFrom, setCriteriaFrom] = useState("");
  const [criteriaTo, setCriteriaTo] = useState("");
  const [criteriaSubject, setCriteriaSubject] = useState("");
  const [criteriaBody, setCriteriaBody] = useState("");
  const [criteriaHasAttachment, setCriteriaHasAttachment] = useState(false);
  const [actionLabel, setActionLabel] = useState("");
  const [actionArchive, setActionArchive] = useState(false);
  const [actionStar, setActionStar] = useState(false);
  const [actionMarkRead, setActionMarkRead] = useState(false);
  const [actionTrash, setActionTrash] = useState(false);

  const loadFilters = useCallback(async () => {
    if (!activeAccountId) return;
    const f = await getFiltersForAccount(activeAccountId);
    setFilters(f);
  }, [activeAccountId]);

  useEffect(() => {
    if (!activeAccountId) return;
    loadFilters();
    getLabelsForAccount(activeAccountId).then((l) =>
      setLabels(l.filter((lb) => lb.type === "user")),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadFilters is stable, only re-run on activeAccountId change
  }, [activeAccountId]);

  const resetForm = useCallback(() => {
    setName("");
    setCriteriaFrom("");
    setCriteriaTo("");
    setCriteriaSubject("");
    setCriteriaBody("");
    setCriteriaHasAttachment(false);
    setActionLabel("");
    setActionArchive(false);
    setActionStar(false);
    setActionMarkRead(false);
    setActionTrash(false);
    setEditingId(null);
    setShowForm(false);
  }, []);

  const buildCriteria = (): FilterCriteria => {
    const c: FilterCriteria = {};
    if (criteriaFrom.trim()) c.from = criteriaFrom.trim();
    if (criteriaTo.trim()) c.to = criteriaTo.trim();
    if (criteriaSubject.trim()) c.subject = criteriaSubject.trim();
    if (criteriaBody.trim()) c.body = criteriaBody.trim();
    if (criteriaHasAttachment) c.hasAttachment = true;
    return c;
  };

  const buildActions = (): FilterActions => {
    const a: FilterActions = {};
    if (actionLabel) a.applyLabel = actionLabel;
    if (actionArchive) a.archive = true;
    if (actionStar) a.star = true;
    if (actionMarkRead) a.markRead = true;
    if (actionTrash) a.trash = true;
    return a;
  };

  const handleSave = useCallback(async () => {
    if (!activeAccountId || !name.trim()) return;
    const criteria = buildCriteria();
    const actions = buildActions();

    if (editingId) {
      await updateFilter(editingId, { name: name.trim(), criteria, actions });
    } else {
      await insertFilter({
        accountId: activeAccountId,
        name: name.trim(),
        criteria,
        actions,
      });
    }

    resetForm();
    await loadFilters();
  }, [activeAccountId, name, editingId, resetForm, loadFilters, criteriaFrom, criteriaTo, criteriaSubject, criteriaBody, criteriaHasAttachment, actionLabel, actionArchive, actionStar, actionMarkRead, actionTrash]);

  const handleEdit = useCallback((filter: DbFilterRule) => {
    setEditingId(filter.id);
    setName(filter.name);

    let criteria: FilterCriteria = {};
    let actions: FilterActions = {};
    try { criteria = JSON.parse(filter.criteria_json); } catch { /* empty */ }
    try { actions = JSON.parse(filter.actions_json); } catch { /* empty */ }

    setCriteriaFrom(criteria.from ?? "");
    setCriteriaTo(criteria.to ?? "");
    setCriteriaSubject(criteria.subject ?? "");
    setCriteriaBody(criteria.body ?? "");
    setCriteriaHasAttachment(criteria.hasAttachment ?? false);
    setActionLabel(actions.applyLabel ?? "");
    setActionArchive(actions.archive ?? false);
    setActionStar(actions.star ?? false);
    setActionMarkRead(actions.markRead ?? false);
    setActionTrash(actions.trash ?? false);
    setShowForm(true);
  }, []);

  const handleDelete = useCallback(async (id: string) => {
    await deleteFilter(id);
    if (editingId === id) resetForm();
    await loadFilters();
  }, [editingId, resetForm, loadFilters]);

  const handleToggleEnabled = useCallback(async (filter: DbFilterRule) => {
    await updateFilter(filter.id, { isEnabled: filter.is_enabled !== 1 });
    await loadFilters();
  }, [loadFilters]);

  const filterDescriptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const filter of filters) {
      try {
        const c = JSON.parse(filter.criteria_json) as FilterCriteria;
        const parts: string[] = [];
        if (c.from) parts.push(`from: ${c.from}`);
        if (c.to) parts.push(`to: ${c.to}`);
        if (c.subject) parts.push(`subject: ${c.subject}`);
        if (c.body) parts.push(`body: ${c.body}`);
        if (c.hasAttachment) parts.push("has attachment");
        map.set(filter.id, parts.join(", ") || "No criteria");
      } catch {
        map.set(filter.id, "Invalid criteria");
      }
    }
    return map;
  }, [filters]);

  const labelOptions = useMemo(
    () => [{ value: NO_LABEL, label: "None" }, ...labels.map((l) => ({ value: l.id, label: l.name }))],
    [labels],
  );

  const handleActionLabelChange = useCallback((value: string) => {
    setActionLabel(value === NO_LABEL ? "" : value);
  }, []);

  return (
    <div className="space-y-3">
      {filters.map((filter) => (
        <div
          key={filter.id}
          className="flex items-center justify-between -mx-2 px-2 py-1.5 rounded-md transition-colors hover:bg-bg-hover"
        >
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-medium text-text-primary flex items-center gap-2">
              {filter.name}
              {filter.is_enabled !== 1 && (
                <span className="text-[0.625rem] bg-bg-tertiary text-text-tertiary px-1.5 py-0.5 rounded">
                  Disabled
                </span>
              )}
            </div>
            <div className="text-xs text-text-tertiary truncate">
              {filterDescriptions.get(filter.id) ?? "No criteria"}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Switch
              checked={filter.is_enabled === 1}
              onCheckedChange={() => handleToggleEnabled(filter)}
              aria-label={`Enable ${filter.name}`}
            />
            <IconButton
              label="Edit filter"
              size="xs"
              icon={<Pencil className="size-3.5" />}
              onClick={() => handleEdit(filter)}
            />
            <IconButton
              label="Delete filter"
              size="xs"
              icon={<Trash2 className="size-3.5" />}
              onClick={() => handleDelete(filter.id)}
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
            placeholder="Filter name"
            aria-label="Filter name"
          />

          <div>
            <div className="text-xs font-medium text-text-secondary mb-1.5">Match criteria</div>
            <div className="space-y-1.5">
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
          </div>

          <div>
            <div className="text-xs font-medium text-text-secondary mb-1.5">Actions</div>
            <div className="space-y-1.5">
              {labels.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-text-secondary w-20">Apply label</span>
                  <Select
                    aria-label="Apply label"
                    options={labelOptions}
                    value={actionLabel || NO_LABEL}
                    onValueChange={handleActionLabelChange}
                    className="flex-1"
                  />
                </div>
              )}
              <div className="flex flex-wrap gap-3">
                <Checkbox checked={actionArchive} onCheckedChange={setActionArchive} label="Archive" />
                <Checkbox checked={actionStar} onCheckedChange={setActionStar} label="Star" />
                <Checkbox checked={actionMarkRead} onCheckedChange={setActionMarkRead} label="Mark as read" />
                <Checkbox checked={actionTrash} onCheckedChange={setActionTrash} label="Trash" />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={handleSave} disabled={!name.trim()}>
              {editingId ? "Update" : "Save"}
            </Button>
            <Button variant="secondary" onClick={resetForm}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" size="xs" onClick={() => setShowForm(true)} className="-ml-2">
          + Add filter
        </Button>
      )}
    </div>
  );
}
