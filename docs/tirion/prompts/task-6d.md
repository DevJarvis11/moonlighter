Finish Task 6 (Tirion runner) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md. Edit only apps/crew/src/integrations/tirion.ts and tirion.test.ts. Do NOT run pnpm install/add, docker, network or inline-code commands, and do not read node_modules. Do not commit.

Claude Code ran the tests outside your sandbox: every test that passes `env: { FAKE_TIRION_MODE: ... }` gets status "failed", because runTirion uses that object as the WHOLE child env. With no PATH, `#!/usr/bin/env node` cannot find node (exit 127). Only the default-env "edit" test passes.

Fix: rename the option to `extraEnv?: Record<string, string>` and build the child env as `stripEnv({ ...process.env, ...extraEnv })` (GH_TOKEN, SONAR_TOKEN, DATABASE_URL always removed). Update every test to use `extraEnv`. The env-stripping test sets GH_TOKEN/SONAR_TOKEN/DATABASE_URL via `extraEnv` (and process.env is not modified), then asserts the fake reports them absent.

Then run `pnpm -w lint && pnpm -w typecheck` until both pass. Work autonomously in this one turn and reply with what you changed.
