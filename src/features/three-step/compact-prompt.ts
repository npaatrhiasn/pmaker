import type { SlideContent } from "../../core/model/deck-content";
import type { AiPromptContext } from "../ai-prompt/prompt-builder";
import type { AnimationChoice } from "../ai-prompt/animation-control";
import { languageName } from "./creation-prompts";

/**
 * Design prompt for the copy/paste route, written for free chat models
 * (ChatGPT free…): short, content first, one proven layout (an illustration with
 * numbered markers + numbered notes), a skeleton to fill in and a checklist.
 * Tested against the long prompt on the same slide: clearer, lighter slides.
 */
export function buildCompactDesignPrompt(input: {
  content: SlideContent;
  context: AiPromptContext;
  language: string | undefined;
  animation: AnimationChoice;
  rules: string;
}): string {
  const { content, context, animation } = input;
  const { width, height } = context.slideSize;
  const points = content.points.slice(0, 4);
  const cover = points.length === 0;
  const steps = animation.steps && !cover;
  const language = languageName(input.language);
  const palette = /^Graphic style:.*$/m.exec(context.styleSystem ?? "")?.[0] ?? "";
  const reserved = context.layoutConstraints.reservedAreas.map(({ safeArea: a }) =>
    `x ${Math.round(a.x)}–${Math.round(a.x + a.width)}, y ${Math.round(a.y)}–${Math.round(a.y + a.height)}`);
  const eyebrow = context.chapterTitle && context.chapterTitle !== content.title ? context.chapterTitle : "";
  const source = content.data.join(" · ");

  const motion = [
    "Motion: none. The slide is static (no animation, no script).",
    "Motion: light. Gentle CSS entrances only (the pm-anim-* classes); no loop, no script.",
    "Motion: one meaningful loop in the illustration (4–8 s, calm, with a pause) that shows the idea happening: a level rising, a gap closing, a dot travelling along a path. A moving element never passes over a text.",
    "Motion: one meaningful loop in the illustration (4–8 s, calm, with a pause) that shows the idea happening, plus one secondary detail (a value counting up, a part pulsing softly). A moving element never passes over a text."
  ][animation.level];

  const notes = points.map((_, index) => {
    const n = index + 1;
    return `    <li class="note"${steps ? ` data-step="${n}"` : ""}><i class="badge">${n}</i><b>…</b><span>…</span></li>`;
  });

  return [
    "You are a senior presentation designer who also writes clean HTML/CSS/SVG. Design ONE slide that looks like it was made by a top design studio: one strong visual idea, very few words, calm and precise motion.",
    "",
    "=== 1. THE CONTENT (keep every fact, add none) ===",
    `Presentation: ${context.deckTitle} — slide ${context.slidePosition} of ${context.totalSlides}${context.chapterTitle ? ` — chapter "${context.chapterTitle}"` : ""}`,
    `Title: ${content.title}`,
    content.brief ? `Intent: ${content.brief}` : "",
    points.length ? "What the audience must understand:" : "",
    ...points.map((point) => `- ${point}`),
    source ? `Exact data (show it exactly, discreetly if it is a source): ${source}` : "",
    `Language of the slide: ${language}.`,
    "",
    "=== 2. HOW TO THINK (write this BEFORE the code, 6 lines max) ===",
    "a) The one sentence the audience must remember.",
    "b) Three very different VISUAL METAPHORS for this idea (two paths that split, a scale tipping, a staircase, a funnel, a bridge over a gap, a timeline, a mini user interface…). Never \"cards in a grid\".",
    "c) The one you keep: what is drawn, and what MOVES in it to show the idea happening.",
    cover ? "d) How the title and the illustration share the slide." : `d) The ${points.length} key places of the drawing that the ${points.length} numbered notes will explain.`,
    "",
    "=== 3. WHAT A GREAT SLIDE LOOKS LIKE HERE ===",
    cover
      ? "- A cover-like slide: a big title (.pm-title pm-title-xl), an optional one-line subtitle, and one illustration that sets the theme. Nothing else."
      : [
          `- Left: one illustration (SVG, about 740 × 440 px). It is ONE connected scene, not separate pieces: its parts are joined by the paths or lines of the drawing, and it reads like a story from left to right.`,
          "- Inside the SVG: a short label (2–4 words) beside each path and shape, and small numbered markers (circles with 1, 2, 3… in var(--pm-accent)) on the key places of the story. Nothing in the drawing is unexplained decoration.",
          `- Right: ${points.length} numbered notes (NOT a bullet list): each note = the same number badge + a bold 3–5-word heading + one line of detail (≤ 10 words). Note N explains marker N, and together the notes cover every key point. Notes are separated by a thin var(--pm-line) rule, no cards, no bullet dots.`,
          steps ? "- Steps: step N reveals the part of the drawing for marker N (path + labels + marker) AND note N, at the same time: give both data-step=\"N\". Before step 1, only the starting part of the drawing is visible." : ""
        ].filter(Boolean).join("\n"),
    `- ${motion}`,
    "- Labels never touch a path, a marker or another label (16 px clear). Plenty of empty space, aligned edges, nothing cut off.",
    "",
    "=== 4. TECHNICAL RULES (all mandatory) ===",
    `Canvas ${width}×${height} px, html/body margin 0, overflow hidden. One complete HTML document, all CSS/JS inline, no external resources (no CDN, no fonts, no images).`,
    "Root element: <main class=\"pm-slide\"> (the theme stylesheet is injected automatically; it gives .pm-slide its size and background).",
    "Theme classes for HTML text: .pm-eyebrow, .pm-title (do not resize it), .pm-subtitle, .pm-text, .pm-tag (small pill). SVG labels: <text> with font-family var(--pm-font-body), font-size 18–22px, fill var(--pm-text) or var(--pm-muted).",
    palette ? `${palette} Use these colours ONLY through the CSS variables below, never as hex codes:` : "Colours: ONLY these CSS variables, never hex codes:",
    "  var(--pm-bg) background · var(--pm-surface) cards/white · var(--pm-text) main text · var(--pm-muted) secondary text · var(--pm-accent) main accent · var(--pm-accent-2) second accent · var(--pm-line) thin lines.",
    "  Borders: \"border: 1.5px solid var(--pm-line)\" (NOT var(--pm-border) inside a border shorthand). Fonts: var(--pm-font-heading), var(--pm-font-body). Radius: var(--pm-radius).",
    input.rules,
    steps
      ? "Steps: data-step=\"N\" on the elements of step N (the tool reveals one step per click — write NO JavaScript for steps, NO opacity:0 on them). Elements without data-step are always visible."
      : "",
    "Blocks: give each top-level block a unique data-pm-block=\"…\" (title, the illustration = data-pm-block=\"anim-…\", notes, source).",
    "Editable drawing: the person clicks a part of the illustration, then a label, to move or edit it. So group each part of the story in its own <g> (its shapes + its <text> labels together), write every label as a real <text> element (never as a path), put each numbered marker (its circle + its number) in its own <g>, keep a moving element (dot, cursor) in its own <g>, and never put pointer-events: none on the drawing.",
    animation.level > 0 ? "Ready-made animation classes (optional): .pm-anim-rise, .pm-anim-fade, .pm-anim-draw (on an <svg>: strokes draw themselves; give each shape pathLength=\"1\"), .pm-anim-pulse, .pm-anim-flow (dashed strokes flow), .pm-delay-1 … .pm-delay-6. Never on a data-step element itself, only on its children." : "",
    animation.level > 1 ? "Your own animation: CSS @keyframes, or a small requestAnimationFrame loop for the illustration only. Never setTimeout/setInterval, no buttons, no click or key handlers." : "No buttons, no click or key handlers, no setTimeout/setInterval.",
    reserved.length ? `Keep these areas empty (a counter or band is drawn there): ${reserved.join("; ")}.` : "",
    "",
    "=== 5. SKELETON TO START FROM ===",
    "```html",
    "<!doctype html>",
    `<html lang="${(input.language ?? "en").split("-")[0] || "en"}"><head><meta charset="utf-8"><title>${escapeHtml(content.title)}</title>`,
    "<style>",
    `  html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; }`,
    "  .pm-slide { position: relative; }",
    "  .head { position: absolute; left: 80px; top: 64px; width: 1120px; }",
    ...(cover
      ? ["  .art { position: absolute; left: 640px; top: 140px; width: 560px; height: 440px; margin: 0; }", "  .art svg { width: 100%; height: 100%; overflow: visible; }"]
      : [
          "  .art  { position: absolute; left: 60px; top: 190px; width: 740px; height: 440px; margin: 0; }",
          "  .art svg { width: 100%; height: 100%; overflow: visible; }",
          "  .art text { font-family: var(--pm-font-body); font-size: 19px; fill: var(--pm-text); }",
          "  .notes { position: absolute; left: 840px; top: 200px; width: 370px; margin: 0; padding: 0; list-style: none; }",
          `  .note { display: grid; grid-template-columns: 36px 1fr; gap: 4px 14px; padding: ${points.length > 3 ? 12 : 18}px 0; border-top: 1px solid var(--pm-line); }`,
          "  .note:first-child { border-top: 0; }",
          "  .badge { grid-row: span 2; width: 32px; height: 32px; border-radius: 50%; background: var(--pm-accent); color: var(--pm-surface); font: 700 16px/32px var(--pm-font-heading); font-style: normal; text-align: center; }",
          "  .note b { font-family: var(--pm-font-heading); font-size: 22px; color: var(--pm-text); }",
          "  .note span { font-size: 18px; line-height: 1.35; color: var(--pm-muted); }"
        ]),
    source ? "  .source { position: absolute; left: 80px; top: 664px; margin: 0; font-size: 15px; color: var(--pm-muted); }" : "",
    "</style></head>",
    "<body>",
    "<!-- DESIGN: layout=…, metaphor=…, motion=… -->",
    "<main class=\"pm-slide\">",
    "  <header class=\"head\" data-pm-block=\"title\">",
    eyebrow ? `    <p class="pm-eyebrow">${escapeHtml(eyebrow)}</p>` : "",
    `    <h2 class="pm-title${cover ? " pm-title-xl" : ""}">${escapeHtml(content.title)}</h2>`,
    "  </header>",
    `  <figure class="art" data-pm-block="anim-…"><svg viewBox="0 0 ${cover ? "560 440" : "740 440"}"> <!-- the drawing and its labels${steps ? "; the part for marker N in <g data-step=\"N\">" : ""} --> </svg></figure>`,
    ...(cover ? [] : ["  <ol class=\"notes\" data-pm-block=\"notes\">", ...notes, "  </ol>"]),
    source ? `  <p class="source" data-pm-block="source">${escapeHtml(source)}</p>` : "",
    "</main>",
    animation.level > 1 ? "<script>/* optional: one requestAnimationFrame loop for the illustration */</script>" : "",
    "</body></html>",
    "```",
    "Move or resize the areas if your idea needs it, but keep the structure.",
    "",
    "=== 6. CHECK BEFORE ANSWERING ===",
    `□ The illustration explains the idea on its own. □ Every line and shape has a label${cover ? "" : " or a numbered marker"}. □ No label touches a path, a marker or another label. □ Every text is inside ${width}×${height} and ≥ 40 px from the edges. □ Only var(--pm-…) colours. □ No bullet list. □ The HTML is complete (ends with </html>).`,
    "",
    "=== 7. ANSWER FORMAT ===",
    "First your 6 lines of thinking (section 2), then ONE ```html code block with the complete document. Nothing after the code block."
  ].filter(Boolean).join("\n").replace(/\n(=== )/g, "\n\n$1");
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
