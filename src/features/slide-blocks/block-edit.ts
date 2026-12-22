/**
 * Local overlays = the blocks of a slide (elements with data-pm-block="id").
 * Helpers to ask the AI to change one block only, and to check that its
 * answer left the rest of the slide untouched.
 */

export interface SlideBlock {
  id: string;
  html: string;
}

export function listSlideBlocks(html: string): SlideBlock[] {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  return Array.from(parsed.querySelectorAll<HTMLElement>("[data-pm-block]")).map((element) => ({
    id: element.getAttribute("data-pm-block") ?? "",
    html: element.outerHTML
  })).filter((block) => block.id);
}

export function findSlideBlock(html: string, blockId: string): SlideBlock | undefined {
  return listSlideBlocks(html).find((block) => block.id === blockId);
}

export type BlockChangeCheck =
  | { ok: true }
  | { ok: false; reason: "missing-block" | "outside-changed" };

/**
 * True when only the block (and style rules in <head>) changed. Text outside
 * the block, other blocks and the slide structure must be identical.
 */
export function checkBlockOnlyChange(before: string, after: string, blockId: string): BlockChangeCheck {
  const oldDocument = new DOMParser().parseFromString(before, "text/html");
  const newDocument = new DOMParser().parseFromString(after, "text/html");
  const selector = `[data-pm-block="${cssEscape(blockId)}"]`;
  const oldBlock = oldDocument.querySelector(selector);
  const newBlock = newDocument.querySelector(selector);
  if (!oldBlock || !newBlock) return { ok: false, reason: "missing-block" };
  oldBlock.replaceWith(oldDocument.createComment("pm-block"));
  newBlock.replaceWith(newDocument.createComment("pm-block"));
  return normalize(oldDocument.body.innerHTML) === normalize(newDocument.body.innerHTML)
    ? { ok: true }
    : { ok: false, reason: "outside-changed" };
}

function normalize(html: string): string {
  return html.replace(/\s+/g, " ").replace(/>\s+</g, "><").trim();
}

function cssEscape(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}

/** One inline property of an element, found by its child positions from the body. */
export interface ContainerStyle {
  path: number[];
  tag: string;
  property: string;
  value: string;
}

const CONTAINER_STYLES: Record<string, RegExp> = {
  overflow: /^visible$/,
  "clip-path": /^none$/,
  "mask-image": /^none$/,
  contain: /^none$/,
  position: /^relative$/,
  "z-index": /^\d{1,6}$/,
  // A size set by hand wins over flex, max sizes and aspect ratios.
  flex: /^none$/,
  "max-width": /^none$/,
  "max-height": /^none$/,
  "aspect-ratio": /^auto$/,
  // A−/A+ on a text: wins over the presentation rules.
  "font-size": /^\d{1,3}px !important$/,
  // Colour menu of the block toolbar; empty = back to the slide's colour.
  color: /^(|#[0-9a-fA-F]{3,8}|var\(--pm-[a-z-]+\))$/,
  "background-color": /^(|#[0-9a-fA-F]{3,8}|var\(--pm-[a-z-]+\))$/
};

export function readContainerStyles(value: unknown): ContainerStyle[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 60).filter((entry): entry is ContainerStyle =>
    Boolean(entry) && Array.isArray(entry.path) && entry.path.every(Number.isInteger) && typeof entry.tag === "string" &&
    typeof entry.value === "string" && Boolean(CONTAINER_STYLES[String(entry.property)]?.test(entry.value)));
}

export interface BlockArrangement {
  translateX: number;
  translateY: number;
  width?: number;
  height?: number;
  /** Remove the position and size set by hand. */
  reset?: boolean;
  /** Delete the element. */
  remove?: boolean;
  /** Changes to its containers that keep it visible once it is moved out of them. */
  styles?: ContainerStyle[];
}

/** An element inside a block: child positions from the block down, and its tag as a check. */
export interface InnerElement {
  path: number[];
  tag: string;
}

/** The block, or the element inside it; undefined when it is no longer there. */
export function findElement(parsed: Document, blockId: string, inner?: InnerElement): HTMLElement | undefined {
  let element: Element | undefined = parsed.querySelector(`[data-pm-block="${cssEscape(blockId)}"]`) ?? undefined;
  for (const index of inner?.path ?? []) element = element?.children[index];
  return element && (!inner || element.localName === inner.tag) ? element as HTMLElement : undefined;
}

/**
 * Writes a block's position (CSS translate) and size into the slide source.
 * With `inner`, the change goes to an element inside the block instead.
 * Returns undefined when the block or the element is not found.
 */
export function applyBlockArrangement(source: string, blockId: string, change: BlockArrangement, inner?: InnerElement): string | undefined {
  const parsed = new DOMParser().parseFromString(source, "text/html");
  const block = findElement(parsed, blockId, inner);
  if (!block) return undefined;
  for (const style of change.styles ?? []) {
    let element: Element | undefined = parsed.body;
    for (const index of style.path) element = element?.children[index];
    if (element?.localName === style.tag) {
      const important = style.value.endsWith(" !important");
      (element as HTMLElement).style.setProperty(style.property, important ? style.value.slice(0, -11) : style.value, important ? "important" : "");
    }
  }
  if (change.remove) {
    block.remove();
    return "<!doctype html>\n" + parsed.documentElement.outerHTML;
  }
  if (change.reset) {
    for (const property of ["translate", "width", "height", "flex", "max-width", "max-height", "aspect-ratio"]) block.style.removeProperty(property);
  } else {
    const x = Math.round(change.translateX);
    const y = Math.round(change.translateY);
    if (x || y) block.style.setProperty("translate", `${x}px ${y}px`);
    else block.style.removeProperty("translate");
    if (change.width !== undefined && change.width > 0) block.style.setProperty("width", `${Math.round(change.width)}px`);
    if (change.height !== undefined && change.height > 0) block.style.setProperty("height", `${Math.round(change.height)}px`);
  }
  if (!block.getAttribute("style")?.trim()) block.removeAttribute("style");
  return "<!doctype html>\n" + parsed.documentElement.outerHTML;
}
