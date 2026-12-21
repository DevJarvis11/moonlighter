Rule: python:S4790
File: src/streamlink/plugins/vinhlongtv.py
Line: 37
Message: Make sure that hashing data is safe here.

Playbook:
Keep the same algorithm. Add `usedforsecurity=False` to the hashlib call (e.g. `hashlib.md5(data, usedforsecurity=False)`). Never switch algorithms: the remote side expects the same digest.

Make the smallest change that resolves this specific issue without changing behavior.
Do not add suppression comments (NOSONAR, noqa, type: ignore).

Test command: uv run --frozen pytest -q -p no:cacheprovider
Max files to change: 3

If this issue cannot be fixed without changing behavior, make no change and explain why in one sentence.