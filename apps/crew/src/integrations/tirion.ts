import { spawn } from "node:child_process";
import { z } from "zod";
import type { SonarIssue } from "@moonlighter/shared";

/**
 * Result of running Tirion headlessly.
 */
export interface TirionResult {
  status: "done" | "failed" | "retryable" | "cancelled" | "bad_command";
  exitCode: number;
  finalText: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  raw?: unknown;
}

/**
 * Options for runTirion.
 */
export interface RunTirionOptions {
  bin: string;
  promptFile: string;
  cwd: string;
  timeoutSec: number;
  graceMs?: number; // default 60_000
  extraEnv?: Record<string, string>;
}

// Zod schema for result-json parsing - loose/passthrough, only requiring essential fields
const ResultJsonSchema = z.looseObject({
  outcome: z.object({
    status: z.enum(["completed", "failed", "refused"]),
  }),
  exit_code: z.number(),
  final_text: z.string().optional(),
  usage: z
    .object({
      session: z
        .looseObject({
          input_tokens: z.number().optional(),
          output_tokens: z.number().optional(),
          estimated_usd_micros: z.number().optional(),
        })
        .optional(),
    })
    .optional(),
});

/**
 * Build the fix prompt that is passed to Tirion.
 */
export function buildFixPrompt(
  issue: SonarIssue,
  opts: {
    playbook?: string;
    feedback?: string;
    testCommand: string[];
    maxFiles: number;
  }
): string {
  const parts: string[] = [];

  // Issue header
  parts.push(`Rule: ${issue.rule}`);
  parts.push(`File: ${issue.file}`);
  parts.push(`Line: ${String(issue.line)}`);
  parts.push(`Message: ${issue.message}`);
  parts.push("");

  // Playbook if provided
  if (opts.playbook) {
    parts.push("Playbook:");
    parts.push(opts.playbook);
    parts.push("");
  }

  // Previous feedback if provided
  if (opts.feedback) {
    parts.push("Previous feedback:");
    parts.push(opts.feedback);
    parts.push("");
  }

  // Constraints
  parts.push("Make the smallest change that resolves this specific issue without changing behavior.");
  parts.push("Do not add suppression comments (NOSONAR, noqa, type: ignore).");

  // Test command with file-specific instructions
  parts.push("");
  const testPath = relatedTestPath(issue.file);
  const testFileHint = testPath
    ? `<the test file for this module, e.g. ${testPath} when the file is ${issue.file}>`
    : "run the full test command";
  parts.push(`To check your change, run only the related tests: ${opts.testCommand.join(" ")} ${testFileHint}. The environment is already installed; do not install anything.`);

  // Max files constraint
  parts.push(`Max files to change: ${String(opts.maxFiles)}`);

  // Fallback instruction
  parts.push("");
  parts.push("If this issue cannot be fixed without changing behavior, make no change and explain why in one sentence.");

  return parts.join("\n");
}

/**
 * Compute the related test path for a given source file.
 * - plugins/<name>.py -> tests/plugins/test_<name>.py
 * - tests/... files -> the file itself
 * - otherwise null
 */
export function relatedTestPath(file: string): string | null {
  // If it's already a test file, return it directly
  if (file.startsWith("tests/")) {
    return file;
  }
  
  // Handle streamlink plugins pattern: src/streamlink/plugins/<name>.py -> tests/plugins/test_<name>.py
  const pluginsMatch = file.match(/^src\/streamlink\/plugins\/([^/]+\.py)$/);
  if (pluginsMatch) {
    const pluginName = pluginsMatch[1];
    return `tests/plugins/test_${pluginName}`;
  }
  
  // Handle generic src/... pattern for other modules
  const srcMatch = file.match(/^src\/(.+\.py)$/);
  if (srcMatch) {
    const modulePath = srcMatch[1];
    // Convert path to test path: src/streamlink/utils/crypto.py -> tests/streamlink/utils/test_crypto.py
    const parts = modulePath.split("/");
    const lastPart = parts.pop();
    if (lastPart) {
      parts.push(`test_${lastPart}`);
    }
    return `tests/${parts.join("/")}`;
  }
  
  // No mapping found
  return null;
}

/**
 * Environment variables removed from child process for least privilege.
 */
const STRIPPED_ENV_VARS = ["GH_TOKEN", "SONAR_TOKEN", "DATABASE_URL"];

function stripEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const stripped = { ...env };
  for (const key of STRIPPED_ENV_VARS) {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete stripped[key];
  }
  return stripped;
}

/**
 * Parse stderr summary line for tokens and cost.
 * Tirion prints lines like:
 *   "Session used 1,234 input and 2,345 output tokens ($0.03)"
 */
function parseStderrSummary(stderr: string): { inputTokens: number; outputTokens: number; costUsd: number } | null {
  // Look for token counts: "X input and Y output tokens"
  const tokenMatch = stderr.match(/([\d,]+) input and ([\d,]+) output tokens/i);
  // Look for cost: "$X.XX"
  const costMatch = stderr.match(/\$([\d.]+)/);

  if (!tokenMatch) return null;

  const inputTokens = parseInt(tokenMatch[1].replace(/,/g, ""), 10) || 0;
  const outputTokens = parseInt(tokenMatch[2].replace(/,/g, ""), 10) || 0;
  const costUsd = costMatch ? parseFloat(costMatch[1]) : 0;

  return { inputTokens, outputTokens, costUsd };
}

