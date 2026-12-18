import { promisify } from "node:util";
import { execFile as execFileCb } from "node:child_process";
import { matchesGlob } from "node:path";

const execFile = promisify(execFileCb);

export interface Diff {
  files: string[];
  added: number;
  removed: number;
  patch: string;
}

export interface Limits {
  maxFilesPerPr: number;
  maxLinesPerPr: number;
  forbiddenPaths: string[];
}

/**
 * Check a diff against guard limits.
 * Returns { ok: true, reasons: [] } if the diff passes all checks.
 * Returns { ok: false, reasons: string[] } with all applicable reasons otherwise.
 * 
 * Reasons (exact strings):
 * - "empty diff"
 * - "too many files"
 * - "too many lines"
 * - "forbidden path: <p>"
 * - "suppression comment added"
 * - "yield removed"
 * - "target file not changed"
 */
export function checkDiff(
  diff: Diff,
  ctx: {
    targetFile: string;
    limits: Limits;
  }
): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];

  // Check: empty diff
  if (diff.files.length === 0 || (diff.added === 0 && diff.removed === 0)) {
    reasons.push("empty diff");
  }

  // Check: too many files
  if (diff.files.length > ctx.limits.maxFilesPerPr) {
    reasons.push("too many files");
  }

  // Check: too many lines (added + removed)
  const totalLines = diff.added + diff.removed;
  if (totalLines > ctx.limits.maxLinesPerPr) {
    reasons.push("too many lines");
  }

  // Check: forbidden paths
  for (const file of diff.files) {
    for (const glob of ctx.limits.forbiddenPaths) {
      if (matchesGlob(file, glob)) {
        reasons.push(`forbidden path: ${file}`);
      }
    }
  }

  // Check: suppression comment added in added lines
  // Added lines start with "+" (but not "+++")
  const suppressionPattern = /NOSONAR|noqa|type:\s*ignore/;
  const lines = diff.patch.split("\n");
  for (const line of lines) {
    if (line.startsWith("+++") || !line.startsWith("+")) {
      continue;
    }
    if (suppressionPattern.test(line)) {
      reasons.push("suppression comment added");
      break; // Only add once
    }
  }

  // Check: yield removed (more yield keywords removed than added)
  // Lines starting with "-" (but not "---") and "+" (but not "+++")
  // Count `yield` only in code part (strip trailing `#` comment first)
  let yieldRemoved = 0;
  let yieldAdded = 0;
  for (const line of lines) {
    if (line.startsWith("---") || line.startsWith("+++")) {
      continue;
    }
    // Extract code part by stripping trailing `#` comment
    const commentIndex = line.indexOf("#");
    const codePart = commentIndex === -1 ? line : line.slice(0, commentIndex);
    if (codePart.trim() === "") {
      continue;
    }
    const yieldMatches = codePart.match(/\byield\b/g);
    const yieldCount = yieldMatches ? yieldMatches.length : 0;
    if (line.startsWith("-")) {
      yieldRemoved += yieldCount;
    } else if (line.startsWith("+")) {
      yieldAdded += yieldCount;
    }
  }
  if (yieldRemoved > yieldAdded) {
    reasons.push("yield removed");
  }

  // Check: target file not changed
  if (!diff.files.includes(ctx.targetFile)) {
    reasons.push("target file not changed");
  }

  return {
    ok: reasons.length === 0,
    reasons,
  };
}

/**
 * Run tests in a worktree with timeout.
 * Uses execFile (never shell) and captures stdout+stderr.
 * 
 * passed = exit code is 0
 * tail = last 40 lines of stdout+stderr combined
 */
export async function runTests(
  wt: string,
  testCommand: string[],
  timeoutMs: number
): Promise<{ passed: boolean; tail: string }> {
  const [cmd, ...args] = testCommand;
  const maxBuffer = 20 * 1024 * 1024; // 20 MB

  let exitCode: number = 0;
  let stdout = "";
  let stderr = "";

  try {
    const result = await execFile(cmd, args, {
      cwd: wt,
      timeout: timeoutMs,
      maxBuffer,
    });
    stdout = result.stdout;
    stderr = result.stderr;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error) {
      const execError = error as { code?: number | string; stdout?: string; stderr?: string };
      if (typeof execError.code === "number") {
        exitCode = execError.code;
      } else {
        // Signal-based termination (timeout, SIGKILL, etc.)
        exitCode = 1;
      }
      stdout = execError.stdout ?? "";
      stderr = execError.stderr ?? "";
    } else {
      exitCode = 1;
      stderr = String(error);
    }
  }

  const combined = [stdout, stderr].filter((s) => s.trim() !== "").join("\n").trimEnd();
  const tail = combined.split("\n").slice(-40).join("\n");

  return {
    passed: exitCode === 0,
    tail,
  };
}
