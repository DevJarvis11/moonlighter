Rule: python:S8786
File: src/streamlink/webbrowser/cdp/client.py
Line: 26
Message: Simplify this regular expression to reduce its runtime, as it has super-linear performance due to backtracking.

Playbook:
Rewrite only the flagged regular expression so it cannot backtrack super-linearly while matching exactly the same strings as before. Typical fix: replace overlapping or nested quantifiers (for example `.*?X.*?`, `\s*.*`, `(.+)+`) with a negated character class such as `[^"]*` or `[^/]+`. Keep the flags, every group and its number or name unchanged. Do not use possessive quantifiers or atomic groups: they need Python 3.11 and this project supports 3.10. Change nothing else.

Make the smallest change that resolves this specific issue without changing behavior.
Do not add suppression comments (NOSONAR, noqa, type: ignore).

To check your change, run only the related tests: uv run --frozen --group test pytest -q -p no:cacheprovider <the test file for this module, e.g. tests/streamlink/webbrowser/cdp/test_client.py when the file is src/streamlink/webbrowser/cdp/client.py>. The environment is already installed; do not install anything.
Max files to change: 3

If this issue cannot be fixed without changing behavior, make no change and explain why in one sentence.