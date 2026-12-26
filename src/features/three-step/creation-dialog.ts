import { bindRulesForm, rulesFormHtml, rulesSummary } from "../deck-style/rules-form";
import { describeRules } from "../deck-style/theme-css";
import { readDeckContent, writeDeckContent, type SlideContentFields } from "../../core/model/deck-content";
import { applyTranslations, i18nAttr, i18nText, t } from "../../i18n/i18n";
import { createStandaloneSlideDocument } from "../../adapters/preview/slide-preview-document";
import { buildCompactDesignPrompt } from "./compact-prompt";
import { buildImprovementPrompt, buildImprovementRequest, type Improvement } from "../ai-prompt/art-direction";
import { resolveSlideAnswer, EditBlockError } from "../ai-prompt/edit-blocks";
import {
  buildAiPrompt,
  systemPromptFor,
  type AiPromptLanguage,
  type AiPromptOptions
} from "../ai-prompt/prompt-builder";
import type { AiTaskContext, CreationHost } from "./creation-host";
import {
  buildContentPrompt,
  buildContentUpdateRequest,
  buildDesignRequest,
  buildOutlinePrompt,
  CONTENT_SYSTEM_PROMPT,
  OUTLINE_SYSTEM_PROMPT,
  parseContentAnswer
} from "./creation-prompts";
import {
  applySlideDesign,
  backupSlides,
  createSlidesFromOutline,
  listCreationSlides,
  readSlideHtml,
  trackUntrackedSlides,
  setSlideContent,
  type CreationSlide
} from "./creation-workflow";
import { formatOutlineText, parseOutlineAnswer, parseOutlineText, type OutlineChapter } from "./outline";
import { ANIMATION_LEVEL_NAMES, animationControlHtml, bindAnimationControl, loadAnimationChoice, type AnimationChoice } from "../ai-prompt/animation-control";
import { bindStylePicker, paletteSwatches, graphicStyleName, stylePickerHtml } from "../deck-style/style-picker";
import { readDeckTheme } from "../../core/model/deck-theme";
import { buildRepairRequest, findStaticSlideIssues, measureSlideIssues, type SlideIssue } from "./slide-check";

type CreationStep = "structure" | "content" | "design";
type DesignMode = "create" | "update" | "rebuild";
/** What the unfolded part of a slide row does. */
type PanelMode = DesignMode | "improve" | "repair";
interface RowPanel {
  mode: PanelMode;
  comment: string;
  copied: boolean;
  answer: string;
}
interface DesignJob {
  slideId: string;
  mode: PanelMode;
  comment?: string;
}

export interface CreationDialogHandle {
  open(step?: CreationStep, opener?: HTMLElement): void;
  close(): void;
  /** The style changed elsewhere: updates the options bar if the window is open. */
  refresh(): void;
}

/**
 * "Create in 3 steps": structure (plan from a pasted text), content (text of
 * each slide, no design) and design (finished HTML slide, checked and
 * repaired once). Every step works with a connected Claude or by copy/paste.
 */