/**
 * Classify exit code to a status.
 */
function classifyExitCode(exitCode: number, parseSuccess: boolean): TirionResult["status"] {
  // Exit 0 but unparseable stdout -> failed
  if (exitCode === 0 && !parseSuccess) return "failed";
  // Exit 0 -> done (parse success handled by caller)
  if (exitCode === 0) return "done";
  // Exit 1 -> failed
  if (exitCode === 1) return "failed";
  // Exit 2 or 3 -> bad_command
  if (exitCode === 2 || exitCode === 3) return "bad_command";
  // Exit 75 -> retryable
  if (exitCode === 75) return "retryable";
  // Exit 130 (SIGINT) or 143 (SIGTERM) -> cancelled
  if (exitCode === 130 || exitCode === 143) return "cancelled";
  // Signal-based exits (negative values on Unix) -> cancelled
  if (exitCode < 0) return "cancelled";
  // Default to failed
  return "failed";
}

/**
 * Run Tirion headlessly and parse the result.
 * Never throws; returns a TirionResult with appropriate status.
 */
export async function runTirion(opts: RunTirionOptions): Promise<TirionResult> {
  const { bin, promptFile, cwd, timeoutSec, graceMs = 60_000, extraEnv = {} } = opts;

  // Build args exactly as specified in Task 6
  const args = [
    "--prompt",
    `@${promptFile}`,
    "--cd",
    cwd,
    "--format",
    "result-json",
    "--prompt-permission-mode",
    "fail-on-ask",
    "--access",
    "workspace",
    "--timeout",
    String(timeoutSec),
  ];

  const childEnv = stripEnv({ ...process.env, ...extraEnv });

  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const proc = spawn(bin, args, {
      cwd,
      env: childEnv,
      stdio: ["pipe", "pipe", "pipe"],
      shell: false, // Never use shell
    });

    proc.stdout.on("data", (data: Buffer) => {
      stdout += data.toString();
    });

    proc.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    // Watchdog: Tirion's own --timeout might not fire
    // Kill with SIGTERM at timeoutSec*1000 + graceMs, then SIGKILL 5s later
    const timeoutMs = timeoutSec * 1000 + graceMs;
    const sigtermTimer = setTimeout(() => {
      timedOut = true;
      try {
        proc.kill("SIGTERM");
      } catch {
        // Already dead
      }

      // SIGKILL after 5 seconds
      const sigkillTimer = setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {
          // Ignore
        }
      }, 5000);

      // Unref to not block exit
      sigkillTimer.unref();
    }, timeoutMs);

    sigtermTimer.unref();

    proc.on("error", (err: NodeJS.ErrnoException) => {
      clearTimeout(sigtermTimer);
      // ENOENT -> bad_command
      if (err.code === "ENOENT") {
        resolve({
          status: "bad_command",
          exitCode: -1,
          finalText: `Command not found: ${bin}`,
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
        });
      } else {
        resolve({
          status: "bad_command",
          exitCode: -1,
          finalText: err.message,
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
        });
      }
    });

    proc.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
      clearTimeout(sigtermTimer);

      // Determine effective exit code - signal means cancelled
      const effectiveExitCode: number = signal ? 128 : code ?? 0;

      // If we killed it due to timeout, mark as cancelled
      if (timedOut || signal) {
        resolve({
          status: "cancelled",
          exitCode: effectiveExitCode,
          finalText: stderr || "Process terminated",
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
        });
        return;
      }

      // Try parsing stdout as result-json
      let parseSuccess = false;
      let parsed: z.infer<typeof ResultJsonSchema> | null = null;
      let inputTokens = 0;
      let outputTokens = 0;
      let costUsd = 0;

      try {
        parsed = ResultJsonSchema.parse(JSON.parse(stdout));
        parseSuccess = true;

        // Extract tokens and cost from usage.session
        if (parsed.usage?.session) {
          inputTokens = parsed.usage.session.input_tokens ?? 0;
          outputTokens = parsed.usage.session.output_tokens ?? 0;
          const micros = parsed.usage.session.estimated_usd_micros ?? 0;
          costUsd = micros / 1e6;
        }
      } catch {
        // Parse failed, will be handled by classifyExitCode
        parseSuccess = false;
      }

      // Fallback: parse stderr summary line for tokens
      if (!parseSuccess || (inputTokens === 0 && outputTokens === 0)) {
        const fallback = parseStderrSummary(stderr);
        if (fallback && (fallback.inputTokens > 0 || fallback.outputTokens > 0)) {
          inputTokens = fallback.inputTokens;
          outputTokens = fallback.outputTokens;
          costUsd = fallback.costUsd;
        }
      }

      const status = classifyExitCode(effectiveExitCode, parseSuccess);

      // Determine finalText
      let finalText: string;
      if (!parseSuccess && effectiveExitCode === 0) {
        finalText = "unparseable result";
      } else if (parsed?.final_text) {
        finalText = parsed.final_text;
      } else {
        finalText = stderr || stdout || "";
      }

      resolve({
        status,
        exitCode: effectiveExitCode,
        finalText,
        inputTokens,
        outputTokens,
        costUsd,
        raw: parsed,
      });
    });
  });
}
