import type { PmakerDocument } from "../../core/model/pmaker-document";
import stepRuntimeScript from "../../slide-runtime/step-runtime.js?raw";
import editorToolsScript from "../../slide-runtime/editor-tools.js?raw";
import { readDeckTheme, type DeckTheme } from "../../core/model/deck-theme";
import { listReplaceableImages } from "../../core/model/replaceable-images";
import { motionCss } from "../../features/slide-blocks/block-motion";
import { listReplaceableVideos } from "../../core/model/slide-videos";
import { buildThemeCss, fixBorderVariable } from "../../features/deck-style/theme-css";

interface ResolvedReference {
  path: string;
  suffix: string;
}

const EDITABLE_TEXT_TAGS = new Set([
  "a", "address", "b", "blockquote", "button", "caption", "cite", "dd", "div",
  "dt", "em", "figcaption", "h1", "h2", "h3", "h4", "h5", "h6", "i", "label",
  "li", "mark", "p", "q", "s", "small", "span", "strong", "sub", "sup", "td",
  "th", "time", "u"
]);

const ALLOWED_EDIT_MARKUP_TAGS = new Set([
  "a", "b", "blockquote", "br", "cite", "code", "del", "div", "em", "i", "li",
  "mark", "ol", "p", "q", "s", "small", "span", "strong", "sub", "sup", "u", "ul"
]);

const DROPPED_EDIT_TAGS = new Set([
  "embed", "iframe", "math", "object", "script", "style", "svg", "template"
]);

const MIME_TYPES: Record<string, string> = {
  ".avif": "image/avif", ".css": "text/css", ".gif": "image/gif",
  ".jpeg": "image/jpeg", ".jpg": "image/jpeg", ".js": "text/javascript",
  ".json": "application/json", ".m4v": "video/mp4", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".mp4": "video/mp4",
  ".ogg": "audio/ogg", ".otf": "font/otf", ".png": "image/png",
  ".svg": "image/svg+xml", ".ttf": "font/ttf", ".wav": "audio/wav",
  ".webm": "video/webm", ".webp": "image/webp", ".woff": "font/woff",
  ".woff2": "font/woff2"
};

/**
 * Prepares a self-contained HTML document for the isolated preview iframe.
 * Archive-relative media is embedded as data URLs; classic local stylesheets
 * and scripts are inlined so they do not resolve against the application URL.
 */
export function createSlidePreviewSrcDoc(
  document: PmakerDocument,
  slidePath: string,
  sourceHtml: string,
  slideId: string,
  previewRevision: number,
  labels: PreviewBlockLabels = {}
): string {
  const parsed = new DOMParser().parseFromString(sourceHtml, "text/html");
  markEditableTextElements(parsed);
  listReplaceableImages(parsed).forEach((image, index) => image.setAttribute("data-pmaker-img-index", String(index)));
  parsed.querySelectorAll("video").forEach((video) => video.setAttribute("controlslist", "nofullscreen"));
  listReplaceableVideos(parsed).forEach((video, index) => video.setAttribute("data-pmaker-video-index", String(index)));
  deferVideos(parsed, slidePath);
  inlineSlideResources(parsed, document, slidePath);
  injectThemeStyles(parsed, readDeckTheme(document));
  injectStepRuntime(parsed);
  injectPreviewTextEditing(parsed, slideId, previewRevision);
  injectEditorTools(parsed, slideId, previewRevision, labels.tools ?? {});
  return "<!doctype html>\n" + parsed.documentElement.outerHTML;
}

/**
 * Parses a slide and embeds every archive-relative stylesheet, script and
 * media file, so the resulting document no longer depends on the .pmaker
 * archive. Used by the editor preview and by the standalone HTML export.
 */
export function createStandaloneSlideDocument(
  document: PmakerDocument,
  slidePath: string,
  sourceHtml: string,
  options: { theme?: DeckTheme; withoutVideos?: boolean } = {}
): Document {
  const parsed = new DOMParser().parseFromString(sourceHtml, "text/html");
  if (options.withoutVideos) deferVideos(parsed, slidePath);
  inlineSlideResources(parsed, document, slidePath);
  repairThemeVariables(parsed);
  injectThemeStyles(parsed, options.theme ?? readDeckTheme(document));
  injectStepRuntime(parsed);
  return parsed;
}

