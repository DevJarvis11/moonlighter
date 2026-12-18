import { describe, it, expect } from "vitest";
import { parseReview, reviewerSpec, buildReviewInput } from "./reviewer.js";
import type { SonarIssue } from "@moonlighter/shared";
import {
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  AgentWorkflowRunner,
  inputStep,
  agentStep,
  outputStep,
  defineWorkflow,
  tool,
} from "@future-agi/omega-core";
import { scriptedModel } from "@future-agi/omega-core/testing";

describe("parseReview", () => {
  it("fails closed on prose input", () => {
    const result = parseReview("This looks good to me, go ahead.");
    expect(result).toEqual({ verdict: "reject", reason: "unparseable review" });
  });

  it("strips <think> tags and parses valid JSON", () => {
    const input = 'Let me analyze this... <think>Checking the diff carefully, this resolves the issue properly.</think> {"verdict":"approve","reason":"ok"}';
    const result = parseReview(input);
    expect(result).toEqual({ verdict: "approve", reason: "ok" });
  });

  it("strips code fences and parses valid JSON", () => {
    const input = '```json\n{"verdict":"approve","reason":"ok"}\n```';
    const result = parseReview(input);
    expect(result).toEqual({ verdict: "approve", reason: "ok" });
  });

  it("rejects invalid verdict", () => {
    const input = '{"verdict":"maybe","reason":"not sure"}';
    const result = parseReview(input);
    expect(result).toEqual({ verdict: "reject", reason: "unparseable review" });
  });

  it("rejects missing reason", () => {
    const input = '{"verdict":"approve"}';
    const result = parseReview(input);
    expect(result).toEqual({ verdict: "reject", reason: "unparseable review" });
  });

  it("handles dangling closing tag", () => {
    const input = 'Some thoughts here. https://example.com {"verdict":"approve","reason":"looks good"}';
    const result = parseReview(input);
    expect(result).toEqual({ verdict: "approve", reason: "looks good" });
  });
});

describe("reviewerSpec", () => {
  it("returns correct agent spec", () => {
    const spec = reviewerSpec("test-model");
    expect(spec.id).toBe("reviewer");
    expect(spec.name).toBe("Behavior reviewer");
    expect(spec.model).toBe("test-model");
    expect(spec.tools).toEqual([]);
    expect(spec.instructions).toContain("SonarQube issue");
    expect(spec.instructions).toContain("Preserves runtime behavior");
    expect(spec.instructions).toContain('{"verdict":"approve"|"reject","reason":"<one sentence>"}');
  });

  it("instructions mention truncated diff rejection", () => {
    const spec = reviewerSpec("test-model");
    expect(spec.instructions).toContain("truncated");
  });
});

describe("buildReviewInput", () => {
  const issue: SonarIssue = {
    key: "ISSUE-123",
    rule: "python:S4790",
    component: "src/main.py",
    file: "src/main.py",
    line: 42,
    message: "Make sure using MD5 is secure here.",
    effortMin: 5,
    severity: "MAJOR",
  };

  it("builds review input with issue, diff, and playbook", () => {
    const diffPatch = "--- a/file.py\n+++ b/file.py\n@@ -1,1 +1,1 @@\n-old\n+new";
    const playbook = "Add usedforsecurity=False to hashlib calls";
    const input = buildReviewInput(issue, diffPatch, playbook);
    
    expect(input).toContain("python:S4790");
    expect(input).toContain("src/main.py");
    expect(input).toContain("42");
    expect(input).toContain("Make sure using MD5 is secure here.");
    expect(input).toContain("--- a/file.py");
    expect(input).toContain("Add usedforsecurity=False");
  });

  it("builds review input without playbook", () => {
    const diffPatch = "--- a/file.py\n+++ b/file.py\n@@ -1,1 +1,1 @@\n-old\n+new";
    const input = buildReviewInput(issue, diffPatch);
    
    expect(input).toContain("python:S4790");
    expect(input).toContain("Make sure using MD5 is secure here.");
    expect(input).toContain("--- a/file.py");
  });

  it("truncates diff to 20,000 characters with marker", () => {
    const longPatch = "a".repeat(25_000);
    const input = buildReviewInput(issue, longPatch);
    
    expect(input.length).toBeLessThan(21_000);
    expect(input).toContain("[diff truncated]");
  });
});

describe("reviewer agent offers no tools", () => {
  it("workflow agent step receives empty tools array", async () => {
    const model = scriptedModel({
      id: "test-model",
      turns: ['{"verdict":"approve","reason":"ok"}'],
    });

    // Create a tool registry with a dummy tool
    const tools = new ToolRegistry();
    const dummyTool = tool({
      name: "dummy_tool",
      description: "A dummy tool that should not be offered",
      inputSchema: {},
      execute: () => ({ result: "dummy" }),
    });
    tools.register(dummyTool);

    const spec = reviewerSpec(model.id);
    
    const workflow = defineWorkflow({
      id: "review-test",
      name: "Review test",
      steps: [
        inputStep(),
        agentStep("review", spec, { input: "{{input.text}}" }),
        outputStep("final", { inputFrom: "nodes.review.content" }),
      ],
    });

    const providers = new ProviderRegistry().register(model);
    const runtime = new OmegaRuntime({ tools, providers });
    const runner = new AgentWorkflowRunner({ runtime, agents: [spec] });

    const result = await runner.run(workflow.workflow, {
      input: { text: "Test input" },
    });

    if (result.status !== "succeeded") {
      console.log("Run failed:", result);
    }
    expect(result.status).toBe("succeeded");
    
    // The scripted model records every request
    expect(model.calls).toBe(1);
    
    // The model request must have an empty or absent tools array
    const request = model.requests[0];
    expect(request.tools).toEqual([]);
    
    // Parse the output
    const output = typeof result.output === "string" ? result.output : JSON.stringify(result.output);
    const parsed = parseReview(output);
    expect(parsed).toEqual({ verdict: "approve", reason: "ok" });
  });
});
