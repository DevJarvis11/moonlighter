Fix exactly these two ESLint errors, in test files only, without changing what the tests check. Run `pnpm --filter @moonlighter/crew lint` if your sandbox allows.

/home/ankith/nightshift/moonlighter/apps/crew/src/night.test.ts
  122:12  error  This assertion is unnecessary since the receiver accepts the original type of the expression  @typescript-eslint/no-unnecessary-type-assertion
/home/ankith/nightshift/moonlighter/apps/crew/src/workflows/fix-issue.test.ts
  388:9  error  Async method 'addLabels' has no 'await' expression  @typescript-eslint/require-await
✖ 2 problems (2 errors, 0 warnings)
  1 error and 0 warnings potentially fixable with the `--fix` option.

For require-await on an async fake method with no await, drop async and return Promise.resolve() instead. For the unnecessary type assertion, remove the assertion.
