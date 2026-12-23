import type { PresentationLayoutConstraints } from "../../core/use-cases/presentation-overlays";

/**
 * Checks a generated slide before it is accepted: what the HTML must not
 * contain (navigation of its own, network resources) and, once laid out in
 * a hidden frame, text that leaves the canvas, is cut off or covers the
 * reserved area of a general overlay. Messages are in English: they are
 * written for the repair prompt.
 */
export interface SlideIssue {
  kind: "navigation" | "network" | "outside" | "clipped" | "overlay" | "collision";
  message: string;
}

export function findStaticSlideIssues(html: string): SlideIssue[] {
  const issues: SlideIssue[] = [];
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
  if (/\b(?:setInterval|requestAnimationFrame\s*\(\s*(?:next|advance)(?:Slide|Step)?\b)/i.test(withoutComments)) {
    issues.push({ kind: "navigation", message: "The slide runs a timer (setInterval) to move through its content. Remove it: PMaker reveals content with data-step only." });
  }
  const buttons = [...withoutComments.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gi)]
    .map((match) => stripTags(match[1] ?? "").trim())
    .filter((label) => /^(?:[‹›<>←→↺⟲]|suivant|précédent|next|previous|prev|replay|rejouer|successivo|precedente)\b/i.test(label) || /[‹›↺]/.test(label));
  if (buttons.length) {
    issues.push({ kind: "navigation", message: `The slide has its own navigation buttons (${buttons.slice(0, 3).join(", ")}). Remove them: PMaker moves through steps and slides itself.` });
  }
  const remote = [...withoutComments.matchAll(/\b(?:src|href)\s*=\s*["'](https?:)?\/\/[^"']+["']/gi)].length +
    [...withoutComments.matchAll(/@import\s+url\(\s*["']?https?:/gi)].length;
  if (remote) {
    issues.push({ kind: "network", message: "The slide loads resources from the internet (fonts, scripts or images). Remove them so it works offline." });
  }
  return issues;
}

/**
 * Lays the slide out in a hidden frame (scripts disabled) and measures its text.
 * Pass the slide with the deck theme and its media embedded: without them the
 * fonts, sizes and card backgrounds are not those the reader sees.
 */
export async function measureSlideIssues(
  html: string,
  constraints: PresentationLayoutConstraints
): Promise<SlideIssue[]> {
  const { width, height } = constraints.slideSize;
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-${width + 4000}px;top:0;width:${width}px;height:${height}px;border:0;visibility:hidden;pointer-events:none`;
  try {
    const loaded = new Promise<void>((resolve) => {
      frame.addEventListener("load", () => resolve(), { once: true });
      window.setTimeout(resolve, 4000);
    });
    frame.srcdoc = html;
    document.body.append(frame);
    await loaded;
    const doc = frame.contentDocument;
    if (!doc?.body) return [];
    try {
      await doc.fonts?.ready;
    } catch {
      // Fonts are not essential to the measure.
    }
    // Measure the slide at rest, not in the middle of an animation.
    const settle = doc.createElement("style");
    settle.textContent = "*, *::before, *::after { animation: none !important; transition: none !important; }";
    doc.head.append(settle);
    return measureDocument(doc, constraints);
  } finally {
    frame.remove();
  }
}

export function measureDocument(doc: Document, constraints: PresentationLayoutConstraints): SlideIssue[] {
  const { width, height } = constraints.slideSize;
  const view = doc.defaultView;
  if (!view) return [];
  const issues: SlideIssue[] = [];
  const seen = new Set<string>();
  const tolerance = 2;

  const placed: Array<{ element: HTMLElement; label: string; rect: DOMRect }> = [];
  const elements = [...doc.body.querySelectorAll<HTMLElement>("*")].filter((element) => {
    if (element.closest("[aria-hidden='true'], script, style, template, noscript")) return false;
    return [...element.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? "").trim().length > 0);
  });

  for (const element of elements) {
    const style = view.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const label = describe(element);

    if (rect.left < -tolerance || rect.top < -tolerance || rect.right > width + tolerance || rect.bottom > height + tolerance) {
      add("outside", `The text “${label}” goes outside the ${width}×${height} canvas (box ${box(rect)}).`);
      continue;
    }

    const clip = findClippingAncestor(element, rect, view);
    if (clip) {
      add("clipped", `The text “${label}” is cut off by its container (${clip}). Shorten it or give it more room.`);
      continue;
    }

    for (const area of constraints.reservedAreas) {
      const safe = area.safeArea;
      if (rect.right > safe.x && rect.left < safe.x + safe.width && rect.bottom > safe.y && rect.top < safe.y + safe.height) {
        add("overlay", `The text “${label}” covers the reserved area of the ${area.overlayType} overlay (x ${Math.round(safe.x)}–${Math.round(safe.x + safe.width)}, y ${Math.round(safe.y)}–${Math.round(safe.y + safe.height)}).`);
        break;
      }
    }
    placed.push({ element, label, rect: inkBox(element) ?? rect });
  }
  for (const message of findCollisions(doc, placed, view)) add("collision", message);
  return issues;

  function add(kind: SlideIssue["kind"], message: string): void {
    if (seen.has(message) || issues.length >= 12) return;
    seen.add(message);
    issues.push({ kind, message });
  }
}

const MAX_COLLISIONS = 6;
const SHAPES = "path, line, polyline, polygon, circle, ellipse, rect";

/**
 * Texts that touch another text, or that a line or a small shape of a drawing
 * (marker, icon, dot) runs over. Measured on the slide at rest, all steps shown.
 */
function findCollisions(doc: Document, texts: Array<{ element: HTMLElement; label: string; rect: DOMRect }>, view: Window): string[] {
  const found: string[] = [];
  const inset = 2;
  const overlaps = (a: DOMRect, b: DOMRect, margin = 0): boolean =>
    a.left + inset < b.right + margin && b.left + inset < a.right + margin && a.top + inset < b.bottom + margin && b.top + inset < a.bottom + margin;

  for (let i = 0; i < texts.length && found.length < MAX_COLLISIONS; i += 1) {
    for (let j = i + 1; j < texts.length && found.length < MAX_COLLISIONS; j += 1) {
      const a = texts[i]!;
      const b = texts[j]!;
      if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
      if (overlaps(a.rect, b.rect, 4)) {
        found.push(`The texts “${a.label}” and “${b.label}” overlap (${box(a.rect)} and ${box(b.rect)}). Move one of them so that at least 12 px separate them.`);
      }
    }
  }

  const shapes = [...doc.querySelectorAll<SVGGraphicsElement>(SHAPES)].filter((shape) => {
    if (shape.closest("defs, clipPath, mask, marker, pattern, symbol, [aria-hidden='true']")) return false;
    const style = view.getComputedStyle(shape);
    return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0.15;
  });
  for (const text of texts) {
    if (found.length >= MAX_COLLISIONS) break;
    // A number written on its own badge (a filled circle holding it) sits on purpose over the drawing.
    if (shapes.some((shape) => holds(shape, text.rect, view))) continue;
    for (const shape of shapes) {
      if (text.element.contains(shape)) continue;
      const hit = shapeHit(shape, text.rect, view);
      if (hit) {
        found.push(`The text “${text.label}” (${box(text.rect)}) is covered by ${hit} of the drawing. Move the label at least 16 px away from the shapes and lines, or move the shape.`);
        break;
      }
    }
  }
  return found;
}

function holds(shape: SVGGraphicsElement, text: DOMRect, view: Window): boolean {
  const bounds = shape.getBoundingClientRect();
  return view.getComputedStyle(shape).fill !== "none" && bounds.width * bounds.height < 6400 &&
    bounds.left <= text.left + 1 && bounds.top <= text.top + 1 && bounds.right >= text.right - 1 && bounds.bottom >= text.bottom - 1;
}

/** Describes how a drawing shape covers the text box, or undefined. */
function shapeHit(shape: SVGGraphicsElement, text: DOMRect, view: Window): string | undefined {
  const style = view.getComputedStyle(shape);
  const stroked = style.stroke !== "none" && parseFloat(style.strokeWidth) > 0 && Number(style.strokeOpacity) > 0.15;
  const filled = style.fill !== "none" && Number(style.fillOpacity) > 0.15;
  const bounds = shape.getBoundingClientRect();
  if (!bounds.width && !bounds.height) return undefined;
  // A background or card behind the text is not a collision.
  if (bounds.left <= text.left + 1 && bounds.top <= text.top + 1 && bounds.right >= text.right - 1 && bounds.bottom >= text.bottom - 1) return undefined;
  const inner = { left: text.left + 2, right: text.right - 2, top: text.top + 2, bottom: text.bottom - 2 };
  const crosses = bounds.left < inner.right && bounds.right > inner.left && bounds.top < inner.bottom && bounds.bottom > inner.top;
  if (!crosses) return undefined;

  // Small filled shapes: markers, dots, icons.
  if (filled && bounds.width * bounds.height < 6400) return `a ${shape.tagName.toLowerCase()} (marker or icon, ${box(bounds)})`;
  if (!stroked || typeof (shape as SVGGeometryElement).getTotalLength !== "function") return undefined;

  // Lines and curves: sample points along the stroke.
  const geometry = shape as SVGGeometryElement;
  const matrix = geometry.getScreenCTM();
  if (!matrix) return undefined;
  let length = 0;
  try {
    length = geometry.getTotalLength();
  } catch {
    return undefined;
  }
  const samples = Math.min(400, Math.max(12, Math.ceil(length / 4)));
  for (let index = 0; index <= samples; index += 1) {
    const point = geometry.getPointAtLength((length * index) / samples);
    const x = matrix.a * point.x + matrix.c * point.y + matrix.e;
    const y = matrix.b * point.x + matrix.d * point.y + matrix.f;
    if (x > inner.left && x < inner.right && y > inner.top && y < inner.bottom) {
      return `a line (${shape.tagName.toLowerCase()} passing at x ${Math.round(x)}, y ${Math.round(y)})`;
    }
  }
  return undefined;
}

/** Box of the glyphs themselves: a wide paragraph with a short text only takes its text's room. */
function inkBox(element: HTMLElement): DOMRect | undefined {
  if (element instanceof element.ownerDocument.defaultView!.SVGElement) return undefined;
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  const rect = range.getBoundingClientRect();
  return rect.width && rect.height ? rect : undefined;
}

function findClippingAncestor(element: HTMLElement, rect: DOMRect, view: Window): string | undefined {
  let parent = element.parentElement;
  while (parent && parent !== element.ownerDocument.body && parent !== element.ownerDocument.documentElement) {
    const style = view.getComputedStyle(parent);
    if (/(hidden|clip)/.test(style.overflow + style.overflowX + style.overflowY)) {
      const box = parent.getBoundingClientRect();
      if (rect.bottom > box.bottom + 2 || rect.right > box.right + 2 || rect.top < box.top - 2 || rect.left < box.left - 2) {
        return describe(parent, true);
      }
    }
    // Text truncated with ellipsis or line clamp inside its own box.
    parent = parent.parentElement;
  }
  const own = view.getComputedStyle(element);
  if (/(hidden|clip)/.test(own.overflow) && (element.scrollHeight > element.clientHeight + 2 || element.scrollWidth > element.clientWidth + 2)) {
    return describe(element, true);
  }
  return undefined;
}

function describe(element: HTMLElement, asContainer = false): string {
  if (asContainer) {
    const className = typeof element.className === "string" ? element.className.trim().split(/\s+/)[0] : "";
    return element.tagName.toLowerCase() + (className ? "." + className : "");
  }
  const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
  return text.length > 60 ? text.slice(0, 57) + "…" : text;
}

function box(rect: DOMRect): string {
  return `x ${Math.round(rect.left)}–${Math.round(rect.right)}, y ${Math.round(rect.top)}–${Math.round(rect.bottom)}`;
}

function stripTags(value: string): string {
  return value.replace(/<[^>]*>/g, "");
}

/** Text added to the slide prompt to ask for one repair. */
export function buildRepairRequest(issues: SlideIssue[]): string {
  return [
    "PMaker checked the slide you returned and found these problems:",
    ...issues.map((issue) => `- ${issue.message}`),
    "Fix all of them with FIND/REPLACE blocks. Keep everything else exactly as it is."
  ].join("\n");
}
