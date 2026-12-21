Finish Task 6 (Tirion runner) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md. Edit only scripts/fake-tirion (and tirion.test.ts only if an assertion must match the fake's output). Do NOT run pnpm install/add, docker, network or inline-code commands, and do not read node_modules. Do not commit.

Claude Code ran the runTirion tests outside your sandbox. Every mode fails with this exact error (exit 1):

  file:///home/ankith/nightshift/moonlighter/scripts/fake-tirion:20
  const fs = require("fs");
  ReferenceError: require is not defined in ES module scope, you can use import instead

The repo root package.json has "type": "module", so scripts/fake-tirion is an ES module. Rewrite it with ESM only: `import { readFileSync, appendFileSync } from "node:fs"; import { resolve } from "node:path";` and no `require`, no `module.exports`, no `var`. Keep the `#!/usr/bin/env node` shebang and every mode (edit, noop, garbage, exit1, exit2, exit3, exit75, hang, env and any others the tests use). `hang` must keep the process alive: `setInterval(() => {}, 1 << 30)`.

Then run `pnpm -w lint && pnpm -w typecheck`. You cannot run the runTirion tests in your sandbox; Claude Code will. Work autonomously in this one turn and reply with what you changed.
