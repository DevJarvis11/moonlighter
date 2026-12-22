import { z } from "zod";
import { OmegaRuntime, ProviderRegistry, AgentWorkflowRunner, inputStep, agentStep, outputStep, defineWorkflow } from "@future-agi/omega-core";
import type { ModelProvider } from "@future-agi/omega-core";

/**
 * Editor result schema for validation
 */
const EditorSchema = z.object({
  headline: z.string().max(90),
  lessons: z.array(z.string().max(140)).max(3),
});

export interface EditorResult {
  headline: string;
  lessons: string[];
  source: "agent" | "fallback";
}

/**
 * Creates the night editor agent spec.
 * 
 * The editor agent generates editorial content for the morning report:
 * a headline and lessons learned from failures.
 */
export function editorSpec(modelId: string) {
  const instructions = `You are the editor of a morning report for a developer. Your job is to craft a concise, informative headline and lessons learned.

INPUT:
The input contains JSON facts about the night's activities:
- Number of fixes merged
- Debt reduction (debtBefore - debtAfter)
- Parked items (with reasons)
- Failed items (with reasons)
- Incidents

YOUR TASK:
Write editorial content that summarizes the night's activities.

RULES:
1. Headline must be <= 90 characters, plain text, specific, no hype, no emoji
2. Lessons: 0-3 items, each <= 140 characters, concrete things learned from parked/failed items
3. Use ONLY the facts provided - never invent numbers
4. If nothing failed or was parked, lessons should be an empty array
5. Use the numbers in "counts" and "debtReduced" exactly; never count the arrays yourself.

Respond with ONLY ONE LINE of JSON:
{"headline":"<string>","lessons":["<string>",...]}

Be factual and conservative. No speculation.`;

  return {
    id: "night-editor",
    name: "Night Editor",
    instructions,
    model: modelId,
    tools: [], // No tools - uses only provided facts
  };
}

/**
 * Strips <think>...</think> tags and code fences from model output,
 * then extracts and parses the first balanced JSON object.
 */
function parseEditorOutput(text: string): { headline: string; lessons: string[] } | null {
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
      return null;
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
      return null;
    }
    
    const jsonStr = cleaned.slice(start, end + 1);
    
    const parsed = JSON.parse(jsonStr) as unknown;
    const validated = EditorSchema.parse(parsed);
    
    return validated;
  } catch {
    return null;
  }
}

/**
 * Extracts all integers from a headline and checks if each is in the allowed list.
 */
export function headlineNumbersOk(headline: string, allowed: number[]): boolean {
  const nums = headline.match(/\d+/g);
  if (!nums) {
    return true; // No numbers found
  }
  const allowedSet = new Set(allowed);
  for (const num of nums) {
    if (!allowedSet.has(parseInt(num, 10))) {
      return false;
    }
  }
  return true;
}

/**
 * Generates a deterministic fallback editorial when the agent fails or returns invalid output.
 */
export function fallbackEditorial(data: { 
  merged: { length: number }; 
  debtBefore: number; 
  debtAfter: number;
  parked: { reason: string | null }[];
}): EditorResult {
  const n = data.merged.length;
  const debtReduction = data.debtBefore - data.debtAfter;
  
  let headline: string;
  if (n === 0) {
    headline = "A quiet night: no fixes merged.";
  } else if (n === 1) {
    headline = `Overnight the crew merged 1 fix and paid down ${String(debtReduction)} minutes of debt.`;
  } else if (debtReduction <= 0) {
    headline = `Overnight the crew merged ${String(n)} fixes.`;
  } else {
    headline = `Overnight the crew merged ${String(n)} fixes and paid down ${String(debtReduction)} minutes of debt.`;
  }
  
  // Extract unique parked reasons (max 3)
  const reasonsSet = new Set<string>();
  for (const item of data.parked) {
    if (item.reason) {
      reasonsSet.add(item.reason);
      if (reasonsSet.size >= 3) break;
    }
  }
  const lessons = Array.from(reasonsSet);
  
  return {
    headline,
    lessons,
    source: "fallback",
  };
}

/**
 * Runs the night editor agent to generate editorial content.
 * Falls back to deterministic output on any error or invalid JSON.
 */
export async function writeEditorial(
  model: ModelProvider,
  data: {
    merged: { file: string; rule: string; message: string; prNumber: number | null }[];
    debtBefore: number;
    debtAfter: number;
    parked: { file: string; rule: string; reason: string | null }[];
    failed: { file: string; rule: string; reason: string | null }[];
    incidents: { issueKey: string; prNumber: number; revertPr: number | null }[];
    awaitingApproval?: { file: string; rule: string }[];
    costUsd: number;
    budgetUsd: number;
    hours: number;
  }
): Promise<EditorResult> {
  try {
    // Build the facts JSON for the agent
    const awaitingApprovalCount = data.awaitingApproval?.length ?? 0;
    const counts = {
      merged: data.merged.length,
      parked: data.parked.length,
      failed: data.failed.length,
      awaitingApproval: awaitingApprovalCount,
      incidents: data.incidents.length,
    };
    const debtReduced = data.debtBefore - data.debtAfter;
    
    const facts = {
      date: new Date().toISOString().split('T')[0],
      merged: data.merged.map(m => ({ file: m.file, rule: m.rule, message: m.message, pr: m.prNumber })),
      parked: data.parked.map(p => ({ file: p.file, rule: p.rule, reason: p.reason })),
      failed: data.failed.map(f => ({ file: f.file, rule: f.rule, reason: f.reason })),
      incidents: data.incidents,
      debtBefore: data.debtBefore,
      debtAfter: data.debtAfter,
      counts,
      debtReduced,
      costUsd: data.costUsd,
      budgetUsd: data.budgetUsd,
      hours: data.hours,
    };
    
    // Create agent spec
    const spec = editorSpec(model.id);
    
    // Create workflow
    const workflow = defineWorkflow({
      id: "editor-workflow",
      name: "Editor workflow",
      steps: [
        inputStep(),
        agentStep("editor", spec, { input: "{{input.text}}" }),
        outputStep("final", { inputFrom: "nodes.editor.content" }),
      ],
    });
    
    // Build runtime
    const providers = new ProviderRegistry().register(model);
    const runtime = new OmegaRuntime({ providers });
    const runner = new AgentWorkflowRunner({ runtime, agents: [spec] });
    
    // Run workflow
    const result = await runner.run(workflow.workflow, {
      input: { text: JSON.stringify(facts) },
    });
    
    if (result.status !== "succeeded") {
      return fallbackEditorial(data);
    }
    
    // Parse output
    const output = typeof result.output === "string" ? result.output : JSON.stringify(result.output);
    const parsed = parseEditorOutput(output);
    
    if (!parsed) {
      return fallbackEditorial(data);
    }
    
    // Validate headline numbers against allowed values
    const year = new Date(facts.date).getFullYear();
    const hoursRounded = Math.round(data.hours);
    const allowed = [
      counts.merged,
      counts.parked,
      counts.failed,
      counts.awaitingApproval,
      counts.incidents,
      data.debtBefore,
      data.debtAfter,
      debtReduced,
      hoursRounded,
      counts.parked + counts.failed,
      year,
    ];
    
    if (!headlineNumbersOk(parsed.headline, allowed)) {
      return {
        headline: fallbackEditorial(data).headline,
        lessons: parsed.lessons,
        source: "agent" as const,
      };
    }
    
    return {
      ...parsed,
      source: "agent" as const,
    };
  } catch {
    // On ANY error, return fallback
    return fallbackEditorial(data);
  }
}

// Export for testing
export { parseEditorOutput };
