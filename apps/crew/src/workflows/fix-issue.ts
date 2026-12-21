import {
  defineWorkflow,
  inputStep,
  outputStep,
  toolStep,
  agentStep,
  workflowEdge,
} from "@future-agi/omega-core";
import { reviewerSpec } from "../agents/reviewer.js";

/**
 * Input to the fix-issue workflow.
 */
export interface FixIssueInput {
  workItemId: number;
  issueKey: string;
  attempt: number;
}

/**
 * Create the fix-issue workflow definition.
 *
 * Steps:
 *   input → prepare → fix → verify → review → decide_review → open_pr → gate → merge → final
 *
 * Branch edges:
 *   - fix.status ≠ "done" → park_fix → final
 *   - verify.ok = false → park_verify → final
 *   - decide_review.verdict = "reject" → park_review → final
 *   - gate.result = "ERROR" → requeue → final
 *   - gate.result = "timeout" → park_gate → final
 */
export function fixIssueWorkflow(modelId: string) {
  const reviewer = reviewerSpec(modelId);

  return defineWorkflow({
    id: "fix-issue",
    name: "Fix Issue Workflow",
    steps: [
      inputStep(),

      // prepare: ensure worktree
      toolStep("prepare", "prepare", { arguments: {} }),

      // fix: run Tirion
      toolStep("fix", "fix", { arguments: {} }),

      // verify: check diff and tests
      toolStep("verify", "verify", { arguments: {} }),

      // review: agent step
      agentStep("review", reviewer, {
        input: "{{nodes.verify.content.reviewInput}}",
      }),

      // decide_review: parse review
      toolStep("decide_review", "decide_review", {
        arguments: { text: "{{nodes.review.content}}" },
      }),

      // open_pr: push and open PR
      toolStep("open_pr", "open_pr", { arguments: {} }),

      // gate: wait for quality gate
      toolStep("gate", "gate", {
        arguments: { sha: "{{nodes.open_pr.content.sha}}", prNumber: "{{nodes.open_pr.content.prNumber}}" },
      }),

      // merge: merge PR
      toolStep("merge", "merge", {
        arguments: {
          sha: "{{nodes.open_pr.content.sha}}",
          prNumber: "{{nodes.open_pr.content.prNumber}}",
        },
      }),

      // Park steps (all use the park tool with different reasons)
      toolStep("park_fix", "park", {
        arguments: { reason: "fix failed: {{nodes.fix.content.reason}}" },
      }),
      toolStep("park_verify", "park", {
        arguments: { reason: "verify failed: {{nodes.verify.content.reasons}}" },
      }),
      toolStep("park_review", "park", {
        arguments: { reason: "review rejected: {{nodes.decide_review.content.reason}}" },
      }),
      toolStep("park_gate", "park", {
        arguments: { reason: "gate timeout" },
      }),

      // requeue step
      toolStep("requeue", "requeue", {
        arguments: { feedback: "{{nodes.gate.content.feedback}}" },
      }),

      // final output
      outputStep("final"),
    ],

    edges: [
      // Main path
      workflowEdge("input", "prepare"),
      workflowEdge("prepare", "fix"),
      workflowEdge("fix", "verify", {
        kind: "branch",
        condition: { path: "output.content.status", equals: "done" },
      }),
      workflowEdge("fix", "park_fix", { kind: "fallback" }),
      workflowEdge("verify", "review", {
        kind: "branch",
        condition: { path: "output.content.ok", equals: true },
      }),
      workflowEdge("verify", "park_verify", { kind: "fallback" }),
      workflowEdge("review", "decide_review"),
      workflowEdge("decide_review", "open_pr", {
        kind: "branch",
        condition: { path: "output.content.verdict", equals: "approve" },
      }),
      workflowEdge("decide_review", "park_review", { kind: "fallback" }),
      workflowEdge("open_pr", "gate"),
      workflowEdge("gate", "merge", {
        kind: "branch",
        condition: { path: "output.content.result", equals: "OK" },
      }),
      workflowEdge("gate", "requeue", {
        kind: "branch",
        condition: { path: "output.content.result", equals: "ERROR" },
      }),
      workflowEdge("gate", "park_gate", { kind: "fallback" }),
      workflowEdge("merge", "final"),

      // Terminal edges from park/requeue to final
      workflowEdge("park_fix", "final"),
      workflowEdge("park_verify", "final"),
      workflowEdge("park_review", "final"),
      workflowEdge("park_gate", "final"),
      workflowEdge("requeue", "final"),
    ],
  }).workflow;
}