/** See fixBorderVariable: the slide's own CSS, style attributes and SVG attributes. */
function repairThemeVariables(parsed: Document): void {
  parsed.querySelectorAll("style").forEach((style) => {
    const fixed = fixBorderVariable(style.textContent ?? "");
    if (fixed !== style.textContent) style.textContent = fixed;
  });
  parsed.querySelectorAll("[style*='--pm-border'], [stroke*='--pm-border'], [fill*='--pm-border']").forEach((element) => {
    for (const name of ["style", "stroke", "fill"]) {
      const value = element.getAttribute(name);
      if (value?.includes("--pm-border")) {
        element.setAttribute(name, name === "style" ? fixBorderVariable(value) : value.replace(/var\(\s*--pm-border\s*\)/g, "var(--pm-line)"));
      }
    }
  });
}

/**
 * Puts the global style (variables + component catalog) first in the head,
 * so the slide's own CSS can still refine it.
 */
function injectThemeStyles(parsed: Document, theme: DeckTheme): void {
  const style = parsed.createElement("style");
  style.setAttribute("data-pmaker-theme", theme.graphicStyle);
  style.textContent = buildThemeCss(theme);
  parsed.head.prepend(style);
}

/** Adds PMaker's native data-step runtime at the end of the slide. */
function injectStepRuntime(parsed: Document): void {
  const script = parsed.createElement("script");
  script.setAttribute("data-pmaker-steps", "");
  script.textContent = stepRuntimeScript;
  parsed.body.append(script);
}

/**
 * Videos are too heavy to be embedded at each refresh of the preview: the
 * editor sends the files used by the slide once it is loaded ("pmaker:media").
 */
function deferVideos(parsed: Document, slidePath: string): void {
  parsed.querySelectorAll("video[src], video source[src]").forEach((element) => {
    const reference = resolveReference(element.getAttribute("src") ?? "", slidePath);
    if (!reference) return;
    element.setAttribute("data-pmaker-media", reference.path);
    element.removeAttribute("src");
  });
}

const videoBlobs = new WeakMap<Uint8Array, Blob>();

/** The video files a slide uses, for the preview. */
export function slideVideoFiles(document: PmakerDocument, slidePath: string, sourceHtml: string): Array<{ path: string; blob: Blob }> {
  if (!/<video\b/i.test(sourceHtml)) return [];
  const parsed = new DOMParser().parseFromString(sourceHtml, "text/html");
  deferVideos(parsed, slidePath);
  const paths = new Set([...parsed.querySelectorAll("[data-pmaker-media]")].map((element) => element.getAttribute("data-pmaker-media")));
  return document.files.filter((file) => paths.has(file.path)).map((file) => {
    let blob = videoBlobs.get(file.data);
    if (!blob) {
      const extension = file.path.slice(file.path.lastIndexOf(".")).toLowerCase();
      blob = new Blob([file.data as BlobPart], { type: MIME_TYPES[extension] ?? "video/mp4" });
      videoBlobs.set(file.data, blob);
    }
    return { path: file.path, blob };
  });
}

