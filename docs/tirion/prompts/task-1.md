Implement Task 1 of docs/superpowers/plans/2026-12-18-phase-1-fix-loop.md exactly.
Read "Global Constraints" and "Review Focus" first; they apply to this task.
Follow the steps in order: write the failing test, run it and see it fail, implement, run it and see it pass.
Use exactly the file paths, names and signatures in the task's Interfaces block.
Do not modify files outside the task's Files list. Do not commit. Do not add dependencies beyond those the task names.
Commands you may run: pnpm install, pnpm -w test, pnpm -w lint, pnpm -w typecheck, pnpm --filter <pkg> test, docker compose up -d db.
Work autonomously through every step in this one turn: create the files with your edit tools, run the commands, and fix failures. Do not stop to announce what you will do next, and do not end your turn until Step 4's commands pass, or until you hit a blocker you cannot resolve (then say exactly what blocked you).
When done, reply with the list of files changed and the final test output.

.env.example already exists (written by Claude Code); do not create or edit it, and do not touch any .env* file.
Task 1 dependency allowance: typescript, turbo, vitest, eslint, typescript-eslint, @eslint/js, @types/node (all as root devDependencies). The installed pnpm is 12.15.0 and node is v26.8.1.
