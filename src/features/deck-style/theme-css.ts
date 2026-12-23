import type { BuiltInStyleId, DeckPalette, DeckRules, DeckTheme } from "../../core/model/deck-theme";

/**
 * The component catalog and the CSS of a theme. Injected first in every
 * slide (editor preview and exported HTML): slides built with these classes
 * and variables follow any graphic style and palette. Nothing here touches
 * html/body, so slides written without the catalog are not affected.
 */
export const COMPONENT_CATALOG = [
  { name: "pm-slide", use: "root of the slide: the whole canvas and its background" },
  { name: "pm-eyebrow", use: "small label above a title (chapter, section)" },
  { name: "pm-title", use: "main title (h1/h2); add pm-title-xl for a cover" },
  { name: "pm-subtitle", use: "subtitle or lead paragraph" },
  { name: "pm-text", use: "body text" },
  { name: "pm-card", use: "card: a block with its own surface; contains a pm-card-title and text" },
  { name: "pm-list", use: "bulleted list (ul/ol); pm-list-check for ticks" },
  { name: "pm-kpi", use: "key figure: pm-kpi-value (the number) + pm-kpi-label" },
  { name: "pm-quote", use: "quotation (blockquote) with an optional cite" },
  { name: "pm-image", use: "image or figure with rounded corners; img fills it (object-fit: cover); a placeholder inside carries data-pm-image" },
  { name: "pm-table", use: "data table" },
  { name: "pm-diagram", use: "inline SVG diagram: use currentColor and var(--pm-accent) for strokes and fills" },
  { name: "pm-tag", use: "small pill (category, date, status)" },
  { name: "pm-divider", use: "thin horizontal rule" },
  { name: "pm-grid-2 / pm-grid-3 / pm-grid-4", use: "equal columns with the theme gap" },
  { name: "pm-row / pm-stack", use: "horizontal / vertical flow with the theme gap" },
  { name: "pm-accent / pm-accent-2", use: "text in the accent colours" }
] as const;

export const THEME_VARIABLES = [
  "--pm-bg", "--pm-surface", "--pm-text", "--pm-muted", "--pm-accent", "--pm-accent-2",
  "--pm-border", "--pm-line", "--pm-radius", "--pm-shadow", "--pm-gap", "--pm-font-heading", "--pm-font-body"
] as const;

interface StyleTokens {
  radius: string;
  border: (palette: DeckPalette) => string;
  shadow: (palette: DeckPalette) => string;
  cardBackground: (palette: DeckPalette) => string;
  fontHeading: string;
  fontBody: string;
  headingWeight: number;
  headingTracking: string;
  extra: (palette: DeckPalette) => string;
}

const SANS = 'Inter, "Segoe UI", ui-sans-serif, system-ui, sans-serif';