function inlineSlideResources(
  parsed: Document,
  document: PmakerDocument,
  slidePath: string
): void {
  const files = new Map<string, Uint8Array>();
  for (const file of document.files) files.set(file.path, file.data);

  parsed.querySelectorAll("base").forEach((base) => base.remove());

  for (const link of Array.from(parsed.querySelectorAll<HTMLLinkElement>(
    'link[rel~="stylesheet"][href]'
  ))) {
    const reference = resolveReference(link.getAttribute("href") ?? "", slidePath);
    if (!reference) continue;

    const cssBytes = files.get(reference.path);
    if (!cssBytes) {
      link.remove();
      continue;
    }

    const style = parsed.createElement("style");
    style.textContent = rewriteCssUrls(
      new TextDecoder().decode(cssBytes),
      reference.path,
      files
    );
    if (link.media) style.media = link.media;
    link.replaceWith(style);
  }

  for (const script of Array.from(parsed.querySelectorAll<HTMLScriptElement>("script[src]"))) {
    const reference = resolveReference(script.getAttribute("src") ?? "", slidePath);
    if (!reference) continue;

    const scriptBytes = files.get(reference.path);
    if (!scriptBytes) {
      script.remove();
      continue;
    }

    const scriptSource = new TextDecoder().decode(scriptBytes)
      .replace(/<\/script/gi, "<\\/script");
    script.removeAttribute("src");
    script.textContent = scriptSource;
  }

  for (const style of Array.from(parsed.querySelectorAll<HTMLStyleElement>("style"))) {
    style.textContent = rewriteCssUrls(style.textContent, slidePath, files);
  }

  for (const element of Array.from(parsed.querySelectorAll<HTMLElement>("[style]"))) {
    const inlineStyle = element.getAttribute("style");
    if (inlineStyle) {
      element.setAttribute("style", rewriteCssUrls(inlineStyle, slidePath, files));
    }
  }

  const resourceAttributes: Array<[string, string]> = [
    ["img[src]", "src"],
    ["video[src]", "src"],
    ["video[poster]", "poster"],
    ["audio[src]", "src"],
    ["source[src]", "src"],
    ["track[src]", "src"],
    ['input[type="image"][src]', "src"],
    ["object[data]", "data"],
    ["embed[src]", "src"],
    ["image[href]", "href"],
    ["image[xlink\\:href]", "xlink:href"],
    ['link[rel~="icon"][href]', "href"]
  ];

  for (const [selector, attribute] of resourceAttributes) {
    for (const element of Array.from(parsed.querySelectorAll<Element>(selector))) {
      const original = element.getAttribute(attribute);
      if (!original) continue;

      const reference = resolveReference(original, slidePath);
      if (!reference) continue;

      const bytes = files.get(reference.path);
      if (!bytes) {
        element.removeAttribute(attribute);
        continue;
      }

      element.setAttribute(attribute, toDataUrl(bytes, reference.path) + reference.suffix);
    }
  }

}

export function applyPreviewTextEdit(
  sourceHtml: string,
  elementIndex: number,
  editedHtml: string
): string | undefined {
  if (
    !Number.isInteger(elementIndex) ||
    elementIndex < 0 ||
    editedHtml.length > 100_000
  ) {
    return undefined;
  }

  const parsed = new DOMParser().parseFromString(sourceHtml, "text/html");
  const target = Array.from(parsed.querySelectorAll("*"))[elementIndex];
  if (!target || !isEditableTextElement(target)) return undefined;

  target.innerHTML = sanitizeEditedMarkup(editedHtml);
  return "<!doctype html>\n" + parsed.documentElement.outerHTML;
}

/** How the numbers of the elements after an edited text change. */
export function textIndexShift(before: string, after: string, index: number): { index: number; last: number; delta: number } {
  const elements = (html: string): Element[] => Array.from(new DOMParser().parseFromString(html, "text/html").querySelectorAll("*"));
  const old = elements(before);
  return { index, last: index + (old[index]?.querySelectorAll("*").length ?? 0), delta: elements(after).length - old.length };
}

function markEditableTextElements(parsed: Document): void {
  const elements = Array.from(parsed.querySelectorAll("*"));
  elements.forEach((element, index) => {
    if (isEditableTextElement(element)) {
      element.setAttribute("data-pmaker-text-index", String(index));
    }
  });
}

function isEditableTextElement(element: Element): boolean {
  const tagName = element.tagName.toLowerCase();
  if (!EDITABLE_TEXT_TAGS.has(tagName)) return false;
  if (!(element.textContent ?? "").trim()) return false;
  if (element.closest("[data-pmaker-interactive]")) return false;
  if (element.hasAttribute("contenteditable")) return false;
  if (element.closest("script, style, noscript, template, svg, math, pre, code, textarea, input, select, option")) {
    return false;
  }

  // SVG <text> nodes make an illustration's textContent non-empty. Never let
  // a wrapper containing visual/media content become contenteditable: the
  // text-edit sanitizer intentionally strips SVG and embedded media elements.
  if (element.querySelector("svg, img, picture, canvas, video, audio, object, embed, iframe")) {
    return false;
  }

  // Do not turn a whole slide/container into one editable text field.
  if (
    tagName === "div" &&
    element.querySelector("div, section, article, main, header, footer, nav, ul, ol, li, p, h1, h2, h3, h4, h5, h6, blockquote")
  ) {
    return false;
  }

  return true;
}

