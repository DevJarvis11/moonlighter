Rule: python:S1845
File: src/streamlink/plugins/goodgame.py
Line: 57
Message: Rename method "_api_stream" to prevent any misunderstanding/clash with field "_API_STREAM" defined on line 38

Playbook:
Rename the method (not the constant) and update every call site in the same file.

Make the smallest change that resolves this specific issue without changing behavior.
Do not add suppression comments (NOSONAR, noqa, type: ignore).

Test command: uv run --frozen pytest -q -p no:cacheprovider
Max files to change: 3

If this issue cannot be fixed without changing behavior, make no change and explain why in one sentence.