const STYLES: Record<BuiltInStyleId, StyleTokens> = {
  minimalist: {
    radius: "10px",
    border: (p) => `1px solid ${mix(p.text, p.background, 0.12)}`,
    shadow: () => "none",
    cardBackground: (p) => p.surface,
    fontHeading: SANS,
    fontBody: SANS,
    headingWeight: 700,
    headingTracking: "-0.03em",
    extra: () => ""
  },
  glassmorphism: {
    radius: "22px",
    border: (p) => `1px solid ${rgba(p.surface, 0.55)}`,
    shadow: (p) => `0 18px 50px ${rgba(p.text, 0.16)}`,
    cardBackground: (p) => rgba(p.surface, 0.42),
    fontHeading: SANS,
    fontBody: SANS,
    headingWeight: 650,
    headingTracking: "-0.02em",
    extra: (p) => `
.pm-slide { background:
  radial-gradient(circle at 12% 18%, ${rgba(p.accent, 0.38)}, transparent 42%),
  radial-gradient(circle at 88% 82%, ${rgba(p.accent2, 0.32)}, transparent 46%),
  var(--pm-bg); }
.pm-card, .pm-kpi, .pm-quote, .pm-table { backdrop-filter: blur(18px) saturate(1.4); -webkit-backdrop-filter: blur(18px) saturate(1.4); }`
  },
  swiss: {
    radius: "0px",
    border: (p) => `2px solid ${p.text}`,
    shadow: () => "none",
    cardBackground: (p) => p.background,
    fontHeading: '"Helvetica Neue", Helvetica, Arial, sans-serif',
    fontBody: '"Helvetica Neue", Helvetica, Arial, sans-serif',
    headingWeight: 800,
    headingTracking: "-0.045em",
    extra: (p) => `
.pm-card { border-width: 0; border-top: 6px solid var(--pm-text); padding-top: 22px; }
.pm-eyebrow { color: var(--pm-accent-2); letter-spacing: 0.02em; text-transform: none; font-weight: 800; }
.pm-kpi-value { color: ${p.accent2}; }
.pm-divider { height: 4px; background: var(--pm-text); }`
  },
  neumorphism: {
    radius: "26px",
    border: () => "0 solid transparent",
    shadow: (p) => `12px 12px 28px ${shade(p.background, -0.14)}, -12px -12px 28px ${shade(p.background, 0.6)}`,
    cardBackground: (p) => p.background,
    fontHeading: '"Nunito", "Segoe UI", ui-rounded, system-ui, sans-serif',
    fontBody: '"Nunito", "Segoe UI", ui-rounded, system-ui, sans-serif',
    headingWeight: 750,
    headingTracking: "-0.02em",
    extra: (p) => `
.pm-tag { box-shadow: inset 3px 3px 7px ${shade(p.background, -0.12)}, inset -3px -3px 7px ${shade(p.background, 0.6)}; background: var(--pm-bg); border: 0; }
.pm-image { box-shadow: var(--pm-shadow); }`
  },
  brutalism: {
    radius: "0px",
    border: (p) => `3px solid ${p.text}`,
    shadow: (p) => `8px 8px 0 ${p.text}`,
    cardBackground: (p) => p.surface,
    fontHeading: '"Arial Black", "Helvetica Neue", Arial, sans-serif',
    fontBody: 'ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace',
    headingWeight: 900,
    headingTracking: "-0.02em",
    extra: (p) => `
.pm-title { text-transform: uppercase; }
.pm-kpi, .pm-tag { background: ${p.accent2}; color: ${readableOn(p.accent2, p)}; }
.pm-kpi .pm-kpi-label { color: inherit; }
.pm-kpi .pm-kpi-value { color: inherit; }
.pm-card-title { background: ${p.accent}; color: ${readableOn(p.accent, p)}; display: inline-block; padding: 2px 8px; }`
  }
};

function tokensOf(theme: DeckTheme): StyleTokens {
  if (theme.graphicStyle !== "custom") return STYLES[theme.graphicStyle];
  const custom = theme.custom;
  if (!custom) return STYLES.minimalist;
  // The variables are being defined: a value that uses one gets its colour.
  const value = (text: string) => (p: DeckPalette) => text
    .replace(/var\(\s*--pm-(bg|surface|text|muted|accent-2|accent)\s*(?:,[^()]*)?\)/g, (_, name: string) => p[VARIABLE_COLOURS[name]!]);
  return {
    radius: custom.radius,
    border: value(custom.border),
    shadow: value(custom.shadow),
    cardBackground: value(custom.cardBackground),
    fontHeading: custom.fontHeading,
    fontBody: custom.fontBody,
    headingWeight: custom.headingWeight,
    headingTracking: custom.headingTracking,
    // Decorations stay behind the content they decorate.
    extra: () => `
${custom.css}
.pm-slide, .pm-card, .pm-kpi, .pm-quote, .pm-title { isolation: isolate; }
.pm-card, .pm-kpi, .pm-quote, .pm-title { position: relative; }
:is(.pm-slide, .pm-card, .pm-kpi, .pm-quote, .pm-title)::before, :is(.pm-slide, .pm-card, .pm-kpi, .pm-quote, .pm-title)::after { z-index: -1; pointer-events: none; }`
  };
}

const VARIABLE_COLOURS: Record<string, "background" | "surface" | "text" | "muted" | "accent" | "accent2"> = {
  bg: "background", surface: "surface", text: "text", muted: "muted", accent: "accent", "accent-2": "accent2"
};