function injectEditorTools(parsed: Document, slideId: string, previewRevision: number, labels: Record<string, string>): void {
  const style = parsed.createElement("style");
  style.setAttribute("data-pmaker-preview-editor", "");
  style.textContent = [
    "[data-pmaker-editor-ui] { box-sizing: border-box; font: 600 13px/1.2 Inter, 'Segoe UI', system-ui, sans-serif; font-size: calc(13px * var(--pm-ui, 1)); }",
    ".pm-ed-image-chip { position: fixed; z-index: 2147483001; display: none; padding: 7px 11px; border: 0; border-radius: 7px; background: rgba(15, 23, 42, .86); color: #fff; cursor: pointer; box-shadow: 0 4px 14px rgba(0,0,0,.25); }",
    // A scene may ignore the pointer: its pictures can be replaced all the same.
    "[data-pmaker-img-index], [data-pmaker-video-index] { pointer-events: auto !important; }",
    ".pm-ed-image-chip:hover { background: #2563EB; }",
    ".pm-ed-frame { position: fixed; z-index: 2147483000; display: none; border: 2px solid #2563EB; pointer-events: none; }",
    ".pm-ed-handle { position: absolute; right: -.55em; bottom: -.55em; width: 1.1em; height: 1.1em; border: 2px solid #fff; border-radius: 3px; background: #2563EB; cursor: nwse-resize; pointer-events: auto; }",
    ".pm-ed-handle-e { bottom: auto; top: calc(50% - .55em); cursor: ew-resize; }",
    ".pm-ed-handle-s { right: auto; left: calc(50% - .55em); cursor: ns-resize; }",
    ".pm-ed-grip { position: absolute; left: 50%; width: 2em; height: 2em; margin-left: -1em; border: 2px solid #fff; border-radius: 50%; background: #2563EB url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 4v16M4 12h16M9 7l3-3 3 3M9 17l3 3 3-3M7 9l-3 3 3 3M17 9l3 3-3 3'/%3E%3C/svg%3E\") center / 70% no-repeat; box-shadow: 0 2px 8px rgba(0,0,0,.3); cursor: move; pointer-events: auto; }",
    ".pm-ed-toolbar { position: fixed; z-index: 2147483001; display: none; flex-wrap: wrap; align-items: center; gap: .1em; max-width: calc(100vw - 8px); padding: .25em; border-radius: .65em; background: #0F172A; color: #fff; box-shadow: 0 6px 18px rgba(0,0,0,.3); }",
    ".pm-ed-toolbar button { display: inline-flex; align-items: center; justify-content: center; gap: .35em; min-width: 2.3em; height: 2.3em; padding: 0 .55em; border: 0; border-radius: .4em; background: transparent; color: #fff; font: inherit; white-space: nowrap; cursor: pointer; }",
    ".pm-ed-toolbar button:hover, .pm-ed-toolbar button:focus-visible, .pm-ed-toolbar button[aria-expanded=\"true\"] { background: rgba(255,255,255,.16); }",
    ".pm-ed-icon { flex: none; width: 1.35em; height: 1.35em; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }",
    ".pm-ed-menu { position: fixed; z-index: 2147483002; display: none; grid-template-columns: repeat(var(--columns, 1), auto); max-height: calc(100vh - 8px); overflow: auto; padding: .3em; border-radius: .65em; color: #fff; background: #0F172A; box-shadow: 0 6px 18px rgba(0,0,0,.3); }",
    ".pm-ed-menu button { display: flex; align-items: center; gap: .6em; min-height: 2.4em; padding: 0 1em 0 .7em; border: 0; border-radius: .4em; background: transparent; color: #fff; font: inherit; text-align: left; cursor: pointer; }",
    ".pm-ed-menu button:hover, .pm-ed-menu button:focus-visible { background: rgba(255,255,255,.16); outline: none; }",
    ".pm-ed-menu button[aria-checked=\"true\"] { background: #2563EB; }",
    ".pm-ed-swatches { display: grid; grid-template-columns: repeat(7, 1.9em); gap: .35em; padding: .35em .45em .5em; }",
    ".pm-ed-menu .pm-ed-swatch { width: 1.9em; height: 1.9em; min-height: 0; padding: 0; border: 2px solid rgba(255,255,255,.35); border-radius: 50%; cursor: pointer; }",
    ".pm-ed-menu .pm-ed-swatch:hover { border-color: #fff; }",
    ".pm-ed-color-input { -webkit-appearance: none; appearance: none; background: conic-gradient(red, yellow, lime, cyan, blue, magenta, red); }",
    ".pm-ed-color-input::-webkit-color-swatch-wrapper { padding: 0; } .pm-ed-color-input::-webkit-color-swatch { border: 0; opacity: 0; }",
    ".pm-ed-title { grid-column: 1 / -1; padding: .6em .7em .3em; color: #93C5FD; font-size: .87em; }",
    "body[data-pmaker-arranging] [data-pmaker-editing] { cursor: text !important; user-select: text; outline: none !important; }",
    // While arranging, an animation plays only when it has just been chosen.
    "body[data-pmaker-arranging] [data-pm-motion]:not([data-pmaker-playing]) { animation: none !important; }",
    "[data-pm-video]:empty { position: relative; min-height: 90px; }",
    "[data-pm-video]:empty::after { content: '\u25B6  ' attr(data-pm-video); position: absolute; inset: 0; display: grid; place-items: center; padding: 12px; color: #fff; background: rgba(15,23,42,.55); font: 600 16px system-ui, sans-serif; text-align: center; border-radius: inherit; }",
    "body[data-pmaker-presentation] [data-pm-video]:empty::after { display: none; }",
    ".pm-ed-guide { position: fixed; z-index: 2147482999; display: none; background: #F43F5E; pointer-events: none; }",
    ".pm-ed-guide-x { top: 0; bottom: 0; width: 1px; }",
    ".pm-ed-guide-y { left: 0; right: 0; height: 1px; }",
    "body[data-pmaker-arranging] [data-pm-block] { cursor: move; }",
    // Scenes often ignore the pointer; every part must be selectable here.
    "body[data-pmaker-arranging] .pm-slide * { pointer-events: auto !important; }",
    ".pm-ed-hover { position: fixed; z-index: 2147482999; display: none; border: 1px dashed rgba(37, 99, 235, .8); pointer-events: none; }",
    "body[data-pmaker-annotating] [data-pmaker-text-index] { cursor: inherit !important; outline: none !important; }",
  ].join("\n") + "\n" + motionCss;
  parsed.head.append(style);
  const settings = parsed.createElement("script");
  settings.setAttribute("data-pmaker-preview-editor", "");
  settings.textContent = "window.__pmakerEditorLabels = " + JSON.stringify(labels).replace(/</g, "\\u003c") + "; window.__pmakerSlideId = " + JSON.stringify(slideId).replace(/</g, "\\u003c") + "; window.__pmakerRevision = " + String(previewRevision) + ";";
  const script = parsed.createElement("script");
  script.setAttribute("data-pmaker-preview-editor", "");
  script.textContent = editorToolsScript;
  parsed.body.append(settings, script);
}

