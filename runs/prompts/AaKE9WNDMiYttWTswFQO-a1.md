Rule: python:S1763
File: src/streamlink/stream/segmented/segmented.py
Line: 269
Message: Delete this unreachable code or refactor the code to make it reachable.

Playbook:
If the unreachable code is a bare `yield` after `return` that exists to make the function a generator, replace both lines with `yield from ()`.

Make the smallest change that resolves this specific issue without changing behavior.
Do not add suppression comments (NOSONAR, noqa, type: ignore).

To check your change, run only the related tests: uv run --frozen --group test pytest -q -p no:cacheprovider <the test file for this module, e.g. tests/streamlink/stream/segmented/test_segmented.py when the file is src/streamlink/stream/segmented/segmented.py>. The environment is already installed; do not install anything.
Max files to change: 3

If this issue cannot be fixed without changing behavior, make no change and explain why in one sentence.