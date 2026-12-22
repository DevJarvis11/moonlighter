# Tirion build ledger

Every application file in this repository was written by Tirion running headless:

```
tirion --prompt @<prompt>.md --cd <repo> --format result-json \
  --prompt-permission-mode fail-on-ask --access workspace --timeout <s>
```

Model: GLM 5 (`zai.glm-5`) on Amazon Bedrock through the Mantle endpoint. Claude Code wrote each prompt, then checked Tirion's change with lint, typecheck, the full test suite and live runs, and wrote the next prompt from what failed. Prompts are in [`prompts/`](prompts/). Tirion reports `incomplete` or `failed` when it stops before its own final check passes (often because its sandbox has no network or database); Claude Code then ran that check outside the sandbox and sent the exact errors back.

**86 runs, $161.69 of model spend by Tirion's own local cost estimate** (token counts reported by the provider, priced at the configured GLM 5 rates; the AWS bill is the authoritative figure).

| Run | Outcome | Time | Tool calls | Input tokens | Output tokens | Cost |
|---|---|---|---|---|---|---|
| `task-1` | failed | 2m 55s | 23 | 151,313 | 2,440 | $0.19 |
| `task-1b` | completed | 27s | 9 | 82,851 | 1,226 | $0.10 |
| `task-2` | failed | 1m 38s | 25 | 633,203 | 6,906 | $0.79 |
| `task-2b` | completed | 1m 50s | 32 | 732,668 | 6,056 | $0.90 |
| `task-2c` | completed | 30s | 12 | 170,706 | 1,699 | $0.21 |
| `task-3` | failed | 1m 04s | 16 | 351,955 | 4,119 | $0.44 |
| `task-3b` | failed | 1m 25s | 20 | 356,008 | 5,822 | $0.45 |
| `task-3c` | completed | 38s | 12 | 137,505 | 2,061 | $0.17 |
| `task-4` | completed | 3m 24s | 37 | 1,362,585 | 14,812 | $1.69 |
| `task-4b` | completed | 1m 48s | 18 | 460,997 | 8,576 | $0.59 |
| `task-5` | failed | 1m 54s | 20 | 483,477 | 11,146 | $0.62 |
| `task-5b` | completed | 2m 39s | 38 | 1,290,094 | 10,220 | $1.59 |
| `task-5c` | completed | 1m 44s | 21 | 536,039 | 9,712 | $0.68 |
| `task-6` | failed | 2m 43s | 29 | 788,693 | 12,067 | $0.99 |
| `task-6b` | failed | 2m 02s | 41 | 1,218,465 | 6,983 | $1.49 |
| `task-6c` | completed | 8s | 5 | 73,832 | 401 | $0.09 |
| `task-6d` | completed | 48s | 12 | 247,042 | 3,934 | $0.31 |
| `task-7-8` | failed | 4m 27s | 46 | 1,786,015 | 23,459 | $2.23 |
| `task-7-8b` | completed | 3m 09s | 56 | 1,535,985 | 11,756 | $1.89 |
| `task-8c` | completed | 12s | 3 | 43,029 | 292 | $0.05 |
| `task-9` | failed | 12m 31s | 43 | 1,320,369 | 6,784 | $1.61 |
| `task-9b` | completed | 48s | 15 | 379,204 | 2,069 | $0.46 |
| `task-8-9c` | completed | 49s | 9 | 150,520 | 3,246 | $0.19 |
| `task-5d` | completed | 38s | 11 | 241,573 | 1,824 | $0.30 |
| `task-10a` | failed | 11m 10s | 116 | 8,994,598 | 42,923 | $10.96 |
| `task-10b` | failed | 11m 56s | 91 | 3,633,435 | 37,670 | $4.50 |
| `task-10c` | failed | 3m 59s | 35 | 1,190,954 | 15,596 | $1.49 |
| `task-10d` | failed | 55s | 14 | 280,753 | 2,815 | $0.35 |
| `task-10e` | failed | 57s | 13 | 230,167 | 3,061 | $0.29 |
| `task-11` | completed | 15m 21s | 138 | 9,943,152 | 61,870 | $12.17 |
| `task-p2a` | failed | 13m 32s | 141 | 10,609,862 | 53,840 | $12.94 |
| `task-p2a-fix` | completed | 3m 21s | 44 | 1,585,021 | 9,118 | $1.94 |
| `task-p2a-wire` | failed | 4m 13s | 55 | 2,203,479 | 12,872 | $2.69 |
| `task-p2b` | failed | 5m 16s | 93 | 3,837,808 | 19,838 | $4.68 |
| `task-trial-fix1` | failed | 4m 28s | 72 | 2,767,999 | 12,580 | $3.37 |
| `task-p2b-finish` | incomplete | 1m 38s | 34 | 898,636 | 3,972 | $1.09 |
| `task-p2b-fix2` | failed | 2m 24s | 36 | 1,119,900 | 8,524 | $1.38 |
| `task-trial-fix2` | incomplete | 4m 05s | 35 | 1,380,978 | 10,703 | $1.70 |
| `task-omega-spend` | completed | 4m 48s | 41 | 2,497,076 | 16,180 | $3.06 |
| `task-demo-fix3` | completed | 3m 13s | 46 | 2,127,575 | 12,476 | $2.60 |
| `task-demo-fix4` | incomplete | 1m 25s | 26 | 587,806 | 5,011 | $0.72 |
| `task-demo-fix5` | incomplete | 57s | 19 | 371,445 | 3,619 | $0.46 |
| `task-demo-fix6` | completed | 2m 16s | 49 | 1,516,980 | 6,897 | $1.85 |
| `task-until-empty` | completed | 1m 51s | 17 | 646,969 | 4,861 | $0.80 |
| `task-night-id` | completed | 38s | 12 | 207,192 | 2,580 | $0.26 |
| `task-night-id2` | completed | 14s | 3 | 40,630 | 330 | $0.05 |
| `task-p2c` | failed | 4m 29s | 49 | 1,806,909 | 21,061 | $2.25 |
| `task-report-data` | incomplete | 2m 36s | 32 | 1,007,498 | 6,312 | $1.23 |
| `task-render-lint` | incomplete | 25s | 4 | 66,742 | 758 | $0.08 |
| `task-editor-real` | incomplete | 7m 36s | 106 | 5,433,979 | 19,126 | $6.59 |
| `task-gate-fix` | completed | 5m 23s | 45 | 1,913,818 | 22,154 | $2.38 |
| `task-report-outcomes` | incomplete | 3m 44s | 26 | 1,308,271 | 16,794 | $1.63 |
| `task-dashboard` | completed | 15m 26s | 92 | 4,270,577 | 23,526 | $5.21 |
| `task-demo-url` | completed | 8m 50s | 38 | 1,336,240 | 8,364 | $1.64 |
| `task-dash-async` | incomplete | 14m 54s | 34 | 892,900 | 5,840 | $1.09 |
| `task-dash-data` | completed | 8m 55s | 60 | 2,951,447 | 13,242 | $3.59 |
| `task-log-clarity` | completed | 6m 36s | 28 | 503,539 | 4,754 | $0.62 |
| `task-verify-run` | failed | 1m 43s | 24 | 488,042 | 8,818 | $0.62 |
| `task-approval-only` | failed | 12m 51s | 46 | 3,394,106 | 21,183 | $4.15 |
| `task-approval-fixtures` | incomplete | 4m 13s | 32 | 917,467 | 5,822 | $1.12 |
| `task-lint-tests` | completed | 47s | 16 | 326,768 | 1,921 | $0.40 |
| `dash2-c-explainer` | completed | 3m 48s | 37 | 1,062,553 | 15,433 | $1.33 |
| `dash2-c-fix` | completed | 2m 06s | 47 | 1,547,017 | 8,878 | $1.89 |
| `dash2-c-fix2` | completed | 1m 05s | 15 | 406,729 | 4,730 | $0.51 |
| `dash2-a-control` | cancelled | 14m 02s | 66 | 3,865,872 | 29,131 | $4.75 |
| `dash2-c-fix3` | completed | 49s | 14 | 412,825 | 2,618 | $0.51 |
| `dash2-a-fix` | incomplete | 13m 05s | 83 | 4,100,422 | 14,321 | $4.98 |
| `dash2-d-logs` | completed | 11m 58s | 124 | 9,132,877 | 31,068 | $11.08 |
| `dash2-b-page` | failed | 3m 12s | 21 | 750,398 | 20,333 | $0.98 |
| `dash2-f-page-fix` | failed | 1m 14s | 33 | 638,551 | 4,807 | $0.78 |
| `dash2-e-error` | incomplete | 10m 00s | 22 | 716,774 | 5,757 | $0.88 |
| `dash2-f2` (rerun; its prompt file was not kept) | failed | 1m 07s | 31 | 812,244 | 4,067 | $0.99 |
| `dash2-g` | completed | 10m 16s | 53 | 1,510,694 | 5,235 | $1.83 |
| `dash2-h` | completed | 1m 04s | 23 | 383,301 | 3,055 | $0.47 |
| `dash2-i` | completed | 28s | 10 | 136,049 | 1,519 | $0.17 |
| `dash2-j` | completed | 6m 48s | 31 | 988,905 | 4,937 | $1.21 |
| `dash2-k` | failed | 1m 04s | 24 | 423,397 | 4,031 | $0.52 |
| `dash2-l` | completed | 7m 57s | 51 | 2,374,338 | 15,444 | $2.91 |
| `dash2-m` | completed | 1m 19s | 27 | 585,200 | 5,270 | $0.72 |
| `dash2-n` | completed | 34s | 15 | 192,645 | 2,638 | $0.24 |
| `night2-pace-hold` | failed | 4m 58s | 48 | 2,199,976 | 12,552 | $2.69 |
| `report-polish` | completed | 1m 23s | 10 | 302,783 | 4,953 | $0.38 |
| `editor-counts` | failed | 1m 04s | 13 | 274,131 | 4,395 | $0.35 |
| `dash-step-fix` | completed | 1m 50s | 25 | 700,350 | 8,696 | $0.87 |
| `dash-awaiting-label` | completed | 11m 17s | 20 | 490,606 | 4,190 | $0.60 |
| `gate-reduce-init` | completed | 21s | 4 | 54,650 | 487 | $0.07 |