export interface PreviewBlockLabels {
  /** Labels of the editor tools (image replacement, arrange toolbar). */
  tools?: Record<string, string>;
}

function injectPreviewTextEditing(
  parsed: Document,
  slideId: string,
  previewRevision: number
): void {
  const style = parsed.createElement("style");
  style.setAttribute("data-pmaker-preview-editor", "");
  style.textContent = [
    "[data-pmaker-text-index] { cursor: text; }",
    "[data-pmaker-text-index]:hover:not([data-pmaker-editing]) { outline: 1px dashed rgba(25, 126, 80, .72); outline-offset: 3px; }",
    "[data-pmaker-editing] { cursor: text !important; outline: 2px solid rgba(15, 122, 85, .96) !important; outline-offset: 3px; }",
    "body[data-pmaker-presentation] [data-pmaker-text-index] { cursor: default !important; outline: none !important; }",
    "body[data-pmaker-overlay-editing] [data-pmaker-text-index] { cursor: default !important; outline: none !important; }"
  ].join("\n");
  parsed.head.append(style);

  const script = parsed.createElement("script");
  script.setAttribute("data-pmaker-preview-editor", "");
  script.textContent = createInlineTextEditorScript(slideId, previewRevision);
  parsed.body.append(script);
}

function createInlineTextEditorScript(slideId: string, previewRevision: number): string {
  return [
    "(function () {",
    "  var slideId = " + JSON.stringify(slideId) + ";",
    "  var revision = " + String(previewRevision) + ";",
    "  var presentationMode = false;",
    "  var overlayEditing = false;",
    "  var originalAddEventListener = document.addEventListener;",
    "  document.addEventListener = function (type, listener, options) {",
    "    if (type === 'click' && typeof listener === 'function') {",
    "      var listenerSource = Function.prototype.toString.call(listener);",
    "      if (listenerSource.indexOf('ArrowRight') >= 0 && listenerSource.indexOf('key(') >= 0) return;",
    "    }",
    "    return originalAddEventListener.call(this, type, listener, options);",
    "  };",
    "  originalAddEventListener.call(window, 'message', function (event) {",
    "    var message = event.data;",
    "    if (!message) return;",
    "    if (message.type === 'pmaker:set-overlay-edit-mode') {",
    "      overlayEditing = Boolean(message.enabled);",
    "      if (overlayEditing && activeElement) finishEditing(true);",
    "      document.body.toggleAttribute('data-pmaker-overlay-editing', overlayEditing);",
    "      return;",
    "    }",
    "    if (message.type !== 'pmaker:set-presentation-mode') return;",
    "    presentationMode = Boolean(message.enabled);",
    "    if (presentationMode) {",
    "      document.body.setAttribute('data-pmaker-presentation', '');",
    "      if (activeElement) finishEditing(true);",
    "    } else {",
    "      document.body.removeAttribute('data-pmaker-presentation');",
    "    }",
    "  });",
    "  originalAddEventListener.call(window, 'keydown', function (event) {",
    "    // Ctrl+S saves the .pmaker, never the page: the browser would offer to save this slide as .html.",
    "    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 's') return;",
    "    event.preventDefault();",
    "    event.stopImmediatePropagation();",
    "    if (activeElement) finishEditing(true);",
    "    window.parent.postMessage({ type: 'pmaker:save', slideId: slideId, revision: revision }, '*');",
    "  }, true);",
    "  originalAddEventListener.call(document, 'keydown', function (event) {",
    "    if (event.key === 'Escape' && presentationMode) {",
    "      event.preventDefault();",
    "      event.stopImmediatePropagation();",
    "      window.parent.postMessage({",
    "        type: 'pmaker:exit-presentation',",
    "        slideId: slideId,",
    "        revision: revision",
    "      }, '*');",
    "      return;",
    "    }",
    "    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;",
    "    var keyTarget = event.target instanceof Element ? event.target : null;",
    "    if (keyTarget && keyTarget.closest('a,button,input,textarea,select,[contenteditable=\"true\"]')) return;",
    "    event.preventDefault();",
    "    event.stopImmediatePropagation();",
    "    window.parent.postMessage({",
    "      type: 'pmaker:preview-navigation',",
    "      slideId: slideId,",
    "      revision: revision,",
    "      direction: event.key === 'ArrowRight' ? 'next' : 'previous'",
    "    }, '*');",
    "  }, true);",
    "  var activeElement = null;",
    "  var originalHtml = '';",
    "  function finishEditing(commit) {",
    "    var target = activeElement;",
    "    if (!target) return;",
    "    var editedHtml = target.innerHTML;",
    "    var before = originalHtml;",
    "    // Cleared first: removing contenteditable blurs the text, and the",
    "    // focusout handler must not finish (and commit) it a second time.",
    "    activeElement = null;",
    "    originalHtml = '';",
    "    target.removeAttribute('contenteditable');",
    "    target.removeAttribute('data-pmaker-editing');",
    "    if (!commit) {",
    "      target.innerHTML = before;",
    "    } else if (editedHtml !== before) {",
    "      window.parent.postMessage({",
    "        type: 'pmaker:inline-text-edit',",
    "        slideId: slideId,",
    "        revision: revision,",
    "        elementIndex: Number(target.getAttribute('data-pmaker-text-index')),",
    "        html: editedHtml",
    "      }, '*');",
    "    }",
    "    originalHtml = '';",
    "    document.dispatchEvent(new Event('pmaker:text-done'));",
    "  }",
    "  function startEditing(target) {",
    "    if (activeElement !== target) {",
    "      if (activeElement) finishEditing(true);",
    "      activeElement = target;",
    "      originalHtml = target.innerHTML;",
    "    }",
    "    target.setAttribute('data-pmaker-editing', 'true');",
    "    target.setAttribute('contenteditable', 'true');",
    "    target.focus();",
    "  }",
    "  // For Arrange, which decides itself which press edits a text.",
    "  window.__pmakerText = {",
    "    active: function () { return activeElement; },",
    "    finish: function () { finishEditing(true); },",
    "    edit: function (target, point) {",
    "      startEditing(target);",
    "      if (point) placeCaretAtPoint(target, point.x, point.y);",
    "      else window.getSelection().selectAllChildren(target);",
    "    }",
    "  };",
    "  function placeCaretAtPoint(target, x, y) {",
    "    var range = null;",
    "    if (typeof document.caretRangeFromPoint === 'function') {",
    "      range = document.caretRangeFromPoint(x, y);",
    "    } else if (typeof document.caretPositionFromPoint === 'function') {",
    "      var position = document.caretPositionFromPoint(x, y);",
    "      if (position) {",
    "        range = document.createRange();",
    "        range.setStart(position.offsetNode, position.offset);",
    "        range.collapse(true);",
    "      }",
    "    }",
    "    if (!range || !target.contains(range.startContainer)) {",
    "      range = document.createRange();",
    "      range.selectNodeContents(target);",
    "      range.collapse(false);",
    "    }",
    "    var selection = window.getSelection();",
    "    if (selection) {",
    "      selection.removeAllRanges();",
    "      selection.addRange(range);",
    "    }",
    "  }",
    "  document.addEventListener('pointerdown', function (event) {",
    "    if (presentationMode || overlayEditing || event.button !== 0 || event.isPrimary === false) return;",
    "    if (document.body.hasAttribute('data-pmaker-arranging') || document.body.hasAttribute('data-pmaker-annotating')) return;",
    "    var target = event.target instanceof Element",
    "      ? event.target.closest('[data-pmaker-text-index]')",
    "      : null;",
    "    if (!target) {",
    "      if (activeElement && !activeElement.contains(event.target)) finishEditing(true);",
    "      return;",
    "    }",
    "    event.preventDefault();",
    "    event.stopPropagation();",
    "    startEditing(target);",
    "    placeCaretAtPoint(target, event.clientX, event.clientY);",
    "  }, true);",
    "  document.addEventListener('focusout', function (event) {",
    "    if (event.target === activeElement) finishEditing(true);",
    "  }, true);",
    "  document.addEventListener('keydown', function (event) {",
    "    if (!activeElement) return;",
    "    if (event.key === 'Escape') {",
    "      event.preventDefault();",
    "      event.stopPropagation();",
    "      var target = activeElement;",
    "      finishEditing(false);",
    "      target.blur();",
    "    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {",
    "      event.preventDefault();",
    "      event.stopPropagation();",
    "      var target = activeElement;",
    "      finishEditing(true);",
    "      target.blur();",
    "    }",
    "  }, true);",
    "  window.addEventListener('blur', function () {",
    "    if (activeElement) finishEditing(true);",
    "  });",
    "})();"
  ].join("\n");
}

