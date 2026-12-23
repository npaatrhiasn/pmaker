// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { applyBlockArrangement } from "../src/features/slide-blocks/block-edit";
import { replaceImageSource } from "../src/core/model/replaceable-images";
import { annotationHitRect, buildAnnotationRequest } from "../src/features/slide-annotate/annotation-request";

const slide = `<!doctype html><html><head><style>.a{}</style></head><body><main class="pm-slide"><h1 data-pm-block="title">Hi</h1><div data-pm-block="card" style="color: red">x</div><img src="a.png"><img src="b.png" srcset="b2.png 2x"></main></body></html>`;

describe("phase 7 arrange", () => {
  it("writes translate and size on the block only", () => {
    const out = applyBlockArrangement(slide, "card", { translateX: 12.4, translateY: -30, width: 300 })!;
    const doc = new DOMParser().parseFromString(out, "text/html");
    const card = doc.querySelector<HTMLElement>('[data-pm-block="card"]')!;
    expect(card.style.translate).toBe("12px -30px");
    expect(card.style.width).toBe("300px");
    expect(card.style.color).toBe("red");
    expect(doc.querySelector('[data-pm-block="title"]')!.getAttribute("style")).toBeNull();
  });
  it("reset removes position and size", () => {
    const moved = applyBlockArrangement(slide, "title", { translateX: 5, translateY: 5, width: 100, height: 40 })!;
    const reset = applyBlockArrangement(moved, "title", { translateX: 0, translateY: 0, reset: true })!;
    expect(new DOMParser().parseFromString(reset, "text/html").querySelector('[data-pm-block="title"]')!.hasAttribute("style")).toBe(false);
    expect(applyBlockArrangement(slide, "missing", { translateX: 1, translateY: 1 })).toBeUndefined();
  });
  it("replaces the n-th image", () => {
    const out = replaceImageSource(slide, 1, "images/new.png")!;
    const images = new DOMParser().parseFromString(out, "text/html").querySelectorAll("img");
    expect(images[0].getAttribute("src")).toBe("a.png");
    expect(images[1].getAttribute("src")).toBe("images/new.png");
    expect(images[1].hasAttribute("srcset")).toBe(false);
  });
  it("builds the annotation request with blocks and positions", () => {
    const marks = [
      { id: 1, kind: "note" as const, x: 100, y: 80, w: 0, h: 0, text: "Plus gros" },
      { id: 2, kind: "zone" as const, x: 600, y: 400, w: 300, h: 200, text: "Aligner ces cartes" }
    ];
    expect(annotationHitRect(marks[0])).toEqual({ x: 88, y: 68, w: 24, h: 24 });
    const request = buildAnnotationRequest(marks, [[{ id: "title", html: "<h1>Hi</h1>" }], [{ id: "card", html: "<div>x</div>" }, { id: "title", html: "<h1>Hi</h1>" }]], { width: 1280, height: 720 }, "Ton plus sobre");
    expect(request).toContain('1. point at x=100, y=80 (top left), on block "title":');
    expect(request).toContain('on blocks "card", "title"');
    expect(request).toContain("Ton plus sobre");
    expect(request.match(/\[title\]/g)).toHaveLength(1);
  });
});

import { readContainerStyles } from "../src/features/slide-blocks/block-edit";
import { sanitizeRules, sanitizeTheme } from "../src/core/model/deck-theme";
import { buildThemeCss, describeStyleSystem, fixBorderVariable } from "../src/features/deck-style/theme-css";

describe("presentation rules and free editing", () => {
  it("frees the size and sets a text size that wins over the rules", () => {
    const source = `<!doctype html><html><body><main><div data-pm-block="cards"><p style="flex:1">b</p></div></main></body></html>`;
    const styles = readContainerStyles([
      { path: [0, 0, 0], tag: "p", property: "font-size", value: "30px !important" },
      { path: [0, 0, 0], tag: "p", property: "max-height", value: "none" },
      { path: [0, 0, 0], tag: "p", property: "flex", value: "none" },
      { path: [0, 0, 0], tag: "p", property: "color", value: "red" }
    ]);
    expect(styles).toHaveLength(3);
    const out = applyBlockArrangement(source, "cards", { translateX: 0, translateY: 0, height: 300, styles })!;
    const p = new DOMParser().parseFromString(out, "text/html").querySelector("p")!;
    expect(p.style.getPropertyValue("font-size")).toBe("30px");
    expect(p.style.getPropertyPriority("font-size")).toBe("important");
    expect(p.style.maxHeight).toBe("none");
  });
  it("sets a theme colour or a hex colour, and accepts nothing else", () => {
    const styles = readContainerStyles([
      { path: [0, 0], tag: "div", property: "background-color", value: "var(--pm-accent)" },
      { path: [0, 0], tag: "div", property: "color", value: "#30a46c" },
      { path: [0, 0], tag: "div", property: "color", value: "url(x)" }
    ]);
    expect(styles).toHaveLength(2);
    const source = `<!doctype html><html><body><main><div data-pm-block="card">x</div></main></body></html>`;
    const out = applyBlockArrangement(source, "card", { translateX: 0, translateY: 0, styles })!;
    expect(out).toContain('style="background-color: var(--pm-accent); color: rgb(48, 164, 108);"');
  });
  it("reads --pm-border used as a colour as the line colour, so the border stays visible", () => {
    expect(fixBorderVariable(".a{border:1.5px solid var(--pm-border)} .b{border:var(--pm-border)} .c{stroke: var(--pm-border)}"))
      .toBe(".a{border:1.5px solid var(--pm-line)} .b{border:var(--pm-border)} .c{stroke: var(--pm-line)}");
    expect(buildThemeCss(sanitizeTheme({ graphicStyle: "swiss" }))).toMatch(/--pm-line: [^;]+;/);
  });
  it("keeps valid rules and puts them in the CSS and the AI prompt", () => {
    expect(sanitizeRules({ titleSize: "40", subtitleSize: 5, headingFont: "x;}" })).toEqual({ titleSize: 40 });
    const theme = sanitizeTheme({ graphicStyle: "swiss", rules: { titleSize: 40, notes: "Une idée par slide" } });
    expect(buildThemeCss(theme)).toContain("font-size: 40px !important");
    const prompt = describeStyleSystem(theme);
    expect(prompt).toContain("slide titles 40px");
    expect(prompt).toContain("Une idée par slide");
  });
});
