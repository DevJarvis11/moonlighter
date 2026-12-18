import { z } from "zod";
import type { SonarIssue } from "@moonlighter/shared";

/**
 * Review verdict schema for validation
 */
const ReviewSchema = z.object({
  verdict: z.enum(["approve", "reject"]),
  reason: z.string().min(1),
});

export type ReviewResult = z.infer<typeof ReviewSchema>;

/**
 * Creates the reviewer agent spec.
 * 
 * The reviewer agent evaluates whether a diff:
 * (a) resolves the named SonarQube issue, and
 * (b) preserves runtime behavior for every caller (same return values,
 *     same side effects, same algorithm and output format, no removed
 *     yields/returns that change control flow, no new language-version
 *     requirements beyond Python 3.10).
 * 
 * The agent must reply with ONLY one line of JSON.
 * A truncated diff must lead to rejection.
 */
export function reviewerSpec(modelId: string) {
  const instructions = `You are a behavior reviewer. Your job is to evaluate whether a proposed diff is safe to merge.

INPUT:
The input contains:
1. A SonarQube issue (rule, file, line, message)
2. A playbook with fix guidance (if any)
3. A unified diff of the proposed changes

YOUR TASK:
Judge whether the diff:
(a) Resolves that EXACT SonarQube issue (not a different issue, not a partial fix)
(b) Preserves runtime behavior for EVERY caller:
   - Same return values (type, structure, key values)
   - Same side effects (IO, mutations, exceptions)
   - Same algorithm and output format
   - No removed yields/returns that change control flow
   - Removing a 'yield' statement changes a generator into a plain function; reject such a diff unless an equivalent 'yield' or 'yield from' remains in the same function.
   - No new language-version requirements beyond Python 3.10

REJECTION CRITERIA:
Reject if ANY of these apply:
- The diff does not resolve the exact stated issue
- The diff changes observable behavior for any caller
- The diff removes or modifies yields/returns/raises that affect control flow
- The diff introduces syntax or features requiring Python > 3.10
- The diff is truncated ("[diff truncated]" marker present)
- You have ANY doubt whatsoever about safety

Respond with ONLY ONE LINE of JSON:
{"verdict":"approve"|"reject","reason":"<one sentence>"}

Be conservative: reject on any doubt. Even if the diff looks correct but you're not certain it preserves all behavior, reject.`;

  return {
    id: "reviewer",
    name: "Behavior reviewer",
    instructions,
    model: modelId,
    tools: [], // Strict allowlist - no tools available
  };
}

/**
 * Strips <think>...</think> tags and code fences from model output,
 * then extracts and parses the first balanced JSON object.
 * 
 * Never throws - returns reject on any parse failure.
 */
export function parseReview(text: string): ReviewResult {
  try {
    // Strip <think>...</think> tags (including with attributes)
    let cleaned = text.replace(/<think[^>]*>[\s\S]*?<\/think>/gi, "");
    
    // Handle dangling </think> with no opening tag - drop everything before it
    const danglingClose = cleaned.indexOf("</think>");
    if (danglingClose !== -1) {
      cleaned = cleaned.slice(danglingClose + 8);
    }
    
    // Strip code fences
    cleaned = cleaned.replace(/```[\w]*\n?([\s\S]*?)```/g, "$1");
    
    // Strip ``` at start/end if wrapped
    cleaned = cleaned.replace(/^```\w*\n?/, "").replace(/\n?```$/, "");
    
    // Find the first balanced {...} block
    const start = cleaned.indexOf("{");
    if (start === -1) {
      return { verdict: "reject", reason: "unparseable review" };
    }
    
    let depth = 0;
    let end = -1;
    let inString = false;
    let escape = false;
    
    for (let i = start; i < cleaned.length; i++) {
      const char = cleaned[i];
      
      if (escape) {
        escape = false;
        continue;
      }
      
      if (char === "\\") {
        escape = true;
        continue;
      }
      
      if (char === '"') {
        inString = !inString;
        continue;
      }
      
      if (!inString) {
        if (char === "{") {
          depth++;
        } else if (char === "}") {
          depth--;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      }
    }
    
    if (end === -1) {
      return { verdict: "reject", reason: "unparseable review" };
    }
    
    const jsonStr = cleaned.slice(start, end + 1);
    
    const parsed = JSON.parse(jsonStr) as unknown;
    const validated = ReviewSchema.parse(parsed);
    
    return validated;
  } catch {
    return { verdict: "reject", reason: "unparseable review" };
  }
}

/**
 * Builds the review input string for the reviewer agent.
 * 
 * Truncates the patch to 20,000 characters with a "[diff truncated]" marker
 * if it exceeds that limit.
 */
export function buildReviewInput(
  issue: SonarIssue,
  diffPatch: string,
  playbook?: string
): string {
  const MAX_DIFF_LENGTH = 20_000;
  
  let truncatedPatch = diffPatch;
  let wasTruncated = false;
  
  if (diffPatch.length > MAX_DIFF_LENGTH) {
    truncatedPatch = diffPatch.slice(0, MAX_DIFF_LENGTH) + "\n[diff truncated]";
    wasTruncated = true;
  }
  
  let input = `SONARQUBE ISSUE:
Rule: ${issue.rule}
File: ${issue.file}
Line: ${String(issue.line)}
Message: ${issue.message}
Issue Key: ${issue.key}
`;

  if (playbook) {
    input += `\nPLAYBOOK:
${playbook}
`;
  }

  input += `\nDIFF:
${truncatedPatch}
`;

  if (wasTruncated) {
    input += `
NOTE: The above diff was truncated. A truncated diff cannot be fully reviewed for safety; it must be rejected.
`;
  }

  return input;
}