function sanitizeEditedMarkup(source: string): string {
  const parsed = new DOMParser().parseFromString(source, "text/html");
  const container = parsed.createElement("div");
  for (const child of Array.from(parsed.body.childNodes)) {
    appendSanitizedNode(child, container, parsed);
  }
  return container.innerHTML;
}

function appendSanitizedNode(node: Node, parent: Node, document: Document): void {
  if (node.nodeType === Node.TEXT_NODE) {
    parent.appendChild(document.createTextNode(node.textContent ?? ""));
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;

  const sourceElement = node as Element;
  const tagName = sourceElement.tagName.toLowerCase();
  if (DROPPED_EDIT_TAGS.has(tagName)) return;

  if (!ALLOWED_EDIT_MARKUP_TAGS.has(tagName)) {
    for (const child of Array.from(sourceElement.childNodes)) {
      appendSanitizedNode(child, parent, document);
    }
    return;
  }

  const safeElement = document.createElement(tagName);
  const className = sourceElement.getAttribute("class");
  if (className && /^[a-zA-Z0-9 _-]{1,256}$/.test(className)) {
    safeElement.setAttribute("class", className);
  }
  const title = sourceElement.getAttribute("title");
  if (title) safeElement.setAttribute("title", title.slice(0, 256));

  if (tagName === "a") {
    const href = sourceElement.getAttribute("href");
    if (href && isSafeEditedHref(href)) safeElement.setAttribute("href", href);
  }

  for (const child of Array.from(sourceElement.childNodes)) {
    appendSanitizedNode(child, safeElement, document);
  }
  parent.appendChild(safeElement);
}

function isSafeEditedHref(href: string): boolean {
  const value = href.trim();
  if (!value || value.startsWith("//")) return false;
  const scheme = value.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  return !scheme || ["http", "https", "mailto", "tel"].includes(scheme);
}

function rewriteCssUrls(
  css: string,
  sourcePath: string,
  files: Map<string, Uint8Array>
): string {
  return css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi, (match, doubleQuoted: string | undefined, singleQuoted: string | undefined, unquoted: string | undefined) => {
    const raw = (doubleQuoted ?? singleQuoted ?? unquoted ?? "").trim();
    const reference = resolveReference(raw, sourcePath);
    if (!reference) return match;

    const bytes = files.get(reference.path);
    if (!bytes) return 'url("")';

    return 'url("' + toDataUrl(bytes, reference.path) + reference.suffix + '")';
  });
}

