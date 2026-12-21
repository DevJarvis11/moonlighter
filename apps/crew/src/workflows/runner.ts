import {
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  AgentWorkflowRunner,
} from "@future-agi/omega-core";
import type { WorkItem } from "@moonlighter/db";
import { createFixTools, type FixDeps } from "./tools.js";
import { fixIssueWorkflow } from "./fix-issue.js";

/**
 * Result of running an item.
 */
export interface RunItemResult {
  status: string;
  resumed: boolean;
  steps: string[];
  fromSuperstep?: number;
  nextNodeIds?: string[];
  error?: string;
}

/**
 * Run a work item through the fix-issue workflow.
 *
 * Creates an OmegaRuntime with the tools and runs the workflow.
 * onEvent saves checkpoints before each superstep completes.
 */
export async function runItem(
  item: WorkItem,
  deps: FixDeps
): Promise<RunItemResult> {
  const { store, model, log } = deps;

  // Build the tools registry
  const tools = new ToolRegistry();
  const fixTools = createFixTools(deps, item);
  for (const t of Object.values(fixTools)) {
    tools.register(t);
  }

  // Build the runtime
  const providers = new ProviderRegistry().register(model);
  const reviewerSpec = (await import("../agents/reviewer.js")).reviewerSpec(model.id);

  // Create workflow
  const workflow = fixIssueWorkflow(model.id);

  // Event handler: checkpoint on workflow.checkpointed
  const onEvent = async (event: { kind: string; workflowRunId: string; checkpoint?: unknown }) => {
    if (event.kind !== "workflow.checkpointed") return;
    if (!event.checkpoint) return;

    const checkpoint = event.checkpoint as {
      phase: string;
      superstep: number;
    };

    await store.saveCheckpoint(item.id, event.workflowRunId, event.checkpoint, {
      phase: checkpoint.phase,
      superstep: checkpoint.superstep,
    });

    log.debug(
      {
        issueKey: item.issueKey,
        workflowRunId: event.workflowRunId,
        phase: checkpoint.phase,
        superstep: checkpoint.superstep,
      },
      "Checkpoint saved"
    );
  };

  const runtime = new OmegaRuntime({ tools, providers });
  const runner = new AgentWorkflowRunner({
    runtime,
    agents: [reviewerSpec],
    onEvent,
  });

  // Run the workflow
  const result = await runner.run(workflow, {
    input: {
      workItemId: item.id,
      issueKey: item.issueKey,
      attempt: item.attempts,
    },
  });

  const steps = result.steps.map((s) => s.nodeId);

  // Extract error from failed step if workflow failed
  let error: string | undefined;
  if (result.status === "failed") {
    const failedStep = result.steps.find((s) => s.error);
    if (failedStep?.error) {
      const stepInfo = failedStep.nodeId ? `${failedStep.nodeId}: ` : "";
      error = `${stepInfo}${failedStep.error}`.slice(0, 300);
    }
  }

  return {
    status: result.status,
    resumed: false,
    steps,
    error,
  };
}

/**
 * Resume or run a work item.
 *
 * If latestCheckpoint exists and belongs to the current attempt,
 * and its phase is not terminal ("finished"/"failed"), resume from it.
 * Otherwise, start a fresh run.
 */
export async function resumeOrRun(
  item: WorkItem,
  deps: FixDeps
): Promise<RunItemResult> {
  const { store, model, log } = deps;

  // Check for checkpoint
  const checkpoint = await store.latestCheckpoint(item.id);

  // Decide whether to resume
  let shouldResume = false;
  if (checkpoint) {
    const cp = checkpoint.checkpoint as {
      state?: { input?: { attempt?: number } };
      phase?: string;
    };
    const checkpointAttempt = cp.state?.input?.attempt;
    const checkpointPhase = cp.phase;

    // Resume if:
    // - checkpoint attempt matches item.attempts (same attempt number)
    // - phase is not terminal
    const isSameAttempt = checkpointAttempt === item.attempts;
    const isNotTerminal = checkpointPhase !== "finished" && checkpointPhase !== "failed";

    shouldResume = isSameAttempt && isNotTerminal;

    if (shouldResume) {
      log.info(
        { issueKey: item.issueKey, attempt: item.attempts, phase: checkpointPhase },
        "Resuming from checkpoint"
      );
    }
  }

  if (!shouldResume) {
    log.info(
      { issueKey: item.issueKey, attempt: item.attempts },
      "Starting fresh run"
    );
    return runItem(item, deps);
  }

  // Resume from checkpoint
  const tools = new ToolRegistry();
  const fixTools = createFixTools(deps, item);
  for (const t of Object.values(fixTools)) {
    tools.register(t);
  }

  const providers = new ProviderRegistry().register(model);
  const reviewerSpec = (await import("../agents/reviewer.js")).reviewerSpec(model.id);

  const workflow = fixIssueWorkflow(model.id);

  const onEvent = async (event: { kind: string; workflowRunId: string; checkpoint?: unknown }) => {
    if (event.kind !== "workflow.checkpointed") return;
    if (!event.checkpoint) return;

    const cp = event.checkpoint as { phase: string; superstep: number };

    await store.saveCheckpoint(item.id, event.workflowRunId, event.checkpoint, {
      phase: cp.phase,
      superstep: cp.superstep,
    });

    log.debug(
      {
        issueKey: item.issueKey,
        workflowRunId: event.workflowRunId,
        phase: cp.phase,
        superstep: cp.superstep,
      },
      "Checkpoint saved"
    );
  };

  const runtime = new OmegaRuntime({ tools, providers });
  const runner = new AgentWorkflowRunner({
    runtime,
    agents: [reviewerSpec],
    onEvent,
  });

  const cpData = checkpoint?.checkpoint as {
    state?: { input?: { workItemId: number; issueKey: string; attempt: number } };
  } | undefined;

  const input = cpData?.state?.input ?? {
    workItemId: item.id,
    issueKey: item.issueKey,
    attempt: item.attempts,
  };

  if (!checkpoint) {
    // Should not happen since shouldResume was true, but satisfy type checker
    return runItem(item, deps);
  }

  const cpMeta = checkpoint.checkpoint as { phase?: string; superstep?: number };
  const fromSuperstep = cpMeta.superstep ?? 0;
  
  const result = await runner.resume(
    workflow,
    { input },
    { checkpoint: checkpoint.checkpoint as import("@future-agi/omega-core").AgentWorkflowCheckpoint }
  );

  const steps = result.steps.map((s) => s.nodeId);
  const nextNodeIds = steps.slice(1); // All nodes after the resumed one
  
  // Extract error from failed step if workflow failed
  let error: string | undefined;
  if (result.status === "failed") {
    const failedStep = result.steps.find((s) => s.error);
    if (failedStep?.error) {
      const stepInfo = failedStep.nodeId ? `${failedStep.nodeId}: ` : "";
      error = `${stepInfo}${failedStep.error}`.slice(0, 300);
    }
  }
  
  // Log resumed message with checkpoint info
  log.info(
    { issueKey: item.issueKey, fromSuperstep, nextNodeIds },
    "resumed"
  );

  return {
    status: result.status,
    resumed: true,
    steps,
    fromSuperstep,
    nextNodeIds,
    error,
  };
}
