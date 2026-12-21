Continue Task 2 of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md. Most files exist. Apply exactly these review fixes, then make lint, typecheck and tests pass. Do NOT run pnpm install/add or any network command, do not read files under node_modules, and do not run inline-code commands (node -e, python -c): they are refused.

packages/shared/src/config.ts:
1. Remove every `.optional()` and `.default(...)`: every config key is required (the YAML file provides all values; the plan defines no defaults).
2. Zod 4 record syntax: `z.record(z.string(), z.string())` for `playbooks`.
3. Env validation must name the env variable in its error: validate an object whose keys ARE the env names, e.g. `z.object({ AWS_BEARER_TOKEN_BEDROCK: z.string().min(1), SONAR_TOKEN: ..., GH_TOKEN: ..., DATABASE_URL: ... }).parse(env)`, then map to `secrets: { bedrockKey, sonarToken, ghToken, databaseUrl }`.
4. Export the schema type as `export type Config = ...` (unchanged shape: target, rules, limits, model, tirion, polling, secrets).

packages/shared/src/config.test.ts: exactly the plan's tests:
- `loadConfig parses the repo config`: read the real repo file `moonlighter.config.yaml` (resolve it from the test file: `new URL("../../../moonlighter.config.yaml", import.meta.url)`) with a full fake env; assert `config.limits.maxAttempts === 3` and `config.rules.allow` contains "python:S4790".
- `loadConfig rejects missing GH_TOKEN`: `expect(() => loadConfig(envWithoutGh, yaml)).toThrow(/GH_TOKEN/)`.
- Delete the "uses defaults for missing optional fields" test. Keep the other three "rejects missing X" tests but make each assert the env name in the message, like the GH_TOKEN one.

Then run `pnpm -w lint && pnpm -w typecheck && pnpm -w test` and fix what fails, without loosening strict mode or the lint config. Only touch Task 2 files and turbo.json.
Work autonomously in this one turn; do not stop to announce next steps; end your turn only when all three pass or you hit a blocker you cannot resolve (then name it).
Reply with the files changed and the final output of the three commands.