export function buildThemeCss(theme: DeckTheme): string {
  const p = theme.palette;
  const s = tokensOf(theme);
  return `:root {
  --pm-bg: ${p.background}; --pm-surface: ${s.cardBackground(p)}; --pm-text: ${p.text}; --pm-muted: ${p.muted};
  --pm-accent: ${p.accent}; --pm-accent-2: ${p.accent2};
  --pm-border: ${s.border(p)}; --pm-line: ${lineColor(s.border(p), p)}; --pm-radius: ${s.radius}; --pm-shadow: ${s.shadow(p)}; --pm-gap: 28px;
  --pm-font-heading: ${s.fontHeading}; --pm-font-body: ${s.fontBody};
}
.pm-slide { position: relative; box-sizing: border-box; width: 100%; height: 100%; min-height: 100vh; padding: 72px 96px;
  background: var(--pm-bg); color: var(--pm-text); font-family: var(--pm-font-body); font-size: 24px; line-height: 1.45; overflow: hidden; }
.pm-slide:where([data-pm-canvas="full"]) { padding: 0; }
.pm-slide *, .pm-slide *::before, .pm-slide *::after { box-sizing: border-box; }
.pm-eyebrow { margin: 0 0 14px; color: var(--pm-muted); font-size: 15px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; }
.pm-title { margin: 0 0 20px; font-family: var(--pm-font-heading); font-size: 54px; font-weight: ${s.headingWeight}; line-height: 1.06; letter-spacing: ${s.headingTracking}; color: var(--pm-text); }
.pm-title-xl { font-size: 84px; }
.pm-subtitle { margin: 0 0 24px; color: var(--pm-muted); font-size: 26px; line-height: 1.4; }
.pm-text { margin: 0 0 16px; font-size: 22px; color: var(--pm-text); }
.pm-card { padding: 26px 28px; border: var(--pm-border); border-radius: var(--pm-radius); background: var(--pm-surface); box-shadow: var(--pm-shadow); }
.pm-card-title { margin: 0 0 10px; font-family: var(--pm-font-heading); font-size: 26px; font-weight: ${s.headingWeight}; letter-spacing: ${s.headingTracking}; }
.pm-card p { margin: 0; color: var(--pm-muted); font-size: 18px; }
.pm-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 14px; }
.pm-list > li { position: relative; padding-left: 30px; font-size: 24px; }
.pm-list > li::before { content: ""; position: absolute; left: 4px; top: 0.6em; width: 10px; height: 10px; border-radius: ${theme.graphicStyle === "swiss" || theme.graphicStyle === "brutalism" ? "0" : "50%"}; background: var(--pm-accent); }
.pm-list-check > li::before { content: "✓"; top: 0; width: auto; height: auto; background: none; color: var(--pm-accent); font-weight: 800; }
.pm-kpi { display: flex; flex-direction: column; gap: 6px; padding: 24px 28px; border: var(--pm-border); border-radius: var(--pm-radius); background: var(--pm-surface); box-shadow: var(--pm-shadow); }
.pm-kpi-value { font-family: var(--pm-font-heading); font-size: 64px; font-weight: ${s.headingWeight}; line-height: 1; letter-spacing: ${s.headingTracking}; color: var(--pm-accent); }
.pm-kpi-label { color: var(--pm-muted); font-size: 18px; }
.pm-quote { margin: 0; padding: 28px 34px; border-left: 6px solid var(--pm-accent); border-radius: var(--pm-radius); background: var(--pm-surface); box-shadow: var(--pm-shadow); font-family: var(--pm-font-heading); font-size: 34px; line-height: 1.3; }
.pm-quote cite { display: block; margin-top: 14px; color: var(--pm-muted); font-family: var(--pm-font-body); font-size: 18px; font-style: normal; }
.pm-image { margin: 0; overflow: hidden; border-radius: var(--pm-radius); border: var(--pm-border); }
.pm-image img { display: block; width: 100%; height: 100%; object-fit: cover; }
.pm-table { width: 100%; border-collapse: separate; border-spacing: 0; overflow: hidden; border: var(--pm-border); border-radius: var(--pm-radius); background: var(--pm-surface); box-shadow: var(--pm-shadow); font-size: 19px; }
.pm-table th, .pm-table td { padding: 12px 16px; text-align: left; border-bottom: 1px solid ${mix(p.text, p.background, 0.12)}; }
.pm-table th { color: var(--pm-muted); font-size: 15px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
.pm-table tr:last-child td { border-bottom: 0; }
.pm-diagram { color: var(--pm-text); }
.pm-diagram svg { display: block; width: 100%; height: 100%; overflow: visible; }
.pm-tag { display: inline-block; padding: 5px 12px; border: var(--pm-border); border-radius: 999px; background: var(--pm-surface); color: var(--pm-muted); font-size: 14px; font-weight: 700; }
.pm-divider { height: 1px; margin: 24px 0; border: 0; background: ${mix(p.text, p.background, 0.16)}; }
.pm-grid-2, .pm-grid-3, .pm-grid-4 { display: grid; gap: var(--pm-gap); }
.pm-grid-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.pm-grid-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.pm-grid-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.pm-row { display: flex; gap: var(--pm-gap); align-items: center; }
.pm-stack { display: flex; flex-direction: column; gap: calc(var(--pm-gap) * 0.6); }
.pm-accent { color: var(--pm-accent); }
.pm-accent-2 { color: var(--pm-accent-2); }
${s.extra(p)}
${rulesCss(theme.rules)}
${MOTION_KIT_CSS}`;
}

