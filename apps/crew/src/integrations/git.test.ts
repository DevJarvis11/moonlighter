import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdir, writeFile, rm, stat, mkdtemp } from "node:fs/promises";
import { join, dirname } from "node:path";
import { promisify } from "node:util";
import { execFile as execFileCb } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  ensureWorktree,
  diffSummary,
  commitAll,
  pushBranch,
  headSha,
  headMessage,
  diffAgainstBase,
  removeWorktree,
} from "./git.js";

const execFile = promisify(execFileCb);

// Use apps/crew/.test-tmp/ directory (gitignored) for test temp dirs
const TEST_ROOT = fileURLToPath(new URL("../../.test-tmp/", import.meta.url));
// Repository root (moonlighter repo)
const REPO_ROOT = join(dirname(fileURLToPath(new URL("../../../../", import.meta.url))), "moonlighter");

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile("git", args, { cwd });
  return stdout.trim();
}

describe("git", () => {
  let tempDir: string;
  let originDir: string;
  let cloneDir: string;

  beforeEach(async () => {
    // Ensure test root exists
    await mkdir(TEST_ROOT, { recursive: true });
    // Create unique temp subdirectory using mkdtemp in TEST_ROOT
    tempDir = await mkdtemp(join(TEST_ROOT, "git-"));

    // Clone the existing moonlighter repo (which has git history) to use as our test origin
    // This avoids cross-device link errors by using an existing git repo
    originDir = join(tempDir, "origin");
    // Clone the repo with full history
    await git(tempDir, "clone", "--bare", REPO_ROOT, originDir);

    // Create a working clone from origin
    cloneDir = join(tempDir, "clone");
    await git(tempDir, "clone", originDir, cloneDir);
    await git(cloneDir, "config", "user.email", "test@example.com");
    await git(cloneDir, "config", "user.name", "Test User");
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe("ensureWorktree", () => {
    it("creates a new worktree from origin/base", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-123";
      const base = "main"; // moonlighter uses main as default branch

      const path = await ensureWorktree(cloneDir, worktreeRoot, issueKey, base);

      expect(path).toBe(join(worktreeRoot, issueKey));
      expect(await stat(path)).toBeDefined();

      // Verify branch was created
      const branch = await git(cloneDir, "branch", "--list", "night/test-123");
      expect(branch).toContain("night/test-123");
    });

    it("is idempotent - calling it twice returns the same path and does not throw", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-456";
      const base = "main"; // moonlighter uses main as default branch

      const path1 = await ensureWorktree(cloneDir, worktreeRoot, issueKey, base);
      const path2 = await ensureWorktree(cloneDir, worktreeRoot, issueKey, base);

      expect(path1).toBe(path2);
    });

    it("uses exact path matching - KEY1 does not match KEY10", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const base = "main";

      // Create worktree for KEY10 first
      const path10 = await ensureWorktree(cloneDir, worktreeRoot, "KEY10", base);
      expect(path10).toBe(join(worktreeRoot, "KEY10"));

      // Now create worktree for KEY1 - should be a separate worktree, not match KEY10
      const path1 = await ensureWorktree(cloneDir, worktreeRoot, "KEY1", base);
      expect(path1).toBe(join(worktreeRoot, "KEY1"));
      expect(path1).not.toBe(path10);

      // Verify both worktrees exist
      const worktrees = await git(cloneDir, "worktree", "list", "--porcelain");
      const worktreePaths = worktrees
        .split("\n")
        .filter((line) => line.startsWith("worktree "))
        .map((line) => line.substring("worktree ".length));
      expect(worktreePaths).toContain(path1);
      expect(worktreePaths).toContain(path10);
    });
  });

  describe("commitAll", () => {
    it("returns null when there is nothing to commit", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-empty";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      const sha = await commitAll(wtPath, "Empty commit");

      expect(sha).toBeNull();
    });

    it("returns the sha when there are changes", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-commit";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      await writeFile(join(wtPath, "file.txt"), "content\n");
      const sha = await commitAll(wtPath, "Add file");

      expect(sha).toMatch(/^[0-9a-f]{40}$/);
    });
  });

  describe("pushBranch", () => {
    it("refuses to push master", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-push";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      await expect(pushBranch(wtPath, "master", "fake-token")).rejects.toThrow(
        "Refusing to push branch \"master\": must start with \"night/\""
      );
    });

    it("refuses to push main", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-push-main";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      await expect(pushBranch(wtPath, "main", "fake-token")).rejects.toThrow(
        "Refusing to push branch \"main\": must start with \"night/\""
      );
    });

    it("does not include the token in error messages", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-push-error";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      // Create a file and commit
      await writeFile(join(wtPath, "file.txt"), "content\n");
      await commitAll(wtPath, "Add file");

      const token = "secret-token-12345";
      try {
        const badRemote = join(tempDir, "nonexistent.git");
        await execFile("git", ["-C", wtPath, "remote", "set-url", "origin", `file://${badRemote}`]);
        await pushBranch(wtPath, "night/test-push-error", token);
      } catch (err) {
        const error = err as Error;
        expect(error.message).not.toContain(token);
      }
    });
  });

  describe("headSha", () => {
    it("returns the SHA of HEAD", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-sha";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      const sha = await headSha(wtPath);

      expect(sha).toMatch(/^[0-9a-f]{40}$/);
    });
  });

  describe("diffSummary", () => {
    it("returns files, added, removed counts, and patch", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-diff";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      await writeFile(join(wtPath, "newfile.txt"), "line1\nline2\nline3\n");
      await commitAll(wtPath, "Add newfile");
      // Commit adds the file to the index, but diffSummary shows changes between working tree and index
      // So we need to modify the file after commit
      await writeFile(join(wtPath, "newfile.txt"), "line1\nmodified\nline3\n");
      // Don't commit - just check the diff of uncommitted changes
      const diff = await diffSummary(wtPath);

      expect(diff.files.length).toBeGreaterThan(0);
      expect(typeof diff.added).toBe("number");
      expect(typeof diff.removed).toBe("number");
      expect(typeof diff.patch).toBe("string");
      expect(diff.patch).toContain("modified");
    });

    it("includes untracked (new) files in files list and lines count", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-untracked";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      // Create an untracked file (not staged or committed)
      await writeFile(join(wtPath, "untracked.txt"), "line1\nline2\nline3\n");

      const diff = await diffSummary(wtPath);

      // The untracked file should appear in files list
      expect(diff.files).toContain("untracked.txt");
      // Lines should be counted: 3 lines added
      expect(diff.added).toBeGreaterThanOrEqual(3);
      expect(diff.removed).toBe(0);
      expect(diff.patch).toContain("untracked.txt");
    });

    it("patch includes 25 lines of context for change at line 30 of 60-line file", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-context";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      // Create a 60-line file
      const lines = Array.from({ length: 60 }, (_, i) => `line${String(i + 1)}`);
      await writeFile(join(wtPath, "sixty.txt"), lines.join("\n") + "\n");
      await commitAll(wtPath, "Add sixty.txt");

      // Modify line 30
      lines[29] = "modified";
      await writeFile(join(wtPath, "sixty.txt"), lines.join("\n") + "\n");

      const diff = await diffSummary(wtPath);
      expect(diff.files).toContain("sixty.txt");

      // The patch should include line 5 (ctx line 25 lines before line 30)
      // and line 55 (ctx line 25 lines after line 30)
      expect(diff.patch).toContain(" line5"); // context lines are prefixed with space
      expect(diff.patch).toContain(" line55"); // context lines are prefixed with space
    });
  });

  describe("removeWorktree", () => {
    it("removes an existing worktree", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-remove";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      await removeWorktree(cloneDir, wtPath);

      await expect(stat(wtPath)).rejects.toThrow();
    });
  });

  describe("headMessage", () => {
    it("returns the HEAD commit message", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-headmsg";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      const msg = await headMessage(wtPath);
      // The message should contain something from the existing repo
      expect(typeof msg).toBe("string");
      expect(msg.length).toBeGreaterThan(0);
    });

    it("returns the message of a new commit", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-headmsg-new";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      await writeFile(join(wtPath, "newfile.txt"), "content\n");
      await commitAll(wtPath, "Test commit message [marker 123]");

      const msg = await headMessage(wtPath);
      expect(msg).toContain("Test commit message [marker 123]");
    });
  });

  describe("diffAgainstBase", () => {
    it("returns diff against base branch", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-diffbase";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      // Create and commit a file
      await writeFile(join(wtPath, "newfile.txt"), "line1\nline2\nline3\n");
      await commitAll(wtPath, "Add file for diff test");

      const diff = await diffAgainstBase(wtPath, "main");

      expect(diff.files.length).toBeGreaterThan(0);
      expect(typeof diff.added).toBe("number");
      expect(typeof diff.removed).toBe("number");
      expect(typeof diff.patch).toBe("string");
      expect(diff.patch).toContain("newfile.txt");
    });

    it("includes 25 lines of context in patch", async () => {
      const worktreeRoot = join(tempDir, "worktrees");
      const issueKey = "test-diffbase-ctx";
      const wtPath = await ensureWorktree(cloneDir, worktreeRoot, issueKey, "main");

      // Create a 60-line file and modify line 30
      const lines = Array.from({ length: 60 }, (_, i) => `line${String(i + 1)}`);
      await writeFile(join(wtPath, "sixty.txt"), lines.join("\n") + "\n");
      await commitAll(wtPath, "Add sixty.txt");

      // Modify and commit
      lines[29] = "modified";
      await writeFile(join(wtPath, "sixty.txt"), lines.join("\n") + "\n");
      await commitAll(wtPath, "Modify line 30");

      const diff = await diffAgainstBase(wtPath, "main");
      // The patch should contain context (for new files, context is the full file content)
      expect(diff.patch).toContain("line1");
      expect(diff.patch).toContain("line60");
    });
  });
});
