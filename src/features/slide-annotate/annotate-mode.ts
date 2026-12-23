import { applyTranslations, i18nAttr, i18nText, t } from "../../i18n/i18n";
import {
  annotationHitRect,
  buildAnnotationRequest,
  penPath,
  type AnnotatedBlock,
  type AnnotationKind,
  type SlideAnnotation
} from "./annotation-request";

export interface AnnotateHost {
  slideSize(): { width: number; height: number };
  /** Asks the preview which blocks lie under each area. */
  hitTest(rects: Array<{ x: number; y: number; w: number; h: number }>): Promise<AnnotatedBlock[][]>;
  connected(): boolean;
  /** Full prompt (system + user) for the request text. */
  buildPrompt(request: string): { system: string; prompt: string };
  ask(request: string): void;
  /** Applies a pasted answer. Throws a readable error. */
  applyAnswer(answer: string): void;
  onClose(): void;
}

export interface AnnotateHandle {
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Clears the marks (another slide was selected). */
  reset(): void;
}

const SVG = "http://www.w3.org/2000/svg";

/**
 * "Annotate" mode: draw notes, zones and freehand marks over the preview,
 * write an instruction for each, then let the AI apply targeted edits.
 */
export function mountAnnotateMode(layer: HTMLElement, panelHost: HTMLElement, host: AnnotateHost): AnnotateHandle {
  const svg = document.createElementNS(SVG, "svg");
  svg.classList.add("annotate-svg");
  layer.append(svg);

  const panel = document.createElement("section");
  panel.className = "annotate-panel";
  panel.hidden = true;
  panel.innerHTML = `
    <header class="annotate-panel-header">
      <strong ${i18nText("Annotate the slide")}></strong>
      <div class="annotate-tools" role="radiogroup" ${i18nAttr("aria-label", "Annotation tool")}>
        <button type="button" data-tool="note" aria-pressed="true" ${i18nAttr("title", "Click a spot and write what to change")}><span aria-hidden="true">●</span> <span ${i18nText("Note")}></span></button>
        <button type="button" data-tool="zone" aria-pressed="false" ${i18nAttr("title", "Draw a rectangle around several elements")}><span aria-hidden="true">▭</span> <span ${i18nText("Zone")}></span></button>
        <button type="button" data-tool="pen" aria-pressed="false" ${i18nAttr("title", "Draw freehand: circle, arrow, cross…")}><span aria-hidden="true">✎</span> <span ${i18nText("Pen")}></span></button>
      </div>
      <button type="button" class="annotate-clear" ${i18nText("Clear")}></button>
      <button type="button" class="annotate-close dialog-close" ${i18nAttr("aria-label", "Close")}>×</button>
    </header>
    <p class="annotate-empty" ${i18nText("Draw on the slide: each mark gets a number and a box for your instruction.")}></p>
    <ol class="annotate-list"></ol>
    <textarea class="annotate-general" rows="2" ${i18nAttr("placeholder", "Optional: an instruction for the whole slide…")}></textarea>
    <div class="annotate-paste" hidden>
      <textarea rows="4" ${i18nAttr("placeholder", "Paste the AI's answer here (FIND/REPLACE blocks or the whole slide)…")}></textarea>
      <button type="button" class="button button-primary annotate-apply" ${i18nText("Apply the answer")}></button>
    </div>
    <p class="creation-status annotate-status" role="status" aria-live="polite"></p>
    <footer class="annotate-actions">
      <button type="button" class="button button-secondary annotate-copy" ${i18nText("Copy the prompt")}></button>
      <button type="button" class="button button-secondary annotate-paste-toggle" ${i18nText("Paste the answer")}></button>
      <button type="button" class="button button-primary annotate-ask" ${i18nText("Apply with the AI")}></button>
    </footer>
  `;
  panelHost.append(panel);

  const list = panel.querySelector<HTMLOListElement>(".annotate-list")!;
  const empty = panel.querySelector<HTMLElement>(".annotate-empty")!;
  const general = panel.querySelector<HTMLTextAreaElement>(".annotate-general")!;
  const pasteBox = panel.querySelector<HTMLElement>(".annotate-paste")!;
  const pasteArea = pasteBox.querySelector<HTMLTextAreaElement>("textarea")!;
  const status = panel.querySelector<HTMLElement>(".annotate-status")!;
  const askButton = panel.querySelector<HTMLButtonElement>(".annotate-ask")!;

  let tool: AnnotationKind = "note";
  let marks: SlideAnnotation[] = [];
  let nextId = 1;
  let drawing: { mark: SlideAnnotation; startX: number; startY: number } | undefined;

  function setStatus(text: string, kind: "info" | "error" | "success" = "info"): void {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  function toSlide(event: PointerEvent): [number, number] {
    const rect = layer.getBoundingClientRect();
    const size = host.slideSize();
    return [
      Math.max(0, Math.min(size.width, ((event.clientX - rect.left) / rect.width) * size.width)),
      Math.max(0, Math.min(size.height, ((event.clientY - rect.top) / rect.height) * size.height))
    ];
  }

  function draw(): void {
    const size = host.slideSize();
    svg.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
    svg.replaceChildren();
    for (const mark of marks) {
      const group = document.createElementNS(SVG, "g");
      group.classList.add("annotate-mark");
      let labelX = mark.x;
      let labelY = mark.y;
      if (mark.kind === "zone") {
        const rect = document.createElementNS(SVG, "rect");
        rect.setAttribute("x", String(mark.x));
        rect.setAttribute("y", String(mark.y));
        rect.setAttribute("width", String(mark.w));
        rect.setAttribute("height", String(mark.h));
        rect.setAttribute("rx", "6");
        group.append(rect);
      } else if (mark.kind === "pen" && mark.points) {
        const path = document.createElementNS(SVG, "path");
        path.setAttribute("d", penPath(mark.points));
        group.append(path);
        [labelX, labelY] = mark.points[0] ?? [mark.x, mark.y];
      }
      const badge = document.createElementNS(SVG, "circle");
      badge.setAttribute("cx", String(labelX));
      badge.setAttribute("cy", String(labelY));
      badge.setAttribute("r", "15");
      badge.classList.add("annotate-badge");
      const number = document.createElementNS(SVG, "text");
      number.setAttribute("x", String(labelX));
      number.setAttribute("y", String(labelY + 6));
      number.textContent = String(mark.id);
      group.append(badge, number);
      svg.append(group);
    }
  }

  function renderList(focusId?: number): void {
    empty.hidden = marks.length > 0;
    list.replaceChildren();
    for (const mark of marks) {
      const item = document.createElement("li");
      const number = document.createElement("span");
      number.className = "annotate-number";
      number.textContent = String(mark.id);
      const text = document.createElement("textarea");
      text.rows = 2;
      text.value = mark.text;
      text.placeholder = t("What should change here?");
      text.addEventListener("input", () => { mark.text = text.value; });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "annotate-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", t("Remove this mark"));
      remove.addEventListener("click", () => {
        marks = marks.filter((other) => other !== mark);
        draw();
        renderList();
      });
      item.append(number, text, remove);
      list.append(item);
      if (mark.id === focusId) window.setTimeout(() => text.focus(), 0);
    }
  }

  layer.addEventListener("pointerdown", (event) => {
    if (panel.hidden || event.button !== 0) return;
    event.preventDefault();
    const [x, y] = toSlide(event);
    const mark: SlideAnnotation = { id: nextId, kind: tool, x, y, w: 0, h: 0, text: "" };
    if (tool === "note") {
      nextId += 1;
      marks.push(mark);
      draw();
      renderList(mark.id);
      return;
    }
    if (tool === "pen") mark.points = [[x, y]];
    drawing = { mark, startX: x, startY: y };
    marks.push(mark);
    layer.setPointerCapture(event.pointerId);
  });
  layer.addEventListener("pointermove", (event) => {
    if (!drawing) return;
    const [x, y] = toSlide(event);
    const mark = drawing.mark;
    if (mark.kind === "zone") {
      mark.x = Math.min(drawing.startX, x);
      mark.y = Math.min(drawing.startY, y);
      mark.w = Math.abs(x - drawing.startX);
      mark.h = Math.abs(y - drawing.startY);
    } else if (mark.points) {
      mark.points.push([x, y]);
      const xs = mark.points.map((point) => point[0]);
      const ys = mark.points.map((point) => point[1]);
      mark.x = Math.min(...xs);
      mark.y = Math.min(...ys);
      mark.w = Math.max(...xs) - mark.x;
      mark.h = Math.max(...ys) - mark.y;
    }
    draw();
  });
  layer.addEventListener("pointerup", () => {
    if (!drawing) return;
    const mark = drawing.mark;
    drawing = undefined;
    if (mark.w < 8 && mark.h < 8) {
      // A click with Zone or Pen: keep it as a note.
      mark.kind = "note";
      delete mark.points;
    }
    nextId += 1;
    draw();
    renderList(mark.id);
  });

  panel.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((button) => {
    button.addEventListener("click", () => {
      tool = button.dataset.tool as AnnotationKind;
      panel.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
      layer.dataset.tool = tool;
    });
  });
  panel.querySelector(".annotate-clear")!.addEventListener("click", () => reset());
  panel.querySelector(".annotate-close")!.addEventListener("click", () => {
    close();
    host.onClose();
  });
  panel.querySelector(".annotate-paste-toggle")!.addEventListener("click", () => {
    pasteBox.hidden = !pasteBox.hidden;
    if (!pasteBox.hidden) pasteArea.focus();
  });

  async function buildRequest(): Promise<string | undefined> {
    if (!marks.length && !general.value.trim()) {
      setStatus(t("Draw at least one mark on the slide first."), "error");
      return undefined;
    }
    const blocks = marks.length ? await host.hitTest(marks.map(annotationHitRect)) : [];
    return buildAnnotationRequest(marks, blocks, host.slideSize(), general.value);
  }

  panel.querySelector(".annotate-copy")!.addEventListener("click", async () => {
    try {
      const request = await buildRequest();
      if (!request) return;
      await navigator.clipboard.writeText(host.buildPrompt(request).prompt);
      pasteBox.hidden = false;
      setStatus(t("Prompt copied. Paste the AI's answer below."), "success");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error), "error");
    }
  });
  panel.querySelector(".annotate-apply")!.addEventListener("click", () => {
    try {
      host.applyAnswer(pasteArea.value);
      pasteArea.value = "";
      pasteBox.hidden = true;
      reset();
      setStatus(t("Changes applied. Ctrl+Z to go back."), "success");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error), "error");
    }
  });
  askButton.addEventListener("click", async () => {
    try {
      const request = await buildRequest();
      if (!request) return;
      host.ask(request);
      reset();
      setStatus(t("The AI is applying your annotations in the background…"), "info");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error), "error");
    }
  });

  function reset(): void {
    marks = [];
    nextId = 1;
    drawing = undefined;
    general.value = "";
    draw();
    renderList();
  }

  function open(): void {
    applyTranslations(panel);
    panel.hidden = false;
    layer.hidden = false;
    layer.dataset.tool = tool;
    askButton.hidden = !host.connected();
    setStatus("");
    draw();
    renderList();
  }

  function close(): void {
    panel.hidden = true;
    layer.hidden = true;
    drawing = undefined;
  }

  layer.hidden = true;
  return { open, close, isOpen: () => !panel.hidden, reset };
}