/** The presentation rules win over the graphic style (sizes in slide pixels). */
function rulesCss(rules: DeckRules | undefined): string {
  if (!rules) return "";
  const lines: string[] = ["/* Presentation rules */"];
  if (rules.headingFont || rules.bodyFont) {
    lines.push(`:root { ${rules.headingFont ? `--pm-font-heading: ${rules.headingFont};` : ""} ${rules.bodyFont ? `--pm-font-body: ${rules.bodyFont};` : ""} }`);
  }
  // !important: the rules win over each slide's own CSS. A size set by hand on
  // one text (A−/A+ in the preview) is written inline with !important and wins.
  if (rules.titleSize) lines.push(`:is(.pm-title, .pm-title-xl, h1, [class~="title"], [class~="slide-title"]) { font-size: ${rules.titleSize}px !important; }`);
  if (rules.subtitleSize) lines.push(`:is(.pm-subtitle, h1 + p, [class~="subtitle"], [class~="slide-subtitle"]) { font-size: ${rules.subtitleSize}px !important; }`);
  if (rules.bodySize) lines.push(`:is(.pm-text, .pm-list > li) { font-size: ${rules.bodySize}px !important; }`);
  if (rules.headingFont) lines.push(`:is(h1, h2, h3, .pm-title, .pm-title-xl, [class~="title"]) { font-family: ${rules.headingFont} !important; }`);
  if (rules.bodyFont) lines.push(`:is(.pm-slide, body) { font-family: ${rules.bodyFont} !important; }`);
  return lines.join("\n");
}

/** The rules as mandatory instructions for the AI. */
export function describeRules(rules: DeckRules | undefined): string {
  if (!rules) return "";
  const parts: string[] = [];
  if (rules.titleSize) parts.push(`slide titles ${rules.titleSize}px (use .pm-title, never another size for titles)`);
  if (rules.subtitleSize) parts.push(`subtitles ${rules.subtitleSize}px (.pm-subtitle)`);
  if (rules.bodySize) parts.push(`body text ${rules.bodySize}px (.pm-text, .pm-list)`);
  if (rules.headingFont) parts.push(`heading font ${rules.headingFont}`);
  if (rules.bodyFont) parts.push(`body font ${rules.bodyFont}`);
  const lines: string[] = [];
  if (parts.length) lines.push("PRESENTATION RULES set by the user (mandatory on every slide; the theme already applies them, do not override them in your CSS): " + parts.join("; ") + ".");
  if (rules.notes) lines.push("The user's own rules for the whole presentation (mandatory):\n" + rules.notes);
  return lines.join("\n");
}

/**
 * Animation kit shared by every graphic style. Entrances play when the slide
 * opens, or when their step is revealed; ambient loops run continuously.
 * Everything stops for people who ask their system to reduce motion.
 */
