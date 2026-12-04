import { getDb } from "./connection";

export interface WorkflowStage {
  id: string;
  workflow_id: string;
  name: string;
  position: number;
}

export interface Workflow {
  id: string;
  name: string;
  position: number;
  stages: WorkflowStage[];
}

export async function getWorkflows(): Promise<Workflow[]> {
  const db = await getDb();
  const flows = await db.select<Omit<Workflow, "stages">[]>("SELECT id, name, position FROM workflows ORDER BY position, created_at");
  const stages = await db.select<WorkflowStage[]>("SELECT * FROM workflow_stages ORDER BY position");
  return flows.map((f) => ({ ...f, stages: stages.filter((s) => s.workflow_id === f.id) }));
}

export async function createWorkflow(name: string, stageNames: string[]): Promise<string> {
  const db = await getDb();
  const id = crypto.randomUUID();
  await db.execute(
    "INSERT INTO workflows (id, name, position) VALUES ($1, $2, (SELECT COALESCE(MAX(position), 0) + 1 FROM workflows))",
    [id, name],
  );
  for (const [i, stage] of stageNames.entries()) await addStage(id, stage, i);
  return id;
}

export async function addStage(workflowId: string, name: string, position?: number): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO workflow_stages (id, workflow_id, name, position)
     VALUES ($1, $2, $3, COALESCE($4, (SELECT COALESCE(MAX(position), -1) + 1 FROM workflow_stages WHERE workflow_id = $2)))`,
    [crypto.randomUUID(), workflowId, name, position ?? null],
  );
}

export async function deleteStage(stageId: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE thread_extras SET stage_id = NULL WHERE stage_id = $1", [stageId]);
  await db.execute("DELETE FROM workflow_stages WHERE id = $1", [stageId]);
}

export async function deleteWorkflow(id: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE thread_extras SET stage_id = NULL WHERE stage_id IN (SELECT id FROM workflow_stages WHERE workflow_id = $1)",
    [id],
  );
  await db.execute("DELETE FROM workflow_stages WHERE workflow_id = $1", [id]);
  await db.execute("DELETE FROM workflows WHERE id = $1", [id]);
}

/** Thread refs sitting in any stage of a workflow, oldest first. */
export async function getStagedRefs(workflowId: string): Promise<{ account_id: string; thread_id: string; stage_id: string }[]> {
  const db = await getDb();
  return db.select(
    `SELECT x.account_id, x.thread_id, x.stage_id FROM thread_extras x
     JOIN workflow_stages s ON s.id = x.stage_id WHERE s.workflow_id = $1`,
    [workflowId],
  );
}
