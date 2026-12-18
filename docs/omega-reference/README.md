# Omega reference (vendored for the builders)

Copied from https://github.com/future-agi/omega (Apache License 2.0), commit `de53bbaa`, on 2026-12-18, so Tirion can follow real Omega 1.5.0 usage without reading node_modules. Not part of the crew's code.

- `39-crash-safe-workflow.mjs` / `.test.mjs`: defineWorkflow + toolStep + agentStep, `onEvent` checkpoint saver (awaited before the next superstep), SIGKILL in a child process, `runner.resume(workflow, { input: checkpoint.state.input }, { checkpoint })`.
- `36-support-ticket-router.mjs`: branch edges and decisions.
- `scripted-model.d.ts`: `scriptedModel` / `functionModel` from `@future-agi/omega-core/testing` (records every request).

In these files the import name `@omega/core` is Omega's internal monorepo name. **Our code imports `@future-agi/omega-core`** (and `@future-agi/omega-core/testing`).

Checkpoint fields used by the crew: `event.kind === "workflow.checkpointed"`, `event.workflowRunId`, `event.checkpoint.phase`, `event.checkpoint.superstep`, `event.checkpoint.state.input`, `event.checkpoint.completedNodeIds`, `event.checkpoint.nextNodeIds`.
