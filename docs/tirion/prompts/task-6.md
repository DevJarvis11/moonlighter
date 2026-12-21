Implement Task 6 (Tirion runner and prompt) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md exactly.
Read "Global Constraints" and "Review Focus" first; they apply to this task (especially the exact Tirion command and exit codes).
Follow the steps in order: write the failing tests, run them and see them fail, implement, run them and see them pass.
Use exactly the file paths, names and signatures in the task's Interfaces block (TirionResult includes `costUsd`). Do not commit.

Environment facts (set up by Claude Code; do not redo):
- No new dependencies (zod is in @moonlighter/shared; if crew needs zod directly, STOP and say so instead of installing). NEVER run pnpm install/add, docker, network or inline-code commands (node -e, python -c), and do not read node_modules. Your sandbox has no network; tests must not touch it.
- Real result-json samples: apps/crew/test/fixtures/tirion/result-completed.json and result-failed-ask.json (read them; do not edit). Zod schema: `.passthrough()`/loose object requiring only `outcome.status`, `exit_code`, `final_text`; `usage.session.{input_tokens,output_tokens,estimated_usd_micros}` optional.

Requirements:
1. runTirion spawns `bin` with EXACTLY these args: `--prompt @<promptFile> --cd <cwd> --format result-json --prompt-permission-mode fail-on-ask --access workspace --timeout <timeoutSec>`, via `spawn`/`execFile` with an args array (never a shell).
2. Least privilege: the child env is `process.env` MINUS `GH_TOKEN`, `SONAR_TOKEN`, `DATABASE_URL` (Tirion only needs the model key). Test it: fake-tirion in a mode `env` prints the presence of those vars in final_text, and the test asserts they are absent.
3. Status mapping: exit 0 + outcome completed -> "done"; exit 1 -> "failed"; 2 or 3 -> "bad_command"; 75 -> "retryable"; 130/143 or killed by a signal -> "cancelled"; exit 0 but unparseable stdout -> "failed" with finalText "unparseable result"; any other code -> "failed".
4. Watchdog: Tirion's own --timeout may not fire; kill the child with SIGTERM at `timeoutSec*1000 + graceMs` (optional `graceMs` in the opts, default 60_000), then SIGKILL 5 s later; result "cancelled". The `hang` test uses timeoutSec 1, graceMs 200.
5. runTirion NEVER throws (spawn ENOENT -> "bad_command").
6. Tokens/cost from result-json `usage.session` (micros / 1e6), else from the stderr summary line, else 0.
7. scripts/fake-tirion: `#!/usr/bin/env node` ESM script (file name without extension, so put `// @ts-nocheck`-free plain JS; mark it executable with `chmod +x scripts/fake-tirion`). Parses `--cd` and `--prompt @file`. Modes via FAKE_TIRION_MODE: `edit` (default) appends "# fixed\n" to the file named on the prompt's `File:` line (path relative to --cd), prints a valid result-json (shape of result-completed.json, small usage numbers), exits 0; `noop` prints valid completed JSON and changes nothing; `garbage` prints "not json" and exits 0; `exit75` exits 75; `hang` sleeps forever; `env` (see 2). It also prints a stderr summary line like Tirion's. buildFixPrompt must therefore include a line `File: <issue.file>`.
8. Test the fake through runTirion with `bin` = absolute path of scripts/fake-tirion and a temp worktree under apps/crew/.test-tmp/ (gitignored); clean up after.

Commands you may run: pnpm -w lint, pnpm -w typecheck, pnpm --filter @moonlighter/crew test, chmod +x scripts/fake-tirion.
Work autonomously through every step in this one turn. Do not stop to announce what you will do next; end your turn only when `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` all pass, or when you hit a blocker you cannot resolve (then say exactly what blocked you).
Reply with the files changed and the final output of the three commands.
