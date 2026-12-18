import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { checkDiff, runTests } from "./guards.js";
import type { Diff, Limits } from "./guards.js";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function makeDiff(overrides: Partial<Diff>): Diff {
  return {
    files: ["src/main.py"],
    added: 1,
    removed: 0,
    patch: "",
    ...overrides,
  };
}

function makeLimits(): Limits {
  return {
    maxFilesPerPr: 3,
    maxLinesPerPr: 40,
    forbiddenPaths: [".github/**", "**/*.lock", "uv.lock"],
  };
}

describe("checkDiff", () => {
  it("accepts a one-line fix in the target file", () => {
    const diff = makeDiff({
      files: ["src/main.py"],
      added: 1,
      removed: 0,
      patch: "+test",
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(true);
    expect(result.reasons).toHaveLength(0);
  });

  it("rejects empty diff", () => {
    const diff = makeDiff({
      files: [],
      added: 0,
      removed: 0,
      patch: "",
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("empty diff");
  });

  it("rejects too many files", () => {
    const diff = makeDiff({
      files: ["src/a.py", "src/b.py", "src/c.py", "src/d.py"],
      added: 1,
      removed: 0,
      patch: "+test",
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("too many files");
  });

  it("rejects too many lines", () => {
    const diff = makeDiff({
      files: ["src/main.py"],
      added: 30,
      removed: 20, // Total = 50 > 40
      patch: "+test",
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("too many lines");
  });

  it("rejects forbidden path", () => {
    const diff = makeDiff({
      files: ["src/main.py", ".github/workflows/ci.yml"],
      added: 1,
      removed: 0,
      patch: "+test",
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("forbidden path: .github/workflows/ci.yml");
  });

  it("rejects suppression comment added (NOSONAR)", () => {
    const diff = makeDiff({
      files: ["src/main.py"],
      added: 1,
      removed: 0,
      patch: `--- a/src/main.py
+++ b/src/main.py
@@ -1,1 +1,1 @@
-old line
+new line  # NOSONAR
`,
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("suppression comment added");
  });

  it("rejects suppression comment added (noqa)", () => {
    const diff = makeDiff({
      files: ["src/main.py"],
      added: 1,
      removed: 0,
      patch: `--- a/src/main.py
+++ b/src/main.py
@@ -1,1 +1,1 @@
-old line
+new line  # noqa
`,
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("suppression comment added");
  });

  it("rejects suppression comment added (type: ignore)", () => {
    const diff = makeDiff({
      files: ["src/main.py"],
      added: 1,
      removed: 0,
      patch: `--- a/src/main.py
+++ b/src/main.py
@@ -1,1 +1,1 @@
-old line
+new line  # type: ignore
`,
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("suppression comment added");
  });

  it("does not flag NOSONAR in removed lines", () => {
    const diff = makeDiff({
      files: ["src/main.py"],
      added: 1,
      removed: 1,
      patch: `--- a/src/main.py
+++ b/src/main.py
@@ -1,1 +1,1 @@
-old line  # NOSONAR
+new line
`,
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(true);
    expect(result.reasons).toHaveLength(0);
  });

  it("does not flag NOSONAR in context lines", () => {
    const diff = makeDiff({
      files: ["src/main.py"],
      added: 1,
      removed: 0,
      patch: `--- a/src/main.py
+++ b/src/main.py
@@ -1,1 +1,2 @@
 context line  # NOSONAR
+new line
`,
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(true);
    expect(result.reasons).toHaveLength(0);
  });

  it("rejects when target file not changed", () => {
    const diff = makeDiff({
      files: ["src/other.py"],
      added: 1,
      removed: 0,
      patch: "+test",
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("target file not changed");
  });

  it("collects ALL applicable reasons", () => {
    const diff = makeDiff({
      files: ["src/a.py", "src/b.py", "src/c.py", "src/d.py", ".github/test.yml"],
      added: 50,
      removed: 30, // Total = 80 lines, too many
      patch: `--- a/src/main.py
+++ b/src/main.py
@@ -1,1 +1,1 @@
-old line
+new line  # NOSONAR
`,
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("too many files");
    expect(result.reasons).toContain("too many lines");
    expect(result.reasons).toContain("forbidden path: .github/test.yml");
    expect(result.reasons).toContain("suppression comment added");
    expect(result.reasons).toContain("target file not changed");
  });

  it("rejects yield removed (real example)", () => {
    const diff = makeDiff({
      files: ["src/main.py"],
      added: 0,
      removed: 2,
      patch: `--- a/src/main.py
+++ b/src/main.py
@@ -1,2 +1,0 @@
-        # noinspection PyUnreachableCode,PyTypeChecker
-        yield  # type: ignore[ty:invalid-yield]
`,
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("yield removed");
  });

  it("does not reject when yield count unchanged (yield replaced with yield from)", () => {
    const diff = makeDiff({
      files: ["src/main.py"],
      added: 1,
      removed: 2,
      patch: `--- a/src/main.py
+++ b/src/main.py
@@ -1,2 +1,1 @@
-        return
-        yield
+        yield from ()
`,
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(true);
    expect(result.reasons).toHaveLength(0);
  });

  it("does not reject yield in removed comment", () => {
    const diff = makeDiff({
      files: ["src/main.py"],
      added: 0,
      removed: 1,
      patch: `--- a/src/main.py
+++ b/src/main.py
@@ -1,1 +1,0 @@
-        # this mentions yield
`,
    });

    const result = checkDiff(diff, {
      targetFile: "src/main.py",
      limits: makeLimits(),
    });

    expect(result.ok).toBe(true);
    expect(result.reasons).toHaveLength(0);
  });
});

// Use apps/crew/.test-tmp/ directory (gitignored) for test temp dirs
const TEST_ROOT = fileURLToPath(new URL("../../.test-tmp/", import.meta.url));

describe("runTests", () => {
  let tempDir: string;

  beforeEach(async () => {
    await mkdir(TEST_ROOT, { recursive: true });
    tempDir = await mkdtemp(join(TEST_ROOT, "guards-"));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("passes with git --version", async () => {
    const result = await runTests(tempDir, ["git", "--version"], 10000);

    expect(result.passed).toBe(true);
    expect(result.tail).toMatch(/git version/i);
  });

  it("fails with git no-such-subcommand", async () => {
    const result = await runTests(tempDir, ["git", "no-such-subcommand"], 10000);

    expect(result.passed).toBe(false);
    expect(result.tail).toMatch(/git: 'no-such-subcommand' is not a git command/i);
  });

  it("returns last 40 lines of output", async () => {
    // Create a simple test file that outputs 50 lines
    const testFile = join(tempDir, "test.sh");
    const lines = Array.from({ length: 50 }, (_, i) => `Line ${String(i + 1)}`);
    await writeFile(
      testFile,
      `#!/bin/bash
${lines.map((l) => `echo "${l}"`).join("\n")}
exit 0
`,
      { mode: 0o755 }
    );

    const result = await runTests(tempDir, ["bash", testFile], 10000);

    expect(result.passed).toBe(true);
    // Should be the last 40 lines (lines 11-50)
    const tailLines = result.tail.split("\n").filter((l) => l.trim());
    expect(tailLines.length).toBe(40);
    expect(tailLines[0]).toBe("Line 11");
    expect(tailLines[39]).toBe("Line 50");
  });
});
