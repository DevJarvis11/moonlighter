SonarQube rule typescript:S6959 ("Add an initial value to this reduce() call") fails the quality gate at apps/crew/src/dashboard/state.ts line 327:

      cp = atMaxSuperstep.reduce((best, curr) =>
        curr.completedNodeIds.length > best.completedNodeIds.length ? curr : best
      );

Give this reduce() an explicit initial value, atMaxSuperstep[0], keeping the same result (the checkpoint with the most completedNodeIds among those at the highest superstep; on a tie the first one wins). Change nothing else. Run: pnpm --filter @moonlighter/crew exec vitest run src/dashboard/state.test.ts --maxWorkers=2 --minWorkers=1, then pnpm -w lint and pnpm -w typecheck.
Do not touch .env files, lockfiles, CI config, or any other file.
