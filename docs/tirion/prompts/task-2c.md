Small review fix for Task 2 (docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md). Only edit apps/crew/src/core/logger.ts and apps/crew/src/core/logger.test.ts. Do NOT run pnpm install/add, network commands, or inline-code commands (node -e, python -c), and do not read node_modules.

Why: the run log in runs/<nightId>.jsonl is evidence for the hackathon's kill -9 test. Lines buffered by an async destination are lost when the process is SIGKILLed.
1. logger.ts: create the file destination with `pino.destination({ dest: logPath, sync: true, mkdir: true })` and drop the manual existsSync/mkdirSync block. Keep everything else (multistream to stdout + file, the redact paths, censor "[Redacted]").
2. logger.test.ts: with sync writes, remove every `setTimeout` wait and every `logger.flush()` call; read the file right after logging. Keep all existing assertions.

Then run `pnpm -w lint && pnpm -w typecheck && pnpm -w test` and fix failures without loosening strict mode or lint rules. Work autonomously in this one turn; end only when all three pass or you hit a blocker you cannot resolve (then name it). Reply with the final output of the three commands.
