Rule: python:S4790
File: src/streamlink/plugins/twitcasting.py
Line: 123
Message: Make sure that hashing data is safe here.

Playbook:
Keep the same algorithm. Add `usedforsecurity=False` to the hashlib call (e.g. `hashlib.md5(data, usedforsecurity=False)`). Never switch algorithms: the remote side expects the same digest.

Make the smallest change that resolves this specific issue without changing behavior.
Do not add suppression comments (NOSONAR, noqa, type: ignore).

To check your change, run only the related tests: uv run --frozen --group test pytest -q -p no:cacheprovider <the test file for this module, e.g. tests/plugins/test_twitcasting.py when the file is src/streamlink/plugins/twitcasting.py>. The environment is already installed; do not install anything.
Max files to change: 3

If this issue cannot be fixed without changing behavior, make no change and explain why in one sentence.