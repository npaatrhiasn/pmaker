import { describe, expect, it } from "vitest";
import { buildCompactDesignPrompt } from "../src/features/three-step/compact-prompt";
import type { AiPromptContext } from "../src/features/ai-prompt/prompt-builder";

const context = {
  slideId: "s", deckTitle: "Deck", chapterTitle: "Part 1", slideTitle: "T", slidePosition: 2, totalSlides: 5,
  slideSize: { width: 1280, height: 720 }, currentSlideHtml: "", currentSlideStylesheets: [], styleReferences: [],
  layoutConstraints: { schemaVersion: 1, slideSize: { width: 1280, height: 720 }, reservedAreas: [] },
  styleSystem: "Graphic style: swiss. Palette: background #fff."
} as unknown as AiPromptContext;
const content = { title: "Costs <rise>", brief: "Why", points: ["A", "B", "C"], data: ["Source X, 2020"], notes: "", stage: "content" as const };

describe("compact design prompt", () => {
  it("puts the content first and asks for numbered notes revealed with their markers", () => {
    const prompt = buildCompactDesignPrompt({ content, context, language: "fr", animation: { level: 2, steps: true }, rules: "" });
    expect(prompt.indexOf("Title: Costs <rise>")).toBeLessThan(prompt.indexOf("TECHNICAL RULES"));
    expect(prompt).toContain("3 numbered notes");
    expect(prompt.match(/class="note" data-step="\d"/g)).toHaveLength(3);
    expect(prompt).toContain("<title>Costs &lt;rise&gt;</title>");
    expect(prompt).toContain("Language of the slide: French.");
    expect(prompt).not.toContain("\n\n\n");
    expect(prompt.length).toBeLessThan(10000);
  });

  it("drops notes, steps and scripts where they do not apply", () => {
    const prompt = buildCompactDesignPrompt({ content: { ...content, points: [] }, context, language: "en", animation: { level: 0, steps: true }, rules: "" });
    expect(prompt).not.toContain("class=\"notes\"");
    expect(prompt).not.toContain("data-step=\"");
    expect(prompt).toContain("Motion: none");
    expect(prompt).not.toContain("<script>");
  });
});