export const MOTION_KIT: ReadonlyArray<{ name: string; use: string }> = [
  { name: "pm-anim-rise", use: "entrance: rises, sharpens (blur → clear) and fades in" },
  { name: "pm-anim-fade", use: "entrance: fades in" },
  { name: "pm-anim-zoom", use: "entrance: grows from 94 % and fades in" },
  { name: "pm-anim-slide", use: "entrance: slides in from the left" },
  { name: "pm-anim-grow-x", use: "entrance: grows from the left edge (bars, progress, timelines)" },
  { name: "pm-anim-grow-y", use: "entrance: grows from the bottom edge (columns of a chart)" },
  { name: "pm-anim-draw", use: "entrance on an <svg>: its path/line/polyline/circle/rect strokes draw themselves — give each shape pathLength=\"1\"" },
  { name: "pm-anim-float", use: "ambient loop: floats slowly up and down (6 s, 13 px)" },
  { name: "pm-anim-drift", use: "ambient loop: drifts diagonally (5 s) — pair it with pm-anim-float on neighbours so they move out of phase" },
  { name: "pm-anim-hover", use: "ambient loop: a card hovering, with a slight tilt (cards, phones, tickets)" },
  { name: "pm-anim-breathe", use: "ambient loop: very slow vertical drift for a faint background motif (8 s)" },
  { name: "pm-anim-pulse", use: "ambient loop: soft pulse in opacity and size (dots, markers, a key point)" },
  { name: "pm-anim-orbit", use: "ambient loop: slow full rotation, 28 s (rings, dotted orbits, cycles); pm-anim-orbit-slow = 42 s" },
  { name: "pm-anim-wave", use: "ambient loop on a container: its children bars rise and fall in a wave (audio, activity)" },
  { name: "pm-anim-flow", use: "ambient loop on an <svg> or a shape: dashed strokes flow along their path (connections, data flows)" },
  { name: "pm-anim-travel", use: "ambient loop: the element (a small dot) travels along a path — set style=\"offset-path: path('M… C…')\" with the same d as the visible line it follows" },
  { name: "pm-anim-glow", use: "ambient loop: accent glow breathing" },
  { name: "pm-delay-1 … pm-delay-6", use: "stagger: delays the animation by 1 to 6 × 120 ms (on loops, it shifts the phase)" },
  { name: "pm-tilt", use: "static depth: a mock-up window or dashboard seen in slight 3D perspective" },
  { name: "pm-soft-shadow", use: "static depth: a large, soft, low-contrast shadow for floating cards" }
];

