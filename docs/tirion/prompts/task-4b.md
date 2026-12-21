Review fixes for Task 4 (SonarQube client) of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md. Edit only apps/crew/src/integrations/http.ts, sonar.ts and sonar.test.ts (add http.test.ts if useful). Do NOT run pnpm install/add, docker, network or inline-code commands (node -e, python -c), and do not read node_modules. Do not commit.

http.ts:
1. `sharedAgent` is never used. Make the default `fetchImpl` undici's own `fetch` (import { fetch as undiciFetch, Agent } from "undici") and pass `dispatcher: sharedAgent` in the request init. Tests keep injecting their own fetchImpl; type the parameter so both undici's fetch and a test fake fit (a minimal `FetchLike` type: `(url: string, init: { method: string; headers: Record<string,string>; signal: AbortSignal; dispatcher?: unknown }) => Promise<{ ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> }>` is fine).
2. Every request gets a timeout: `signal: AbortSignal.timeout(30_000)` (a hung request must never stall a night). Remove `signal: undefined`.
3. Simplify HttpError: `super(\`HTTP ${status}: ${body.slice(0, 500)}\`)` with readonly `status` and `body`; no message reassignment.

sonar.ts:
4. searchIssues: stop when a page returns zero issues, as well as when all.length >= total (prevents an endless loop; SonarQube caps results). Add a test for an empty page with a larger total.
5. parseEffort: SonarQube effort strings combine units, e.g. "20min", "1h", "1h30min", "2d" (1d = 8h = 480 min). Sum all `(\d+)(d|h|min)` parts. Test "1h30min" -> 90 and "1d" -> 480.
6. issueStatus: `api/issues/search?issues=<key>` also returns closed issues, so an empty result means the key is wrong: THROW `new Error(\`SonarQube issue not found: ${key}\`)`, never return "CLOSED". Update the test accordingly.
7. gateStatus: `projectStatus.conditions` is absent when status is NONE: use `conditions ?? []`. Add a test using fixture gate-none.json.

Then run `pnpm -w lint && pnpm -w typecheck && pnpm --filter @moonlighter/crew test` and fix failures without loosening strict mode or lint rules. Work autonomously in this one turn; do not stop to announce next steps; end your turn only when all three pass or you hit a blocker you cannot resolve (then name it). Reply with the files changed and the final output of the three commands.
