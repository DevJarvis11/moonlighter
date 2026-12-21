# Omega reference (vendored for the builders)

Copied from https://github.com/future-agi/omega (Apache License 2.0), commit `de53bbaa`, on 2026-12-18, so Tirion can follow real Omega 1.5.0 usage without reading node_modules. Not part of the crew's code.

- `39-crash-safe-workflow.mjs` / `.test.mjs`: defineWorkflow + toolStep + agentStep, `onEvent` checkpoint saver (awaited before the next superstep), SIGKILL in a child process, `runner.resume(workflow, { input: checkpoint.state.input }, { checkpoint })`.
- `36-support-ticket-router.mjs`: branch edges and decisions.
- `scripted-model.d.ts`: `scriptedModel` / `functionModel` from `@future-agi/omega-core/testing` (records every request).

In these files the import name `@omega/core` is Omega's internal monorepo name. **Our code imports `@future-agi/omega-core`** (and `@future-agi/omega-core/testing`).

Checkpoint fields used by the crew: `event.kind === "workflow.checkpointed"`, `event.workflowRunId`, `event.checkpoint.phase`, `event.checkpoint.superstep`, `event.checkpoint.state.input`, `event.checkpoint.completedNodeIds`, `event.checkpoint.nextNodeIds`.

## Verified by Claude Code on Omega 1.5.0 (2026-12-18, probe run)
- A toolStep's result is `step.output = { id, name, ok, content: <the value execute returned>, metadata }`. Branch conditions on a tool step therefore use `path: "output.content.<field>"`, e.g. `workflowEdge("fix", "park", { kind: "branch", condition: { path: "output.content.status", equals: "failed" } })`, and a `{ kind: "fallback" }` edge is taken when no branch matched.
- Templates keep types when the whole value is one placeholder: `arguments: { n: "{{input.n}}" }` delivers a number. Later steps read earlier results with `{{nodes.<id>.content.<field>}}`.
- `defineWorkflow` requires `name` (it throws `reading 'trim'` without it). It returns `{ workflow }`.
- `scriptedModel` requires at least one turn: `scriptedModel({ id, turns: [{ content: "..." }] })`.