const MOTION_KIT_CSS = `
:root { --pm-ease: cubic-bezier(.2, .8, .2, 1); --pm-enter: 720ms; }
@keyframes pm-k-rise { from { opacity: 0; transform: translateY(22px) scale(.985); filter: blur(4px); } to { opacity: 1; transform: none; filter: none; } }
@keyframes pm-k-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes pm-k-zoom { from { opacity: 0; transform: scale(.94); filter: blur(3px); } to { opacity: 1; transform: none; filter: none; } }
@keyframes pm-k-slide { from { opacity: 0; transform: translateX(-40px); filter: blur(3px); } to { opacity: 1; transform: none; filter: none; } }
@keyframes pm-k-grow-x { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes pm-k-grow-y { from { transform: scaleY(0); } to { transform: scaleY(1); } }
@keyframes pm-k-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes pm-k-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-13px); } }
@keyframes pm-k-drift { 0%, 100% { transform: translate(0, 0); } 50% { transform: translate(8px, -9px); } }
@keyframes pm-k-hover { 0%, 100% { transform: translateY(0) rotate(-2deg); } 50% { transform: translateY(-12px) rotate(1deg); } }
@keyframes pm-k-breathe { from { transform: translateY(0); } to { transform: translateY(-10px); } }
@keyframes pm-k-pulse { 0%, 100% { opacity: .55; transform: scale(.96); } 50% { opacity: 1; transform: scale(1.05); } }
@keyframes pm-k-orbit { to { transform: rotate(360deg); } }
@keyframes pm-k-wave { 0%, 100% { transform: scaleY(.5); } 50% { transform: scaleY(1.15); } }
@keyframes pm-k-flow { to { stroke-dashoffset: -42; } }
@keyframes pm-k-travel { 0% { offset-distance: 0%; opacity: 0; } 10%, 90% { opacity: 1; } 100% { offset-distance: 100%; opacity: 0; } }
@keyframes pm-k-glow { 0%, 100% { box-shadow: 0 0 0 0 transparent; } 50% { box-shadow: 0 0 0 10px color-mix(in srgb, var(--pm-accent) 22%, transparent); } }
.pm-anim-rise { animation: pm-k-rise var(--pm-enter) var(--pm-ease) both; }
.pm-anim-fade { animation: pm-k-fade var(--pm-enter) ease both; }
.pm-anim-zoom { animation: pm-k-zoom var(--pm-enter) var(--pm-ease) both; }
.pm-anim-slide { animation: pm-k-slide var(--pm-enter) var(--pm-ease) both; }
.pm-anim-grow-x { transform-origin: left center; animation: pm-k-grow-x 900ms var(--pm-ease) both; }
.pm-anim-grow-y { transform-origin: center bottom; animation: pm-k-grow-y 900ms var(--pm-ease) both; }
.pm-anim-draw :is(path, line, polyline, polygon, circle, ellipse, rect) { stroke-dasharray: 1; stroke-dashoffset: 1; animation: pm-k-draw 1400ms var(--pm-ease) forwards; animation-delay: inherit; }
.pm-anim-float { animation: pm-k-float 6s ease-in-out infinite; }
.pm-anim-drift { animation: pm-k-drift 5s ease-in-out infinite; }
.pm-anim-hover { animation: pm-k-hover 5s ease-in-out infinite; }
.pm-anim-breathe { animation: pm-k-breathe 8s ease-in-out infinite alternate; }
.pm-anim-pulse { transform-box: fill-box; transform-origin: center; animation: pm-k-pulse 3.8s ease-in-out infinite; }
.pm-anim-orbit, .pm-anim-orbit-slow { transform-box: fill-box; transform-origin: center; animation: pm-k-orbit 28s linear infinite; }
.pm-anim-orbit-slow { animation-duration: 42s; }
.pm-anim-wave > * { transform-box: fill-box; transform-origin: center; animation: pm-k-wave 1.15s ease-in-out infinite; }
.pm-anim-wave > :nth-child(2n) { animation-delay: .15s; } .pm-anim-wave > :nth-child(3n) { animation-delay: .3s; }
.pm-anim-flow:is(path, line, polyline), .pm-anim-flow :is(path, line, polyline) { stroke-dasharray: 12 12; animation: pm-k-flow 3.4s linear infinite; }
.pm-anim-travel { offset-rotate: 0deg; animation: pm-k-travel 6s ease-in-out infinite; }
.pm-anim-glow { animation: pm-k-glow 3s ease-in-out infinite; }
.pm-delay-1 { animation-delay: 120ms; } .pm-delay-2 { animation-delay: 240ms; } .pm-delay-3 { animation-delay: 360ms; }
.pm-delay-4 { animation-delay: 480ms; } .pm-delay-5 { animation-delay: 600ms; } .pm-delay-6 { animation-delay: 720ms; }
.pm-tilt { transform: perspective(900px) rotateY(-6deg) rotateX(2deg); }
.pm-soft-shadow { box-shadow: 0 18px 40px color-mix(in srgb, var(--pm-text) 13%, transparent); }
/* An entrance inside a hidden step waits for its step: it plays when the step is revealed. */
.pm-step-hidden:is([class*="pm-anim-"]), .pm-step-hidden [class*="pm-anim-"], .pm-step-hidden [class*="pm-anim-"] * { animation: none !important; }
@media (prefers-reduced-motion: reduce) { [class*="pm-anim-"], [class*="pm-anim-"] * { animation: none !important; stroke-dashoffset: 0 !important; } .pm-anim-travel { display: none; } }
`;

