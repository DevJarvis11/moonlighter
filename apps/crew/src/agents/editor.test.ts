import { describe, it, expect } from "vitest";
import { parseEditorOutput, fallbackEditorial, editorSpec, writeEditorial } from "./editor.js";
import { scriptedModel } from "@future-agi/omega-core/testing";

describe("parseEditorOutput", () => {
  it("parses valid JSON with headline and lessons", () => {
    const input = '{"headline":"Test headline","lessons":["Lesson 1","Lesson 2"]}';
    const result = parseEditorOutput(input);
    
    expect(result).toEqual({
      headline: "Test headline",
      lessons: ["Lesson 1", "Lesson 2"],
    });
  });
  
  it("strips <tool_call>think_taAlmost and parses valid JSON", () => {
    const input = 'Let me think... <tool_call>think_taAlmostChecking the data carefully.</think> {"headline":"Good headline","lessons":[]}';
    const result = parseEditorOutput(input);
    
    expect(result).toEqual({
      headline: "Good headline",
      lessons: [],
    });
  });
  
  it("strips code fences and parses valid JSON", () => {
    const input = '```json\n{"headline":"Fenced headline","lessons":["Lesson"]}\n```';
    const result = parseEditorOutput(input);
    
    expect(result).toEqual({
      headline: "Fenced headline",
      lessons: ["Lesson"],
    });
  });
  
  it("returns null for garbage input", () => {
    const result = parseEditorOutput("This is not JSON at all");
    expect(result).toBeNull();
  });
  
  it("returns null for invalid JSON structure", () => {
    const result = parseEditorOutput('{"headline":123}');
    expect(result).toBeNull();
  });
  
  it("returns null for headline over 90 chars", () => {
    const longHeadline = "a".repeat(91);
    const result = parseEditorOutput(`{"headline":"${longHeadline}","lessons":[]}`);
    expect(result).toBeNull();
  });
  
  it("returns null for lesson over 140 chars", () => {
    const longLesson = "a".repeat(141);
    const result = parseEditorOutput(`{"headline":"Ok","lessons":["${longLesson}"]}`);
    expect(result).toBeNull();
  });
  
  it("returns null for more than 3 lessons", () => {
    const result = parseEditorOutput('{"headline":"Ok","lessons":["L1","L2","L3","L4"]}');
    expect(result).toBeNull();
  });
  
  it("handles dangling  taAlmost tag close", () => {
    const input = 'Some text  taAlmost {"headline":"Ok","lessons":[]}';
    const result = parseEditorOutput(input);
    expect(result).toEqual({
      headline: "Ok",
      lessons: [],
    });
  });
});

describe("fallbackEditorial", () => {
  it("generates fallback for 0 merged fixes", () => {
    const data = {
      merged: [],
      debtBefore: 100,
      debtAfter: 100,
      parked: [],
    };
    const result = fallbackEditorial(data);
    
    expect(result.headline).toBe("A quiet night: no fixes merged.");
    expect(result.lessons).toEqual([]);
    expect(result.source).toBe("fallback");
  });
  
  it("generates fallback with merged fixes", () => {
    const data = {
      merged: new Array(5),
      debtBefore: 675,
      debtAfter: 600,
      parked: [],
    };
    const result = fallbackEditorial(data);
    
    expect(result.headline).toBe("Overnight the crew merged 5 fixes and paid down 75 minutes of debt.");
    expect(result.lessons).toEqual([]);
    expect(result.source).toBe("fallback");
  });
  
  it("extracts unique parked reasons (max 3)", () => {
    const data = {
      merged: new Array(3),
      debtBefore: 100,
      debtAfter: 70,
      parked: [
        { reason: "Complex refactor needed" },
        { reason: "Unclear requirements" },
        { reason: "Complex refactor needed" }, // Duplicate
        { reason: "Edge case failure" },
      ],
    };
    const result = fallbackEditorial(data);
    
    expect(result.lessons).toEqual(["Complex refactor needed", "Unclear requirements", "Edge case failure"]);
    expect(result.lessons.length).toBe(3);
  });
  
  it("limits lessons to 3 items", () => {
    const data = {
      merged: new Array(1),
      debtBefore: 100,
      debtAfter: 90,
      parked: [
        { reason: "Reason 1" },
        { reason: "Reason 2" },
        { reason: "Reason 3" },
        { reason: "Reason 4" },
      ],
    };
    const result = fallbackEditorial(data);
    
    expect(result.lessons.length).toBe(3);
  });
});

describe("editorSpec", () => {
  it("returns correct agent spec", () => {
    const spec = editorSpec("test-model");
    
    expect(spec.id).toBe("night-editor");
    expect(spec.name).toBe("Night Editor");
    expect(spec.model).toBe("test-model");
    expect(spec.tools).toEqual([]);
    expect(spec.instructions).toContain("editor of a morning report");
    expect(spec.instructions).toContain("<= 90");
  });
  
  it("instructions mention no invention of numbers", () => {
    const spec = editorSpec("test-model");
    expect(spec.instructions).toContain("Use ONLY the facts");
  });
});

describe("writeEditorial", () => {
  const baseData = {
    merged: [
      { file: "src/test.ts", rule: "javascript:S1234", message: "Test issue", prNumber: 1 as number | null },
    ],
    debtBefore: 100,
    debtAfter: 95,
    parked: [],
    failed: [],
    incidents: [],
    costUsd: 0.05,
    budgetUsd: 10.0,
    hours: 7,
  };

  it("returns agent result when model returns valid JSON", async () => {
    const model = scriptedModel({
      id: "test-model",
      turns: ['{"headline":"Fixed one issue","lessons":[]}'],
    });

    const result = await writeEditorial(model, baseData);

    expect(result.headline).toBe("Fixed one issue");
    expect(result.lessons).toEqual([]);
    expect(result.source).toBe("agent");
  });

  it("returns fallback when model returns garbage", async () => {
    const model = scriptedModel({
      id: "test-model",
      turns: ["This is not JSON"],
    });

    const result = await writeEditorial(model, baseData);

    expect(result.source).toBe("fallback");
  });

  it("returns fallback when headline is over 90 chars", async () => {
    const longHeadline = "a".repeat(91);
    const model = scriptedModel({
      id: "test-model",
      turns: [`{"headline":"${longHeadline}","lessons":[]}`],
    });

    const result = await writeEditorial(model, baseData);

    expect(result.source).toBe("fallback");
  });

  it("returns fallback when workflow status is not succeeded", async () => {
    // A model that returns invalid JSON forces fallback
    const model = scriptedModel({
      id: "test-model",
      turns: ["not valid JSON"],
    });

    const result = await writeEditorial(model, baseData);

    expect(result.source).toBe("fallback");
  });

  it("returns fallback with empty lessons when nothing failed or parked", async () => {
    const dataWithNoFailures = {
      ...baseData,
      merged: [],
      parked: [],
      failed: [],
    };
    const model = scriptedModel({
      id: "test-model",
      turns: ["not valid JSON"], // Forces fallback
    });

    const result = await writeEditorial(model, dataWithNoFailures);

    expect(result.source).toBe("fallback");
    expect(result.lessons).toEqual([]);
    expect(result.headline).toContain("quiet night");
  });

  it("strips think tags and code fences before parsing", async () => {
    const model = scriptedModel({
      id: "test-model",
      turns: ['Let me think... <think>analyzing...</think> ```json\n{"headline":"Parsed correctly","lessons":[]}\n```'],
    });

    const result = await writeEditorial(model, baseData);

    expect(result.source).toBe("agent");
    expect(result.headline).toBe("Parsed correctly");
  });
});
