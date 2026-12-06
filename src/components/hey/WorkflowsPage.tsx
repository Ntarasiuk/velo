import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Kanban, Plus, Trash2, X } from "lucide-react";
import { PageShell } from "./PageShell";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { EmptyState } from "../ui/EmptyState";
import {
  addStage,
  createWorkflow,
  deleteStage,
  deleteWorkflow,
  getStagedRefs,
  getWorkflows,
  type Workflow,
} from "@/services/db/workflows";
import { getThreadsByIds } from "@/services/db/threads";
import { mapDbThreads } from "@/services/threadMapper";
import { extrasKey } from "@/services/db/threadExtras";
import { setStage } from "@/services/threadExtrasActions";
import { queryKeys } from "@/services/query/keys";
import { promptText } from "@/stores/promptStore";
import { peekThread } from "@/stores/threadPeekStore";
import type { Thread } from "@/stores/threadStore";
import { threadTitle } from "@/utils/threadTitle";

const DRAG_TYPE = "application/x-velo-thread";
const NO_WORKFLOWS: Workflow[] = [];
const NO_CARDS: Thread[] = [];

async function loadCards(workflowId: string): Promise<Thread[]> {
  const refs = await getStagedRefs(workflowId);
  const keys = new Set(refs.map((r) => extrasKey(r.account_id, r.thread_id)));
  const rows = (await getThreadsByIds([...new Set(refs.map((r) => r.thread_id))], null))
    .filter((t) => keys.has(extrasKey(t.account_id, t.id)));
  return mapDbThreads(rows);
}

