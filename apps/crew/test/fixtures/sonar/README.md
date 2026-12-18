# SonarQube API fixtures (recorded 2026-12-18)

- `issues-page1.json`, `issues-page-last.json`, `gate-none.json`, `prs-empty.json`, `measures-debt.json`: live responses for `DevJarvis11_streamlink` (ps=3; 97 issues over 33 pages).
- `prs-analyzed.json`, `gate-pr-ok.json`: live responses from the public project `SonarSource_ci-github-actions` (PRs 401 and 409), used for their response shape.
- `gate-pr-error.json`: DERIVED from `gate-pr-ok.json` by setting `status` and the first condition to `ERROR`. No live ERROR example was available.