function resolveReference(reference: string, sourcePath: string): ResolvedReference | undefined {
  const raw = reference.trim();

  if (
    raw.length === 0 ||
    raw.startsWith("#") ||
    raw.startsWith("//") ||
    /^(?:[a-z][a-z0-9+.-]*:)/i.test(raw)
  ) {
    return undefined;
  }

  const suffixIndex = raw.search(/[?#]/);
  const pathPart = suffixIndex >= 0 ? raw.slice(0, suffixIndex) : raw;
  const suffix = suffixIndex >= 0 ? raw.slice(suffixIndex) : "";

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathPart);
  } catch {
    return undefined;
  }

  const segments = decodedPath.startsWith("/")
    ? []
    : sourcePath.split("/").slice(0, -1).filter(Boolean);

  for (const segment of decodedPath.replace(/^\//, "").split("/")) {
    if (segment === "" || segment === ".") continue;

    if (segment === "..") {
      if (segments.length === 0) return undefined;
      segments.pop();
      continue;
    }

    segments.push(segment);
  }

  if (segments.length === 0) return undefined;
  return { path: segments.join("/"), suffix };
}

function toDataUrl(bytes: Uint8Array, path: string): string {
  const extension = path.slice(path.lastIndexOf(".")).toLowerCase();
  const mimeType = MIME_TYPES[extension] ?? "application/octet-stream";
  let binary = "";
  const chunkSize = 0x8000;

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }

  return `data:${mimeType};base64,${btoa(binary)}`;
}

/** Data URL of an archive file, or undefined when the file is missing. */
export function fileDataUrl(document: PmakerDocument, path: string): string | undefined {
  const file = document.files.find((candidate) => candidate.path === path);
  return file ? toDataUrl(file.data, path) : undefined;
}
