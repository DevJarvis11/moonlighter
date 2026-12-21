Implement Task 3 (Database) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md exactly.
Read "Global Constraints" and "Review Focus" first; they apply to this task.
Follow the steps in order: write the failing tests, run them and see them fail, implement, run them and see them pass.
Use exactly the file paths, names and signatures in the task's Interfaces block. Do not commit.

Environment facts (set up by Claude Code; do not redo or edit):
- docker-compose.yml and docker/postgres-init/ already exist, and Postgres 17 is ALREADY RUNNING and healthy on host port 54329 (not 5432). Do not edit docker-compose.yml and do not run docker commands.
- Databases: `moonlighter` and `moonlighter_test`, user/password `moonlighter`/`moonlighter`.
- Tests connect to `process.env.TEST_DATABASE_URL ?? "postgres://moonlighter:moonlighter@localhost:54329/moonlighter_test"`.
- Dependencies are already installed in @moonlighter/db: drizzle-orm, pg, @moonlighter/shared (workspace); dev: drizzle-kit, @types/pg. NEVER run pnpm install/add or any network command, do not read files under node_modules, and do not run inline-code commands (node -e, python -c): they are refused.
- packages/db/package.json already has the scripts `db:generate` (drizzle-kit generate) and `test` (vitest run --no-file-parallelism). Generate migrations with `pnpm --filter @moonlighter/db db:generate`.
- Never create or edit any .env* file.

Implementation notes:
- `packages/db/drizzle.config.ts`: `dialect: "postgresql"`, `schema: "./src/schema.ts"`, `out: "./drizzle"`.
- `packages/db/src/client.ts`: `createDb(url: string)` returning `{ db, pool }` (node-postgres Pool + drizzle), and `migrate(db)` using `drizzle-orm/node-postgres/migrator` with the migrations folder resolved from the package root via `new URL("../drizzle", import.meta.url)` and `fileURLToPath`.
- Use pgEnum or text with a TypeScript union for the status columns, your choice, but the allowed values must be exactly those in the plan.
- `nextQueued` returns the oldest queued item (lowest id). `updateItem` always sets `updatedAt` to now.
- `startNight` inserts a `nights` row with status `running` and returns its id (`YYYY-MM-DD-HHmm`, local time).
- Tests: `beforeAll` runs `migrate`; `beforeEach` truncates all four tables (`TRUNCATE ... RESTART IDENTITY CASCADE`); `afterAll` ends the pool.
- Add `SonarIssue` to packages/shared/src (new file `types.ts`, re-exported from packages/shared/src/index.ts). Export `WorkItem`, the tables, `createDb`, `migrate` and the queries from packages/db/src/index.ts.

Then run `pnpm -w lint && pnpm -w typecheck && pnpm -w test` and fix failures without loosening strict mode or lint rules. If eslint complains about drizzle.config.ts or the generated drizzle folder, note it is outside `src` and lint runs on `src` only.
Work autonomously through every step in this one turn: create and edit files, run the commands, fix failures. Do not stop to announce what you will do next; end your turn only when all three commands pass, or when you hit a blocker you cannot resolve (then say exactly what blocked you).
Reply with the list of files changed and the final output of the three commands.
