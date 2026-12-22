Rule: python:S1845
File: src/streamlink/plugins/ustreamtv.py
Line: 160
Message: Rename field "app_version" to prevent any misunderstanding/clash with field "APP_VERSION" defined on line 75

Playbook:
Rename only the clashing method or instance attribute (not the constant), prefixing it with an underscore, and update every use in the same file. Never rename function or constructor parameters or anything callers outside this file can use; if the name is public API, make no change.

Make the smallest change that resolves this specific issue without changing behavior.
Do not add suppression comments (NOSONAR, noqa, type: ignore).

To check your change, run only the related tests: uv run --frozen --group test pytest -q -p no:cacheprovider <the test file for this module, e.g. tests/plugins/test_ustreamtv.py when the file is src/streamlink/plugins/ustreamtv.py>. The environment is already installed; do not install anything.
Max files to change: 3

If this issue cannot be fixed without changing behavior, make no change and explain why in one sentence.