export function mountCreationDialog(appHost: HTMLElement, host: CreationHost): CreationDialogHandle {
  const dialog = document.createElement("dialog");
  dialog.className = "presenter-dialog creation-dialog";
  dialog.setAttribute("aria-labelledby", "creation-title");
  dialog.innerHTML = `
    <div class="creation-form">
      <header class="creation-header">
        <h2 id="creation-title" ${i18nText("Create in 3 steps")}></h2>
        <nav class="creation-steps" ${i18nAttr("aria-label", "Steps")}>
          <button type="button" class="creation-step" data-step="structure"><b>1</b> <span ${i18nText("Structure")}></span></button>
          <button type="button" class="creation-step" data-step="content"><b>2</b> <span ${i18nText("Content")}></span></button>
          <button type="button" class="creation-step" data-step="design"><b>3</b> <span ${i18nText("Design")}></span></button>
        </nav>
        <button type="button" class="dialog-close" ${i18nAttr("aria-label", "Close")}>×</button>
      </header>
      <div class="creation-options">
        <button type="button" class="creation-option" data-panel="style" aria-expanded="false"></button>
        <button type="button" class="creation-option" data-panel="animation" aria-expanded="false"></button>
        <button type="button" class="creation-option" data-panel="rules" aria-expanded="false"></button>
        <span class="creation-spacer"></span>
        <button type="button" class="creation-run-all">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8-1.8 5.2-1.8-5.2L5 10l5.2-1.8L12 3Z"></path></svg>
          <span ${i18nText("Generate everything")}></span>
        </button>
        <div class="creation-panel" hidden></div>
      </div>
      <p class="creation-status" role="status" aria-live="polite"></p>
      <div class="creation-body"></div>
    </div>
  `;
  appHost.append(dialog);

  const body = dialog.querySelector<HTMLElement>(".creation-body")!;
  const status = dialog.querySelector<HTMLElement>(".creation-status")!;
  const runAllButton = dialog.querySelector<HTMLButtonElement>(".creation-run-all")!;
  let step: CreationStep = "structure";
  let returnFocus: HTMLElement | undefined;
  /** Outline being edited at the structure step (kept while the dialog is closed). */
  let outlineText = "";
  const panel = dialog.querySelector<HTMLElement>(".creation-panel")!;
  const optionButtons = dialog.querySelectorAll<HTMLButtonElement>(".creation-option");
  /** Which options are unfolded under the bar (over the content, so it keeps its room). */
  let openPanel: "style" | "animation" | "rules" | undefined;

  let rulesTimer: number | undefined;
  /** Presentation rules (sizes, fonts, rules for the AI), unfolded over the content like the other options. */
  function renderRulesPanel(): void {
    panel.innerHTML = rulesFormHtml();
    applyTranslations(panel);
    bindRulesForm(panel, host.rules(), (next) => {
      window.clearTimeout(rulesTimer);
      rulesTimer = window.setTimeout(() => {
        host.setRules(next);
        renderOptions();
      }, 350);
    });
  }

  function renderOptions(): void {
    const theme = readDeckTheme(host.document()!);
    optionButtons.forEach((button) => {
      const kind = button.dataset.panel;
      button.setAttribute("aria-expanded", String(openPanel === kind));
      // The graphic style is a design choice: offered at the design step only.
      button.hidden = kind === "style" && step !== "design";
      button.innerHTML = kind === "style"
        ? `<span>${esc(t("Graphic style"))}</span><strong>${esc(graphicStyleName(theme))}</strong><span class="creation-swatches" aria-hidden="true">${paletteSwatches(theme.palette)}</span>`
        : kind === "rules"
          ? `<span>${esc(t("Presentation rules"))}</span><strong>${esc(theme.rules ? rulesSummary(theme.rules) : t("Auto"))}</strong>`
          : `<span>${esc(t("Animation"))}</span><strong>${esc(t(ANIMATION_LEVEL_NAMES[animation.level]))}</strong>`;
    });
  }

  function renderPanel(): void {
    panel.hidden = !openPanel;
    panel.dataset.panel = openPanel ?? "";
    if (openPanel === "style") {
      const theme = readDeckTheme(host.document()!);
      panel.innerHTML = stylePickerHtml(theme) + `
        <div class="creation-row">
          <span class="creation-hint">${esc(t("Applied to every slide, including those already designed."))}</span>
          <span class="creation-spacer"></span>
          <button type="button" class="button button-secondary creation-more-style">${esc(t("Colours, AI style, preview…"))}</button>
        </div>`;
      bindStylePicker(panel, theme, (next) => {
        host.applyStyle(next);
        renderOptions();
        renderPanel();
      });
      panel.querySelector(".creation-more-style")!.addEventListener("click", (event) => host.openStyleDialog(event.currentTarget as HTMLElement));
    } else if (openPanel === "animation") {
      panel.innerHTML = animationControlHtml(animation);
      bindAnimationControl(panel, (choice) => {
        animation = choice;
        renderOptions();
      });
    } else if (openPanel === "rules") renderRulesPanel();
    else panel.replaceChildren();
  }

  function setPanel(next: typeof openPanel): void {
    openPanel = next;
    renderOptions();
    renderPanel();
  }
  optionButtons.forEach((button) => button.addEventListener("click", () => {
    const kind = button.dataset.panel as "style" | "animation" | "rules";
    setPanel(openPanel === kind ? undefined : kind);
  }));
  dialog.addEventListener("pointerdown", (event) => {
    if (openPanel && event.target instanceof Element && !event.target.closest(".creation-panel, .creation-option")) setPanel(undefined);
  });
  dialog.addEventListener("cancel", (event) => {
    if (!openPanel || event.target !== dialog) return;
    event.preventDefault();
    const button = dialog.querySelector<HTMLElement>(`.creation-option[data-panel="${openPanel}"]`);
    setPanel(undefined);
    button?.focus();
  });
  let slideCount = 0;
  /** The structure step shows the source text first, then the plan. */
  let structurePart: "source" | "plan" = "source";
  let animation: AnimationChoice = loadAnimationChoice();
  const checks = new Map<string, SlideIssue[]>();
  /** Documents whose design step already offered the style. */
  const styleOffered = new WeakSet<object>();
  /** The code each slide had when it was checked: changed elsewhere (code editor, Arrange), it is checked again. */
  const checkedHtml = new Map<string, string>();
  const rechecking = new Set<string>();
  function rememberCheck(slideId: string, issues: SlideIssue[]): void {
    checks.set(slideId, issues);
    checkedHtml.set(slideId, readSlideHtml(host.document()!, slideId) ?? "");
  }
  function recheckChangedSlides(): void {
    const document = host.document();
    if (!document) return;
    for (const slideId of checks.keys()) {
      const html = readSlideHtml(document, slideId);
      if (html === undefined) { checks.delete(slideId); continue; }
      if (html === checkedHtml.get(slideId) || rechecking.has(slideId)) continue;
      rechecking.add(slideId);
      void checkSlide(slideId, html).then((issues) => {
        if (host.document() !== document || readSlideHtml(document, slideId) !== html) return;
        checks.set(slideId, issues);
        checkedHtml.set(slideId, html);
        if (dialog.open && step === "design") render();
      }).catch(() => undefined).finally(() => rechecking.delete(slideId));
    }
  }
  /** The unfolded slide rows, with what was typed in them. */
  const panels = new Map<string, RowPanel>();

  dialog.querySelector(".dialog-close")!.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => returnFocus?.focus());
  dialog.querySelectorAll<HTMLButtonElement>(".creation-step").forEach((button) => {
    button.addEventListener("click", () => {
      step = button.dataset.step as CreationStep;
      setStatus("");
      render();
    });
  });
  runAllButton.addEventListener("click", () => void runEverything());
  host.onAiBusyChange(() => {
    if (dialog.open) render();
  });

  function language(): string {
    return host.presentationLanguage();
  }

  function promptLanguage(): AiPromptLanguage {
    const base = language().toLowerCase().split("-")[0];
    return base === "fr" || base === "en" || base === "it" ? base : "auto";
  }

  function setStatus(text: string, kind: "info" | "error" | "success" = "info"): void {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  // ---------------------------------------------------------------- render

  function render(): void {
    const document = host.document();
    if (!document) {
      dialog.close();
      return;
    }
    // Slides added by hand since the last visit join the lists ("to fill", or designed).
    if (trackUntrackedSlides(document, language()).length) host.changed({ structure: true });
    if (step !== "design" && openPanel === "style") {
      openPanel = undefined;
      renderPanel();
    } else if (step === "design" && !styleOffered.has(document) && listCreationSlides(document).every((item) => item.content.stage !== "design")) {
      // First visit of the design step: the style is chosen now, before any slide is designed.
      styleOffered.add(document);
      openPanel = "style";
      renderPanel();
    }
    const connected = Boolean(host.connectedLabel());
    const busy = host.aiBusy();
    renderOptions();
    runAllButton.disabled = busy || !connected;
    runAllButton.title = connected ? t("The AI writes the plan, the content and the design of every slide from your text. You can stop it or edit at any time.") : t("Connect the AI first (button at the top right)");
    dialog.querySelectorAll<HTMLButtonElement>(".creation-step").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.step === step);
      button.setAttribute("aria-current", button.dataset.step === step ? "step" : "false");
    });
    applyTranslations(dialog);
    if (step === "structure") renderStructure(connected, busy);
    else if (step === "content") renderContent(connected, busy);
    else renderDesign(connected, busy);
  }

  /** The plan of the slides already created, for a return to step 1. */
  function outlineFromSlides(): string {
    const chapters: OutlineChapter[] = [];
    for (const item of listCreationSlides(host.document()!)) {
      let chapter = chapters[chapters.length - 1];
      if (!chapter || chapter.title !== item.chapterTitle) chapters.push(chapter = { title: item.chapterTitle, slides: [] });
      chapter.slides.push({ title: item.content.title, brief: item.content.brief ?? "" });
    }
    return formatOutlineText(chapters);
  }

  function renderStructure(connected: boolean, busy: boolean): void {
    const document = host.document()!;
    const content = readDeckContent(document);
    const totalSlides = document.manifest.chapters.reduce((sum, chapter) => sum + chapter.slides.length, 0);
    const pristine = totalSlides <= 1 && Object.keys(content.slides).length === 0;
    const outline = parseOutlineText(outlineText, t("Chapter 1"));
    const count = outline.reduce((sum, chapter) => sum + chapter.slides.length, 0);
    // Step 1 already done: the source text and the plan are shown together.
    const created = listCreationSlides(document, content).length > 0;
    if (created && !outlineText.trim()) outlineText = outlineFromSlides();
    const sourceHtml = `
        <label class="creation-field">
          <span>${esc(t("Source text"))}</span>
          <textarea class="creation-source" rows="12" placeholder="${esc(t("Paste the text to present: notes, an article, a report…"))}"></textarea>
        </label>
        <div class="creation-row">
          <label class="creation-inline">
            <span>${esc(t("Number of slides"))}</span>
            <input type="number" class="app-settings-select creation-count" min="1" max="60" step="1" placeholder="${esc(t("Auto"))}">
          </label>
          <span class="creation-spacer"></span>
          ${created ? "" : `<button type="button" class="button button-secondary creation-to-plan">${esc(outlineText.trim() ? t("See the plan") : t("I already have a plan"))} →</button>`}
          <button type="button" class="button ${connected ? "button-secondary" : "button-primary"} creation-copy-outline">${esc(t("Copy the plan prompt"))}</button>
          ${connected ? `<button type="button" class="button button-primary creation-ask-outline" ${busy ? "disabled" : ""}>${esc(t("Propose the plan with the AI"))}</button>` : ""}
        </div>
        <small class="creation-hint">${esc(t("Leave the number empty to let the AI choose."))}</small>
      `;
    const bindSource = (): void => {
      const source = body.querySelector<HTMLTextAreaElement>(".creation-source")!;
      const countInput = body.querySelector<HTMLInputElement>(".creation-count")!;
      source.value = content.sourceText;
      countInput.value = slideCount ? String(slideCount) : "";
      const saveSource = (): void => {
        const current = readDeckContent(host.document()!);
        if (current.sourceText === source.value) return;
        current.sourceText = source.value;
        writeDeckContent(host.document()!, current);
        host.changed({ coalesceKey: "creation-source" });
      };
      source.addEventListener("change", saveSource);
      countInput.addEventListener("input", () => {
        const value = Math.round(Number(countInput.value));
        slideCount = Number.isFinite(value) && value > 0 ? Math.min(60, value) : 0;
      });
      body.querySelector(".creation-to-plan")?.addEventListener("click", () => {
        saveSource();
        structurePart = "plan";
        render();
      });
      body.querySelector(".creation-copy-outline")!.addEventListener("click", () => {
        if (!source.value.trim()) {
          setStatus(t("Paste the source text first."), "error");
          source.focus();
          return;
        }
        saveSource();
        void copyPrompt(() => buildOutlinePrompt({
          sourceText: source.value,
          deckTitle: host.document()!.manifest.title,
          language: language(),
          slideCount
        }), t("Plan prompt copied. Paste the AI's answer in the Plan field.")).then((copied) => {
          if (!copied) return;
          structurePart = "plan";
          render();
          body.querySelector<HTMLTextAreaElement>(".creation-outline")?.focus();
        });
      });
      body.querySelector(".creation-ask-outline")?.addEventListener("click", () => {
        saveSource();
        void askOutline(source.value);
      });
    };
    // One thing at a time: the source text first, then the plan.
    if (structurePart === "source" && !created) {
      body.innerHTML = `<p class="creation-substep"><b>1a</b> ${esc(t("Paste the text to present, then ask for the plan."))}</p>` + sourceHtml;
      bindSource();
      return;
    }

    body.innerHTML = (created ? sourceHtml : "") + `
      <p class="creation-substep" ${created ? "hidden" : ""}><b>1b</b> ${esc(t("Paste the AI's answer, or write the plan: one line per slide."))}</p>
      <label class="creation-field">
        <span>${esc(t("Plan — one line per slide, editable"))}</span>
        <textarea class="creation-outline" rows="14" spellcheck="false" placeholder="${esc(t("# Chapter\n- Slide title :: what the slide must convey\n\nYou can also paste the AI's answer here."))}"></textarea>
        <small class="creation-hint">${esc(t("For a slide with a video, add [VIDEO: what it shows] at the end of its line."))}</small>
      </label>
      <div class="creation-row">
        ${created ? "" : `<button type="button" class="button button-secondary creation-to-source">← ${esc(t("Source text"))}</button>`}
        <label class="creation-check" ${pristine ? "hidden" : ""}>
          <input type="checkbox" class="creation-replace" checked>
          <span>${esc(t("Replace the existing slides (a backup copy is kept in the .pmaker)"))}</span>
        </label>
        <span class="creation-spacer"></span>
        <button type="button" class="button button-primary creation-create" ${count ? "" : "disabled"}>${esc(createLabel(count))}</button>
      </div>
    `;
    const outlineInput = body.querySelector<HTMLTextAreaElement>(".creation-outline")!;
    const createButton = body.querySelector<HTMLButtonElement>(".creation-create")!;
    outlineInput.value = outlineText;
    const refreshCount = (): void => {
      const total = parseOutlineText(outlineText, t("Chapter 1")).reduce((sum, chapter) => sum + chapter.slides.length, 0);
      createButton.disabled = total === 0;
      createButton.textContent = createLabel(total);
    };
    // A pasted JSON answer becomes the editable text format at once.
    const convertJson = (): boolean => {
      if (!/^\s*[{`]/.test(outlineInput.value)) return false;
      const parsed = parseOutlineAnswer(outlineInput.value, t("Chapter 1"));
      if (!parsed.length) return false;
      outlineText = formatOutlineText(parsed);
      outlineInput.value = outlineText;
      const total = parsed.reduce((sum, chapter) => sum + chapter.slides.length, 0);
      setStatus(t("Plan read: {count} slides. Check it, then create the slides.", { count: total }), "success");
      return true;
    };
    outlineInput.addEventListener("input", () => {
      outlineText = outlineInput.value;
      convertJson();
      refreshCount();
    });
    if (created) bindSource();
    body.querySelector(".creation-to-source")?.addEventListener("click", () => {
      structurePart = "source";
      render();
    });
    createButton.addEventListener("click", () => {
      const replace = pristine || body.querySelector<HTMLInputElement>(".creation-replace")!.checked;
      createFromOutline(parseOutlineAnswer(outlineInput.value, t("Chapter 1")), replace, readDeckContent(host.document()!).sourceText);
      step = "content";
      render();
    });
  }

  function renderContent(connected: boolean, busy: boolean): void {
    const slides = listCreationSlides(host.document()!);
    if (slides.length === 0) {
      body.innerHTML = `<p class="creation-empty">${esc(t("Create the slides from a plan first (step 1)."))}</p>`;
      return;
    }
    const missing = slides.filter((item) => item.content.stage === "outline").length;
    body.innerHTML = `
      <p class="dialog-description">${esc(t("The text of each slide, without design: title, key points, exact data and speaker notes. Edit freely; the design step uses it."))}</p>
      <div class="creation-row">
        <button type="button" class="button ${connected ? "button-secondary" : "button-primary"} creation-copy-content">${esc(t("Copy the content prompt"))}</button>
        <button type="button" class="button button-secondary creation-toggle-paste">${esc(t("Paste the answer"))}</button>
        <span class="creation-spacer"></span>
        ${connected ? `<button type="button" class="button button-primary creation-ask-content" ${busy ? "disabled" : ""}>${esc(missing ? t("Write the missing content with the AI ({count})", { count: missing }) : t("Rewrite all content with the AI"))}</button>` : ""}
      </div>
      <div class="creation-paste" hidden>
        <textarea rows="5" spellcheck="false" placeholder="${esc(t("Paste the AI's JSON answer here…"))}"></textarea>
        <button type="button" class="button button-primary creation-apply-content">${esc(t("Apply the answer"))}</button>
      </div>
      <ol class="creation-list">
        ${slides.map((item, index) => `
          <li class="creation-card" data-slide="${esc(item.slide.id)}">
            <div class="creation-card-head">
              <span class="creation-number">${index + 1}</span>
              <input class="creation-title-input" value="${esc(item.content.title)}" aria-label="${esc(t("Title"))}">
              ${stageBadge(item)}
            </div>
            ${item.content.brief ? `<p class="creation-brief">${esc(item.content.brief)}</p>` : ""}
            <div class="creation-card-grid">
              <label><span>${esc(t("Key points (one per line)"))}</span><textarea rows="4" data-field="points">${esc(item.content.points.join("\n"))}</textarea></label>
              <label><span>${esc(t("Exact data (one per line)"))}</span><textarea rows="4" data-field="data">${esc(item.content.data.join("\n"))}</textarea></label>
              <label class="creation-notes"><span>${esc(t("Speaker notes"))}</span><textarea rows="3" data-field="notes">${esc(item.content.notes)}</textarea></label>
            </div>
          </li>`).join("")}
      </ol>
      <div class="creation-row creation-next-row">
        <span class="creation-hint">${esc(missing ? t("{count} slide(s) still without content.", { count: missing }) : t("Every slide has its content."))}</span>
        <span class="creation-spacer"></span>
        <button type="button" class="button ${missing ? "button-secondary" : "button-primary"} creation-next-design">${esc(t("Next: design"))} →</button>
      </div>
    `;
    body.querySelector(".creation-next-design")!.addEventListener("click", () => {
      step = "design";
      setStatus("");
      render();
    });
    const pasteBox = body.querySelector<HTMLElement>(".creation-paste")!;
    // The answer is applied as soon as a complete JSON is pasted.
    pasteBox.querySelector("textarea")!.addEventListener("input", (event) => {
      const value = (event.currentTarget as HTMLTextAreaElement).value;
      if (!/^\s*[{`]/.test(value)) return;
      try {
        const count = applyContentAnswer(value, slides.map((item) => item.slide.id));
        render();
        setStatus(t("Content applied to {count} slides.", { count }) + " " + t("Check it, then go on to the design."), "success");
      } catch {
        // Not complete yet: "Apply the answer" stays available and explains what is wrong.
      }
    });
    body.querySelector(".creation-toggle-paste")!.addEventListener("click", () => {
      pasteBox.hidden = !pasteBox.hidden;
      if (!pasteBox.hidden) pasteBox.querySelector("textarea")!.focus();
    });
    body.querySelector(".creation-copy-content")!.addEventListener("click", () => {
      void copyPrompt(() => contentPrompt(slides.filter((item) => item.content.stage === "outline").length ? slides.filter((item) => item.content.stage === "outline") : slides),
        t("Prompt copied. Paste it in your AI, then paste its answer below.")).then((copied) => {
        if (!copied) return;
        pasteBox.hidden = false;
        pasteBox.querySelector("textarea")!.focus();
      });
    });
    body.querySelector(".creation-apply-content")!.addEventListener("click", () => {
      try {
        const count = applyContentAnswer(pasteBox.querySelector("textarea")!.value, slides.map((item) => item.slide.id));
        setStatus(t("Content applied to {count} slides.", { count }), "success");
        render();
      } catch (error) {
        setStatus(errorText(error), "error");
      }
    });
    body.querySelector(".creation-ask-content")?.addEventListener("click", () => {
      const targets = missing ? slides.filter((item) => item.content.stage === "outline") : slides;
      void runContent(targets.map((item) => item.slide.id));
    });
    body.querySelectorAll<HTMLElement>(".creation-card").forEach((card) => {
      const slideId = card.dataset.slide!;
      const save = () => {
        const fields: SlideContentFields = {
          title: card.querySelector<HTMLInputElement>(".creation-title-input")!.value.trim(),
          points: lines(card.querySelector<HTMLTextAreaElement>('[data-field="points"]')!.value),
          data: lines(card.querySelector<HTMLTextAreaElement>('[data-field="data"]')!.value),
          notes: card.querySelector<HTMLTextAreaElement>('[data-field="notes"]')!.value.trim()
        };
        setSlideContent(host.document()!, slideId, fields, language());
        host.changed({ structure: true, slideIds: [slideId], coalesceKey: `creation-content:${slideId}` });
        const item = listCreationSlides(host.document()!).find((entry) => entry.slide.id === slideId);
        if (item) card.querySelector(".creation-stage")!.outerHTML = stageBadge(item);
      };
      card.querySelectorAll("input, textarea").forEach((field) => field.addEventListener("change", save));
    });
  }

  function renderDesign(connected: boolean, busy: boolean): void {
    const slides = listCreationSlides(host.document()!);
    if (slides.length === 0) {
      body.innerHTML = `<p class="creation-empty">${esc(t("Create the slides from a plan first (step 1)."))}</p>`;
      return;
    }
    recheckChangedSlides();
    const pending = slides.filter((item) => item.content.stage !== "design" || item.outdated);
    body.innerHTML = `
      <details class="creation-help"><summary>${esc(t("How it works"))}</summary><p>${esc(t("The AI turns each slide's content into a finished slide in the deck style, away from the overlay areas. Each slide is checked (text out of the slide, cut off or over an overlay) and repaired once. Once designed, the HTML is the reference: later content changes are applied as targeted edits."))}</p></details>
      <div class="creation-row">
        <span class="creation-hint">${esc(t("Design each slide, then “Improve” it as many times as you like, with your comments."))}</span>
        <span class="creation-spacer"></span>
        ${connected ? `<button type="button" class="button button-primary creation-design-all" ${busy || pending.length === 0 ? "disabled" : ""}>${esc(t("Design the {count} remaining slides", { count: pending.length }))}</button>` : ""}
      </div>
      <ol class="creation-list creation-design-list">
        ${slides.map((item, index) => {
          const issues = checks.get(item.slide.id);
          const mode = designMode(item);
          const panel = panels.get(item.slide.id);
          const button = (kind: PanelMode, label: string, primary = false): string =>
            `<button type="button" class="button ${primary ? "button-primary" : "button-secondary"} creation-row-action" data-mode="${kind}" aria-expanded="${panel?.mode === kind}">${esc(label)}</button>`;
          return `
          <li class="creation-design-row" data-slide="${esc(item.slide.id)}">
            <div class="creation-card-head">
              <span class="creation-number">${index + 1}</span>
              <button type="button" class="creation-open-slide" title="${esc(t("Open this slide"))}">${esc(item.slide.title ?? item.content.title)}</button>
              ${stageBadge(item)}
              <span class="creation-row-actions">
                ${mode === "rebuild" ? button("improve", t("Improve")) + button("rebuild", t("Design again")) : button(mode, mode === "update" ? t("Update") : t("Design"), true)}
              </span>
            </div>
            ${issues?.length ? `<div class="creation-row"><ul class="creation-issues">${issues.map((issue) => `<li>${esc(issueText(issue))}</li>`).join("")}</ul><span class="creation-spacer"></span><button type="button" class="button button-secondary creation-row-action" data-mode="repair" aria-expanded="${panel?.mode === "repair"}">${esc(t("Correct"))}</button></div>` : ""}
            ${panel ? `
            <div class="creation-row-panel">
              <p class="creation-hint">${esc(panelHint(panel.mode, connected))}</p>
              ${panel.mode === "improve" ? `<textarea class="creation-comment" rows="2" aria-label="${esc(t("Your comment (optional)"))}" placeholder="${esc(t("Your comment (optional): what you would like to change or see on this slide…"))}">${esc(panel.comment)}</textarea>` : ""}
              <div class="creation-row">
                <span class="creation-spacer"></span>
                <button type="button" class="button ${connected || panel.copied ? "button-secondary" : "button-primary"} creation-copy-design" title="${esc(t("Copy the prompt to paste in any AI (ChatGPT, Claude.ai…)"))}">${esc(panel.copied ? t("Copy the prompt again") : t("Copy the prompt"))}</button>
                ${connected ? `<button type="button" class="button button-primary creation-design" ${busy ? "disabled" : ""}>${esc(t("Do it with the AI"))}</button>` : ""}
              </div>
              ${panel.copied ? `
              <div class="creation-paste">
                <textarea rows="4" spellcheck="false" aria-label="${esc(t("Paste the result"))}" placeholder="${esc(t("Paste the answer: a complete HTML document or FIND/REPLACE blocks…"))}">${esc(panel.answer)}</textarea>
                <button type="button" class="button button-primary creation-apply-design">${esc(t("Apply to this slide"))}</button>
              </div>` : ""}
            </div>` : ""}
          </li>`;
        }).join("")}
      </ol>
    `;
    body.querySelector(".creation-design-all")?.addEventListener("click", () => {
      void runDesign(pending.map((item) => ({ slideId: item.slide.id, mode: item.outdated ? "update" as const : "create" as const })));
    });
    body.querySelectorAll<HTMLElement>(".creation-design-row").forEach((row) => {
      const slideId = row.dataset.slide!;
      const item = slides.find((entry) => entry.slide.id === slideId)!;
      const panel = panels.get(slideId);
      row.querySelector(".creation-open-slide")!.addEventListener("click", () => host.selectSlide(slideId));
      row.querySelectorAll<HTMLButtonElement>(".creation-row-action").forEach((button) => {
        button.addEventListener("click", () => {
          const mode = button.dataset.mode as PanelMode;
          if (panel?.mode === mode) {
            panels.delete(slideId);
            render();
            return;
          }
          panels.set(slideId, { mode, comment: panel?.comment ?? "", copied: false, answer: "" });
          // Nothing to choose or to write: the prompt is copied at once.
          if (!connected && mode !== "improve") void copyDesignPrompt(item);
          else {
            render();
            focusPanel(slideId, mode === "improve" ? ".creation-comment" : ".creation-design");
          }
        });
      });
      if (!panel) return;
      row.querySelector<HTMLTextAreaElement>(".creation-comment")?.addEventListener("input", (event) => {
        panel.comment = (event.currentTarget as HTMLTextAreaElement).value;
      });
      row.querySelector(".creation-copy-design")!.addEventListener("click", () => void copyDesignPrompt(item));
      row.querySelector(".creation-design")?.addEventListener("click", () => {
        panels.delete(slideId);
        void runDesign([{ slideId, mode: panel.mode, comment: panel.comment }]);
      });
      const answer = row.querySelector<HTMLTextAreaElement>(".creation-paste textarea");
      answer?.addEventListener("input", () => {
        panel.answer = answer.value;
      });
      row.querySelector(".creation-apply-design")?.addEventListener("click", () => {
        void applyPastedDesign(slideId, answer!.value, panel.mode);
      });
    });
  }

  function designMode(item: CreationSlide): DesignMode {
    return item.outdated ? "update" : item.content.stage === "design" ? "rebuild" : "create";
  }

  function panelHint(mode: PanelMode, connected: boolean): string {
    if (mode === "improve") return connected ? t("The AI looks at the slide again and makes it better.") : t("The AI looks at its slide again and makes it better. Send this prompt in the same chat.");
    if (mode === "repair") return connected ? t("The AI corrects the problems listed above.") : t("The AI corrects the problems listed above. Send this prompt in the same chat.");
    if (mode === "rebuild") return t("The AI designs this slide again from its content.");
    if (mode === "update") return t("The AI puts the new content in the slide and keeps its design.");
    return t("The AI turns the content of this slide into a finished design.");
  }

  function focusPanel(slideId: string, selector: string): void {
    const row = [...body.querySelectorAll<HTMLElement>(".creation-design-row")].find((entry) => entry.dataset.slide === slideId);
    row?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }

  /** Copies the prompt of the open panel, then shows where to paste the answer. */
  async function copyDesignPrompt(item: CreationSlide): Promise<void> {
    const slideId = item.slide.id;
    const panel = panels.get(slideId)!;
    const copied = await copyPrompt(() => {
      if (panel.mode === "improve") {
        return buildImprovementPrompt({ ...improvement(slideId, panel.comment), html: readSlideHtml(host.document()!, slideId) ?? "", rules: describeRules(host.rules()) });
      }
      if (panel.mode === "create" || panel.mode === "rebuild") {
        const content = readDeckContent(host.document()!).slides[slideId];
        const context = host.promptContext(slideId);
        if (!content || !context) throw new Error(t("The selected slide no longer exists."));
        const rules = describeRules(host.rules());
        return buildCompactDesignPrompt({ content, context, language: language(), animation, rules: panel.comment ? `${rules}\nThe user's request for this slide: ${panel.comment}` : rules });
      }
      return designRequest(slideId, panel.mode, panel.comment).prompt;
    }, panel.mode === "improve" || panel.mode === "repair"
      ? t("Prompt copied. Paste it in the same AI chat, then paste its answer below.")
      : t("Prompt copied. Paste it in your AI, then paste its answer below."));
    panel.copied = panel.copied || copied;
    render();
    focusPanel(slideId, copied ? ".creation-paste textarea" : ".creation-copy-design");
  }

  function improvement(slideId: string, comment: string): Improvement {
    return {
      title: listCreationSlides(host.document()!).find((entry) => entry.slide.id === slideId)?.slide.title ?? "",
      comment,
      problems: (checks.get(slideId) ?? []).map((issue) => issue.message)
    };
  }

  function stageBadge(item: CreationSlide): string {
    const [label, kind] = item.outdated
      ? [t("Design to update"), "outdated"]
      : item.content.stage === "design"
        ? [t("Designed"), "design"]
        : item.content.stage === "content"
          ? [t("Content written"), "content"]
          : [t("Plan only"), "outline"];
    return `<span class="creation-stage" data-stage="${kind}">${esc(label)}</span>`;
  }

  // --------------------------------------------------------------- actions

  async function copyPrompt(build: () => string, done: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(build());
      setStatus(done, "success");
      return true;
    } catch (error) {
      setStatus(errorText(error), "error");
      return false;
    }
  }

  function createFromOutline(outline: OutlineChapter[], replace: boolean, sourceText: string): string[] {
    const document = host.document()!;
    if (outline.length === 0) throw new Error(t("The plan is empty."));
    if (replace) {
      const existing = document.manifest.chapters.flatMap((chapter) => chapter.slides.map((slide) => slide.id));
      if (existing.length > 1) backupSlides(document, existing);
    }
    const created = createSlidesFromOutline(document, outline, { replace, language: language(), sourceText });
    host.changed({ structure: true });
    if (created[0]) host.selectSlide(created[0]);
    outlineText = formatOutlineText(outline);
    setStatus(t("{count} slides created. Step 2: write their content.", { count: created.length }), "success");
    return created;
  }

  function contentPrompt(targets: CreationSlide[]): string {
    const document = host.document()!;
    const all = listCreationSlides(document);
    const outline: OutlineChapter[] = [];
    for (const item of all) {
      let chapter = outline[outline.length - 1];
      if (!chapter || chapter.title !== item.chapterTitle) {
        chapter = { title: item.chapterTitle, slides: [] };
        outline.push(chapter);
      }
      chapter.slides.push({ title: item.content.title, brief: item.content.brief });
    }
    return buildContentPrompt({
      sourceText: readDeckContent(document).sourceText,
      deckTitle: document.manifest.title,
      language: language(),
      outline,
      slides: targets.map((item) => ({ id: item.slide.id, chapter: item.chapterTitle, title: item.content.title, brief: item.content.brief }))
    });
  }

  function applyContentAnswer(answer: string, ids: string[]): number {
    const document = host.document()!;
    const found = parseContentAnswer(answer, ids);
    const content = readDeckContent(document);
    for (const [id, fields] of found) {
      const entry = content.slides[id];
      if (!entry) continue;
      setSlideContent(document, id, { ...fields, title: fields.title || entry.title }, language(), content);
    }
    host.changed({ structure: true, slideIds: [...found.keys()] });
    return found.size;
  }

  function designOptions(operation: AiPromptOptions["operation"], request: string, modifyFormat?: "edits" | "document"): AiPromptOptions {
    return {
      operation,
      request,
      language: promptLanguage(),
      theme: "match",
      composition: "auto",
      animation,
      useDeckStyleReferences: true,
      modifyFormat
    };
  }

  /** Prompt (and fallback) for one slide's design step. */
  function designRequest(slideId: string, mode: PanelMode, comment = ""): { system: string; prompt: string; fallback?: { system: string; prompt: string } } {
    const entry = readDeckContent(host.document()!).slides[slideId];
    const context = host.promptContext(slideId);
    if (!entry || !context) throw new Error(t("The selected slide no longer exists."));
    if (mode === "repair") return repairRequest(slideId, readSlideHtml(host.document()!, slideId) ?? "", checks.get(slideId) ?? []);
    if (mode === "improve") {
      const options = designOptions("modify", buildImprovementRequest(improvement(slideId, comment)), "document");
      return { system: systemPromptFor(options), prompt: buildAiPrompt(options, context) };
    }
    if (mode === "update" && entry.designedFrom) {
      const request = buildContentUpdateRequest(entry.designedFrom, entry, language());
      const edits = designOptions("modify", request, "edits");
      const full = designOptions("modify", request, "document");
      return {
        system: systemPromptFor(edits),
        prompt: buildAiPrompt(edits, context),
        fallback: { system: systemPromptFor(full), prompt: buildAiPrompt(full, context) }
      };
    }
    const options = designOptions("replace", buildDesignRequest(entry, language()));
    return { system: systemPromptFor(options), prompt: buildAiPrompt(options, context) };
  }

  function repairRequest(slideId: string, html: string, issues: SlideIssue[]): { system: string; prompt: string } {
    const context = host.promptContext(slideId, html);
    if (!context) throw new Error(t("The selected slide no longer exists."));
    const options = designOptions("modify", buildRepairRequest(issues), "edits");
    return { system: systemPromptFor(options), prompt: buildAiPrompt(options, context) };
  }

  /** The slide as displayed: deck theme and media embedded. */
  function standaloneHtml(slideId: string, html: string): string {
    const document = host.document()!;
    const file = document.manifest.chapters.flatMap((chapter) => chapter.slides).find((slide) => slide.id === slideId)?.file ?? "slides/slide.html";
    return "<!doctype html>\n" + createStandaloneSlideDocument(document, file, html, { withoutVideos: true }).documentElement.outerHTML;
  }

  async function checkSlide(slideId: string, html: string): Promise<SlideIssue[]> {
    const context = host.promptContext(slideId, html);
    const statics = findStaticSlideIssues(html);
    const measured = context ? await measureSlideIssues(standaloneHtml(slideId, html), context.layoutConstraints) : [];
    return [...statics, ...measured];
  }

  async function applyPastedDesign(slideId: string, answer: string, mode: PanelMode): Promise<void> {
    const document = host.document()!;
    try {
      const current = readSlideHtml(document, slideId) ?? "";
      const html = resolveSlideAnswer(answer, current, mode === "create" || mode === "rebuild");
      applySlideDesign(document, slideId, html);
      host.changed({ structure: true, slideIds: [slideId] });
      const issues = await checkSlide(slideId, html);
      rememberCheck(slideId, issues);
      panels.delete(slideId);
      setStatus(issues.length ? t("Slide applied, with {count} problems to correct.", { count: issues.length }) : t("Slide applied and checked: no problem found."), issues.length ? "error" : "success");
      render();
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  }

  async function askOutline(sourceText: string): Promise<void> {
    if (!sourceText.trim()) {
      setStatus(t("Paste the source text first."), "error");
      return;
    }
    let prompt: string;
    try {
      prompt = buildOutlinePrompt({ sourceText, deckTitle: host.document()!.manifest.title, language: language(), slideCount });
    } catch (error) {
      setStatus(errorText(error), "error");
      return;
    }
    const startDocument = host.document();
    await host.runAiTask(t("The AI is proposing the plan…"), async (context) => {
      const outline = await outlineWithClaude(context, prompt);
      if (host.document() !== startDocument) return;
      outlineText = formatOutlineText(outline);
      structurePart = "plan";
      setStatus(t("Plan proposed: check it, edit it, then create the slides."), "success");
      if (dialog.open) render();
    });
  }

  async function outlineWithClaude(context: AiTaskContext, prompt: string): Promise<OutlineChapter[]> {
    const answer = await context.ask(OUTLINE_SYSTEM_PROMPT, prompt);
    const outline = parseOutlineAnswer(answer, t("Chapter 1"));
    if (outline.length === 0) throw new Error(t("The AI's answer contains no usable plan."));
    return outline;
  }

  async function runContent(slideIds: string[]): Promise<void> {
    const startDocument = host.document();
    await host.runAiTask(t("The AI is writing the content of {count} slides…", { count: slideIds.length }), async (context) => {
      await contentWithClaude(context, slideIds);
      if (host.document() === startDocument) setStatus(t("Content written. Check it, then go to step 3."), "success");
    });
  }

  async function contentWithClaude(context: AiTaskContext, slideIds: string[]): Promise<void> {
    const startDocument = host.document();
    const targets = listCreationSlides(startDocument!).filter((item) => slideIds.includes(item.slide.id));
    // Large decks are written in batches of 8 slides to keep answers short.
    for (let start = 0; start < targets.length; start += 8) {
      const batch = targets.slice(start, start + 8);
      if (targets.length > 8) {
        context.setLabel(t("The AI is writing the content ({from}–{to} of {total})…", { from: start + 1, to: start + batch.length, total: targets.length }));
      }
      const answer = await context.ask(CONTENT_SYSTEM_PROMPT, contentPrompt(batch));
      if (host.document() !== startDocument) return;
      applyContentAnswer(answer, batch.map((item) => item.slide.id));
      if (dialog.open) render();
    }
  }

  async function runDesign(jobs: DesignJob[]): Promise<void> {
    if (jobs.length === 0) return;
    await host.runAiTask(t("The AI is designing…"), async (context) => {
      await designWithClaude(context, jobs);
    });
  }

  async function designWithClaude(context: AiTaskContext, jobs: DesignJob[]): Promise<void> {
    const startDocument = host.document()!;
    const alreadyDesigned = jobs.filter((job) => job.mode !== "create").map((job) => job.slideId);
    if (alreadyDesigned.length > 1) {
      backupSlides(startDocument, alreadyDesigned);
    }
    let withIssues = 0;
    for (const [index, job] of jobs.entries()) {
      if (host.document() !== startDocument) return;
      const title = listCreationSlides(startDocument).find((item) => item.slide.id === job.slideId)?.slide.title ?? "";
      context.setLabel(jobs.length > 1
        ? t("The AI is designing “{title}” ({index} of {total})…", { title, index: index + 1, total: jobs.length })
        : t("The AI is designing “{title}”…", { title }));
      const request = designRequest(job.slideId, job.mode, job.comment);
      const current = readSlideHtml(startDocument, job.slideId) ?? "";
      let html: string;
      const answer = await context.ask(request.system, request.prompt);
      try {
        html = resolveSlideAnswer(answer, current, job.mode === "create" || job.mode === "rebuild");
      } catch (error) {
        if (!(error instanceof EditBlockError) || !request.fallback) throw error;
        html = resolveSlideAnswer(await context.ask(request.fallback.system, request.fallback.prompt), current);
      }
      let issues = await checkSlide(job.slideId, html);
      if (issues.length) {
        context.setLabel(t("The AI is correcting “{title}”…", { title }));
        try {
          const repair = repairRequest(job.slideId, html, issues);
          const repaired = resolveSlideAnswer(await context.ask(repair.system, repair.prompt), html);
          const remaining = await checkSlide(job.slideId, repaired);
          if (remaining.length <= issues.length) {
            html = repaired;
            issues = remaining;
          }
        } catch (error) {
          if (context.signal.aborted) throw error;
          // Keep the first version; its problems stay listed.
        }
      }
      if (host.document() !== startDocument) return;
      applySlideDesign(startDocument, job.slideId, html);
      rememberCheck(job.slideId, issues);
      if (issues.length) withIssues += 1;
      host.changed({ structure: true, slideIds: [job.slideId] });
      if (dialog.open) render();
    }
    setStatus(withIssues
      ? t("Design finished. {count} slides still have problems: see the list.", { count: withIssues })
      : t("Design finished. Every slide was checked."), withIssues ? "error" : "success");
    host.showMessage(t("Design finished. Ctrl+Z undoes the last slide."), "success");
  }

  /** "Generate everything": structure, content and design in one go. */
  async function runEverything(): Promise<void> {
    const document = host.document();
    if (!document) return;
    const sourceText = body.querySelector<HTMLTextAreaElement>(".creation-source")?.value ?? readDeckContent(document).sourceText;
    const existing = listCreationSlides(document);
    if (!sourceText.trim() && existing.length === 0) {
      step = "structure";
      render();
      setStatus(t("Paste the source text first."), "error");
      return;
    }
    await host.runAiTask(t("The AI is proposing the plan…"), async (context) => {
      let slideIds = existing.map((item) => item.slide.id);
      if (existing.length === 0) {
        const outline = await outlineWithClaude(context, buildOutlinePrompt({ sourceText, deckTitle: document.manifest.title, language: language(), slideCount }));
        const totalSlides = document.manifest.chapters.reduce((sum, chapter) => sum + chapter.slides.length, 0);
        slideIds = createFromOutline(outline, totalSlides <= 1, sourceText);
        step = "content";
        if (dialog.open) render();
      }
      const toWrite = listCreationSlides(document).filter((item) => slideIds.includes(item.slide.id) && item.content.stage === "outline");
      if (toWrite.length) {
        context.setLabel(t("The AI is writing the content of {count} slides…", { count: toWrite.length }));
        await contentWithClaude(context, toWrite.map((item) => item.slide.id));
      }
      step = "design";
      if (dialog.open) render();
      const toDesign = listCreationSlides(document)
        .filter((item) => slideIds.includes(item.slide.id) && (item.content.stage !== "design" || item.outdated))
        .map((item) => ({ slideId: item.slide.id, mode: item.outdated ? "update" as const : "create" as const }));
      await designWithClaude(context, toDesign);
    });
  }

  function issueText(issue: SlideIssue): string {
    const labels: Record<SlideIssue["kind"], string> = {
      navigation: t("Navigation of its own"),
      network: t("Internet resource"),
      outside: t("Text outside the slide"),
      clipped: t("Text cut off"),
      overlay: t("Text over an overlay"),
      collision: t("Text touching the drawing or another text")
    };
    const quoted = /“([^”]*)”/.exec(issue.message)?.[1];
    return labels[issue.kind] + (quoted ? ` — “${quoted}”` : "");
  }

  return {
    open(requested, opener) {
      if (!host.document()) return;
      returnFocus = opener;
      if (requested) step = requested;
      else {
        const slides = listCreationSlides(host.document()!);
        step = slides.length === 0 ? "structure" : slides.some((item) => item.content.stage === "outline") ? "content" : "design";
      }
      setStatus("");
      setPanel(undefined);
      render();
      if (!dialog.open) dialog.showModal();
    },
    close() {
      dialog.close();
    },
    refresh() {
      if (!dialog.open || !host.document()) return;
      renderOptions();
      renderPanel();
    }
  };
}

function createLabel(count: number): string {
  return count === 0 ? t("Create the slides") : count === 1 ? t("Create 1 slide") : t("Create {count} slides", { count });
}

function lines(value: string): string[] {
  return value.split(/\r?\n/).map((line) => line.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function esc(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
