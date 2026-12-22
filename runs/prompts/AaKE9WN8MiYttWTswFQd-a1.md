Rule: python:S5863
File: tests/utils/test_args.py
Line: 215
Message: Replace this assertion to not have the same actual and expected expression.

Playbook:
Bind each side to its own variable first; do not change the values being compared.

Make the smallest change that resolves this specific issue without changing behavior.
Do not add suppression comments (NOSONAR, noqa, type: ignore).

To check your change, run only the related tests: uv run --frozen --group test pytest -q -p no:cacheprovider <the test file for this module, e.g. tests/utils/test_args.py when the file is tests/utils/test_args.py>. The environment is already installed; do not install anything.
Max files to change: 3

If this issue cannot be fixed without changing behavior, make no change and explain why in one sentence.