/** Description of the style system for the AI prompts. */
export function describeStyleSystem(theme: DeckTheme): string {
  return [
    `Graphic style: ${theme.custom ? `${theme.custom.name}${theme.custom.description ? ` (${theme.custom.description})` : ""}` : theme.graphicStyle}. Palette: background ${theme.palette.background}, surface ${theme.palette.surface}, text ${theme.palette.text}, muted ${theme.palette.muted}, accent ${theme.palette.accent}, second accent ${theme.palette.accent2}.`,
    "PMaker injects the theme stylesheet into every slide. Build the slide ONLY with these catalog components and variables, so that changing the graphic style or the palette restyles it automatically:",
    ...COMPONENT_CATALOG.map((component) => `- .${component.name}: ${component.use}`),
    "- CSS variables. Colours: --pm-bg (slide background), --pm-surface (cards), --pm-text, --pm-muted, --pm-accent, --pm-accent-2, --pm-line (colour of thin lines and borders). Others: --pm-border is a COMPLETE border (width, style and colour): write border: var(--pm-border), never \"1px solid var(--pm-border)\" — for your own border width or style use the colour var(--pm-line). --pm-radius, --pm-shadow (a complete box-shadow), --pm-gap, --pm-font-heading, --pm-font-body.",
    "Rules: the outermost element is <main class=\"pm-slide\">. Use var(--pm-…) for every colour, font, radius, border and shadow: never hard-code colours or font families. Use the catalog classes for texts, cards, tags and figures, and do not redefine them. Illustrations (SVG diagrams, charts, curves, schematics, mock-ups) are yours to draw freely with your own CSS and SVG, coloured only with the variables above.",
    "Give every top-level block of the slide (title group, each card, list, figure, chart…) a unique data-pm-block=\"short-id\" attribute: PMaker uses it to let people edit one block at a time.",
    "ANIMATION KIT (pure CSS, already in the theme; combine classes freely):",
    ...MOTION_KIT.map((entry) => `- .${entry.name}: ${entry.use}`),
    "Each animated illustration or animated group is its own block, with an id starting with anim- (data-pm-block=\"anim-orbit\", \"anim-flow\"…) so it can be changed on its own. If you write your own @keyframes, name them after the block (e.g. @keyframes anim-orbit-spin) and animate only transform, opacity, filter, offset-distance or stroke properties.",
    describeRules(theme.rules),
    "Step reveals (data-step) already animate with a soft rise and blur: never put pm-anim-* classes on the data-step element itself, put them on its children."
  ].join("\n");
}

/** Colour part of a border shorthand ("1px solid #ddd" → "#ddd"). */
function lineColor(border: string, palette: DeckPalette): string {
  return border.match(/\b(?:solid|dashed|dotted|double)\s+(.+)$/)?.[1]?.trim() || palette.muted;
}

/**
 * --pm-border is a complete border; used as a colour ("2px solid var(--pm-border)")
 * the whole declaration becomes invalid and the border disappears. Such uses are
 * read as the line colour, in slides already written too.
 */
export function fixBorderVariable(css: string): string {
  return css
    .replace(/\b(solid|dashed|dotted|double)(\s+)var\(\s*--pm-border\s*\)/g, "$1$2var(--pm-line)")
    .replace(/((?:border(?:-(?:top|right|bottom|left))?-color|outline-color|stroke|fill|color|background(?:-color)?)\s*[:=]\s*["']?)var\(\s*--pm-border\s*\)/g, "$1var(--pm-line)");
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((index) => Number.parseInt(value.slice(index, index + 2), 16)) as [number, number, number];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function mix(foreground: string, background: string, amount: number): string {
  const f = hexToRgb(foreground);
  const b = hexToRgb(background);
  const channel = (index: number) => Math.round(b[index]! + (f[index]! - b[index]!) * amount);
  return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
}

/** Lighter (amount > 0, towards white) or darker (amount < 0, towards black). */
function shade(hex: string, amount: number): string {
  const target = amount > 0 ? 255 : 0;
  const ratio = Math.abs(amount);
  const [r, g, b] = hexToRgb(hex).map((channel) => Math.round(channel + (target - channel) * ratio));
  return `rgb(${r}, ${g}, ${b})`;
}

function readableOn(background: string, palette: DeckPalette): string {
  const [r, g, b] = hexToRgb(background);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? palette.text : "#FFFFFF";
}

/** Body font of the deck's graphic style, used by header and footer bands. */
export function themeBodyFont(theme: DeckTheme): string {
  return tokensOf(theme).fontBody;
}