/** Conversations moving through stages you define. */
export function WorkflowsPage() {
  const queryClient = useQueryClient();
  const workflowsQuery = useQuery({ queryKey: queryKeys.hey.workflows(), queryFn: getWorkflows });
  const workflows = workflowsQuery.data ?? NO_WORKFLOWS;
  const loaded = !workflowsQuery.isPending;
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dropStage, setDropStage] = useState<string | null>(null);

  const active = workflows.find((w) => w.id === activeId) ?? workflows[0] ?? null;

  // Stage moves made elsewhere are extras changes, which refresh the cards.
  const { data: cards = NO_CARDS } = useQuery({
    queryKey: queryKeys.hey.workflowCards(active?.id ?? ""),
    queryFn: () => loadCards(active!.id),
    enabled: active !== null,
  });

  const load = () => queryClient.invalidateQueries({ queryKey: queryKeys.hey.workflows() });

  const newWorkflow = () =>
    promptText({
      title: "New workflow",
      label: "Name, then its stages after a colon (Hiring: Applied, Interview, Offer)",
      placeholder: "Hiring: Applied, Interview, Offer",
      submitLabel: "Create",
      onSubmit: async (value) => {
        const [name, stages] = value.split(":");
        const stageNames = (stages ?? "To do, Doing, Done").split(",").map((s) => s.trim()).filter(Boolean);
        const id = await createWorkflow((name ?? value).trim(), stageNames);
        await load();
        setActiveId(id);
      },
    });

  const move = (threadKey: string, stageId: string) => {
    const thread = cards.find((t) => extrasKey(t.accountId, t.id) === threadKey);
    if (!thread || thread.stageId === stageId) return;
    queryClient.setQueryData<Thread[]>(queryKeys.hey.workflowCards(active!.id), (list) =>
      list?.map((t) => (t === thread ? { ...t, stageId } : t)),
    );
    void setStage(thread, stageId);
  };

  return (
    <PageShell
      icon={Kanban}
      title="Workflows"
      actions={
        <>
          {active && (
            <>
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus className="size-3.5" />}
                onClick={() =>
                  promptText({
                    title: "Add stage",
                    label: "Stage name",
                    onSubmit: async (name) => {
                      await addStage(active.id, name.trim());
                      await load();
                    },
                  })
                }
              >
                Stage
              </Button>
              <IconButton
                label={`Delete workflow ${active.name}`}
                icon={<Trash2 className="size-4" />}
                onClick={async () => {
                  await deleteWorkflow(active.id);
                  setActiveId(null);
                  await load();
                }}
              />
            </>
          )}
          <Button variant="primary" size="sm" icon={<Plus className="size-3.5" />} onClick={newWorkflow}>
            Workflow
          </Button>
        </>
      }
    >
      {!loaded ? null : !active ? (
        <EmptyState
          icon={Kanban}
          title="No workflows yet"
          subtitle="Create one, then right-click a conversation and choose Move to Workflow Stage."
        />
      ) : (
        <div className="flex h-full flex-col">
          {workflows.length > 1 && (
            <div className="flex px-4 pt-3">
              <div className="flex gap-px rounded-md bg-bg-tertiary p-0.5" role="tablist" aria-label="Workflows">
              {workflows.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  role="tab"
                  aria-selected={w.id === active.id}
                  onClick={() => setActiveId(w.id)}
                  className={`h-6 rounded-[5px] px-3 text-[12px] font-medium transition-[background-color,color,box-shadow] duration-150 ease-out ${
                    w.id === active.id
                      ? "bg-bg-primary text-text-primary shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.12)] dark:bg-white/15"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {w.name}
                </button>
              ))}
              </div>
            </div>
          )}
          <div className="flex flex-1 min-h-0 gap-3 overflow-x-auto p-4">
            {active.stages.map((stage) => {
              const inStage = cards.filter((t) => t.stageId === stage.id);
              return (
                <section
                  key={stage.id}
                  aria-label={stage.name}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes(DRAG_TYPE)) {
                      e.preventDefault();
                      setDropStage(stage.id);
                    }
                  }}
                  onDragLeave={() => setDropStage((s) => (s === stage.id ? null : s))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropStage(null);
                    move(e.dataTransfer.getData(DRAG_TYPE), stage.id);
                  }}
                  className={`flex w-72 shrink-0 flex-col rounded-xl bg-bg-secondary transition-shadow duration-150 ${
                    dropStage === stage.id ? "shadow-[inset_0_0_0_2px_var(--color-accent)]" : ""
                  }`}
                >
                  <header className="group/stage flex items-center justify-between pl-3 pr-1.5 h-9">
                    <h2 className="text-[12px] font-semibold text-text-primary">
                      {stage.name} <span className="font-normal tabular-nums text-text-tertiary">{inStage.length}</span>
                    </h2>
                    <IconButton
                      label={`Delete stage ${stage.name}`}
                      icon={<X className="size-3.5" />}
                      size="xs"
                      className="opacity-0 transition-opacity duration-150 group-hover/stage:opacity-100 focus-visible:opacity-100"
                      onClick={async () => {
                        await deleteStage(stage.id);
                        await Promise.all([
                          load(),
                          queryClient.invalidateQueries({ queryKey: queryKeys.hey.workflowCards(active.id) }),
                        ]);
                      }}
                    />
                  </header>
                  <ul className="flex-1 overflow-y-auto px-2 pb-2 space-y-1.5">
                    {inStage.map((t) => {
                      const key = extrasKey(t.accountId, t.id);
                      return (
                        <li
                          key={key}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData(DRAG_TYPE, key);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          className="group/card rounded-lg bg-bg-primary p-2.5 cursor-grab shadow-[0_0_0_0.5px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.06)]"
                        >
                          <button type="button" onClick={() => peekThread(t.accountId, t.id)} className="block w-full text-left">
                            <span className={`block truncate text-[13px] text-text-primary ${t.isRead ? "" : "font-semibold"}`}>
                              {threadTitle(t)}
                            </span>
                            <span className="mt-0.5 block truncate text-[12px] text-text-secondary">{t.fromName ?? t.fromAddress ?? "Unknown"}</span>
                          </button>
                          <div className="mt-1.5 flex items-center gap-1">
                            {/* Keyboard and no-drag path between stages. */}
                            <select
                              aria-label="Move to stage"
                              value={stage.id}
                              onChange={(e) => move(key, e.target.value)}
                              className="flex-1 min-w-0 h-6 rounded-[5px] border-0 bg-bg-tertiary px-1.5 text-[11px] text-text-secondary outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                            >
                              {active.stages.map((s) => (
                                <option key={s.id} value={s.id}>{s.name}</option>
                              ))}
                            </select>
                            <IconButton
                              label="Remove from workflow"
                              icon={<X className="size-3.5" />}
                              size="xs"
                              onClick={() => {
                                queryClient.setQueryData<Thread[]>(queryKeys.hey.workflowCards(active.id), (list) =>
                                  list?.filter((c) => c !== t),
                                );
                                void setStage(t, null);
                              }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </PageShell>
  );
}
