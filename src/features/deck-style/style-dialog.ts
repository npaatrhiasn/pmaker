import {
  checkPaletteContrast,
  GRAPHIC_STYLE_IDS,
  PALETTE_PRESETS,
  readDeckTheme,
  rememberStyle,
  type SavedStyle,
  sanitizeTheme,
  type DeckPalette,
  type BuiltInStyleId,
  type DeckTheme
} from "../../core/model/deck-theme";
import { readStyleBundle, STYLE_FILE_EXTENSION, writeStyleFile, type StyleBundle } from "../../core/model/style-file";
import type { PmakerDocument } from "../../core/model/pmaker-document";
import { createStandaloneSlideDocument } from "../../adapters/preview/slide-preview-document";
import { bindRulesForm, rulesFormHtml } from "./rules-form";
import { applyTranslations, i18nAttr, i18nText, t, type MessageKey } from "../../i18n/i18n";
import type { AiTaskContext } from "../three-step/creation-host";
import { customStyleCard, customStyles, graphicStyleName, sameCustomStyle, STYLE_TEXT } from "./style-picker";
import { extractJsonValue } from "../three-step/outline";
import { languageName } from "../three-step/creation-prompts";
import { BAND_PROPOSAL_FORMAT, sanitizeBandProposal, type BandProposal } from "../presentation-overlays/band-proposal";

export interface StyleDialogHost {
  document(): PmakerDocument | undefined;
  /** Saves the theme in the document (one undo step) and refreshes the preview. */
  apply(theme: DeckTheme, bands?: BandProposal): void;
  onClose?(): void;
  connectedLabel(): string | undefined;
  runAiTask(label: string, task: (context: AiTaskContext) => Promise<void>): Promise<boolean>;
  presentationLanguage(): string;
}

export interface StyleDialogHandle {
  open(opener?: HTMLElement): void;
}

const PALETTE_FIELDS: Array<{ key: keyof Omit<DeckPalette, "id">; label: MessageKey }> = [
  { key: "background", label: "Background" },
  { key: "surface", label: "Cards" },
  { key: "text", label: "Text" },
  { key: "muted", label: "Secondary text" },
  { key: "accent", label: "Accent" },
  { key: "accent2", label: "Second accent" }
];

const STYLE_AI_SYSTEM = "You are the art director of PMaker, a presentation tool. You design graphic styles and colour palettes. Reply with one JSON object only.";

/** Sample slide built only with the catalog, to show a theme at a glance. */
const SAMPLE_TEXT = {
  en: ["Chapter 02 · Results", "A clear message, ", "three proofs.", "Reuse rate in one year", "Sort", "Every site sorts its waste at the source.", "Reuse", "Materials go back into new projects.", "Train", "Teams learn the right habits.", "Pilot"],
  fr: ["Chapitre 02 · Résultats", "Un message clair, ", "trois preuves.", "Taux de réemploi en un an", "Trier", "Chaque site trie ses déchets à la source.", "Réemployer", "Les matériaux repartent dans de nouveaux projets.", "Former", "Les équipes prennent les bons réflexes.", "Pilote"],
  it: ["Capitolo 02 · Risultati", "Un messaggio chiaro, ", "tre prove.", "Tasso di riuso in un anno", "Separare", "Ogni sito separa i rifiuti alla fonte.", "Riusare", "I materiali tornano in nuovi progetti.", "Formare", "I team imparano le buone abitudini.", "Pilota"]
};

function sampleSlide(language: string): string {
  const base = language.toLowerCase().split("-")[0] as keyof typeof SAMPLE_TEXT;
  const s = SAMPLE_TEXT[base] ?? SAMPLE_TEXT.en;
  return SAMPLE_SLIDE.replace(/\{(\d+)\}/g, (_, index: string) => s[Number(index)] ?? "");
}

const SAMPLE_SLIDE = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{width:1280px;height:720px;margin:0;overflow:hidden}
.top{display:grid;grid-template-columns:1.25fr 1fr;gap:var(--pm-gap);align-items:end;margin-bottom:34px}
</style></head><body><main class="pm-slide">
<div class="top"><div><p class="pm-eyebrow">{0}</p><h1 class="pm-title">{1}<span class="pm-accent">{2}</span></h1></div>
<div class="pm-kpi"><span class="pm-kpi-value">+42 %</span><span class="pm-kpi-label">{3}</span></div></div>
<div class="pm-grid-3">
<div class="pm-card"><h3 class="pm-card-title">{4}</h3><p>{5}</p></div>
<div class="pm-card"><h3 class="pm-card-title">{6}</h3><p>{7}</p></div>
<div class="pm-card"><h3 class="pm-card-title">{8}</h3><p>{9}</p></div>
</div>
<p class="pm-text" style="margin-top:30px"><span class="pm-tag">2027</span> <span class="pm-tag">{10}</span></p>
</main></body></html>`;

export function mountStyleDialog(appHost: HTMLElement, host: StyleDialogHost): StyleDialogHandle {
  const dialog = document.createElement("dialog");
  dialog.className = "presenter-dialog style-dialog";
  dialog.setAttribute("aria-labelledby", "style-dialog-title");
  dialog.innerHTML = `
    <div class="style-form">
      <header class="dialog-header">
        <div>
          <div class="eyebrow" ${i18nText("GLOBAL STYLE")}></div>
          <h2 id="style-dialog-title" ${i18nText("Style of the presentation")}></h2>
        </div>
        <button type="button" class="dialog-close" ${i18nAttr("aria-label", "Close")}>×</button>
      </header>
      <div class="style-layout">
        <div class="style-controls">
          <section class="style-saved-section" hidden>
            <h3 ${i18nText("Your styles")}></h3>
            <div class="style-saved"></div>
          </section>
          <section>
            <h3 ${i18nText("Graphic style")}></h3>
            <div class="style-cards"></div>
          </section>
          <section>
            <h3 ${i18nText("Colour palette")}></h3>
            <div class="style-palettes"></div>
            <div class="style-colors"></div>
            <ul class="style-contrast"></ul>
          </section>
          <section class="style-rules-section">
            <h3 ${i18nText("Presentation rules")}></h3>
            <p class="style-rules-intro" ${i18nText("Sizes and fonts applied to every slide, and rules the AI must follow.")}></p>
            <div class="style-rules"></div>
          </section>
          <section class="style-ai">
            <h3 ${i18nText("Create with AI")}></h3>
            <div class="style-ai-kind" role="radiogroup" ${i18nAttr("aria-label", "Create with AI")}>
              <label><input type="radio" name="style-ai-kind" value="style" checked> <span ${i18nText("A new graphic style and its palette")}></span></label>
              <label><input type="radio" name="style-ai-kind" value="palette"> <span ${i18nText("A palette only")}></span></label>
            </div>
            <textarea class="style-ai-brief" rows="2" ${i18nAttr("placeholder", "Describe the mood: e.g. serious and modern for a bank, warm for a festival…")}></textarea>
            <label class="style-ai-bands"><input type="checkbox" class="style-ai-bands-input"> <span ${i18nText("Also propose the header and footer")}></span></label>
            <div class="style-ai-actions">
              <button type="button" class="button button-secondary style-ai-copy" ${i18nText("Copy the prompt")}></button>
              <button type="button" class="button button-secondary style-ai-paste-toggle" ${i18nText("Paste the answer")}></button>
              <button type="button" class="button button-primary style-ai-ask" ${i18nText("Propose with Claude")}></button>
            </div>
            <div class="style-ai-paste" hidden>
              <textarea rows="3" ${i18nAttr("placeholder", "Paste the AI's JSON answer here…")}></textarea>
              <button type="button" class="button button-primary style-ai-apply" ${i18nText("Apply the answer")}></button>
            </div>
          </section>
          <section class="style-share">
            <h3 ${i18nText("Share")}></h3>
            <p ${i18nText("Export what is selected above to a file, to use it in another presentation or give it to someone.")}></p>
            <div class="style-ai-actions">
              <select class="style-export-what" ${i18nAttr("aria-label", "What to export")}>
                <option value="both" ${i18nText("Graphic style and palette")}></option>
                <option value="style" ${i18nText("Graphic style only")}></option>
                <option value="palette" ${i18nText("Palette only")}></option>
              </select>
              <button type="button" class="button button-secondary style-export" ${i18nText("Export")}></button>
              <button type="button" class="button button-secondary style-import" ${i18nText("Import a file")}></button>
              <input type="file" class="style-import-input" accept=".pmstyle,.json,application/json" hidden>
            </div>
          </section>
        </div>
        <div class="style-preview">
          <p class="style-preview-label" ${i18nText("Live preview")}></p>
          <div class="style-preview-frames"></div>
        </div>
      </div>
      <p class="creation-status style-status" role="status" aria-live="polite"></p>
      <footer class="dialog-actions">
        <button type="button" class="button button-secondary style-cancel" ${i18nText("Cancel")}></button>
        <button type="button" class="button button-primary style-apply" ${i18nText("Apply to all slides")}></button>
      </footer>
    </div>
  `;
  appHost.append(dialog);

  const cards = dialog.querySelector<HTMLElement>(".style-cards")!;
  const palettes = dialog.querySelector<HTMLElement>(".style-palettes")!;
  const colors = dialog.querySelector<HTMLElement>(".style-colors")!;
  const contrast = dialog.querySelector<HTMLElement>(".style-contrast")!;
  const frames = dialog.querySelector<HTMLElement>(".style-preview-frames")!;
  const status = dialog.querySelector<HTMLElement>(".style-status")!;
  const brief = dialog.querySelector<HTMLTextAreaElement>(".style-ai-brief")!;
  const pasteBox = dialog.querySelector<HTMLElement>(".style-ai-paste")!;
  const askButton = dialog.querySelector<HTMLButtonElement>(".style-ai-ask")!;
  const bandsInput = dialog.querySelector<HTMLInputElement>(".style-ai-bands-input")!;
  let draft: DeckTheme = sanitizeTheme(undefined);
  let proposedBands: BandProposal | undefined;
  let saved: SavedStyle[] = [];
  const savedSection = dialog.querySelector<HTMLElement>(".style-saved-section")!;
  const savedList = dialog.querySelector<HTMLElement>(".style-saved")!;
  let returnFocus: HTMLElement | undefined;
  let previewTimer: number | undefined;

  dialog.querySelector(".dialog-close")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".style-cancel")!.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    host.onClose?.();
    returnFocus?.focus();
  });
  dialog.querySelector(".style-apply")!.addEventListener("click", () => {
    if (draft.palette.id === "custom" && !isSaved(draft)) {
      remember({ name: t("My style {number}", { number: saved.length + 1 }), graphicStyle: draft.graphicStyle, custom: draft.custom, palette: { ...draft.palette } });
    }
    host.apply({ ...draft, savedStyles: saved }, proposedBands);
    dialog.close();
  });
  dialog.querySelector(".style-ai-paste-toggle")!.addEventListener("click", () => {
    pasteBox.hidden = !pasteBox.hidden;
  });
  dialog.querySelector(".style-ai-copy")!.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(buildStylePrompt());
      pasteBox.hidden = false;
      pasteBox.querySelector("textarea")!.focus();
      setStatus(t("Prompt copied. Paste the AI's answer below."), "success");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error), "error");
    }
  });
  dialog.querySelector(".style-ai-apply")!.addEventListener("click", () => {
    try {
      applyAiAnswer(pasteBox.querySelector("textarea")!.value);
      pasteBox.hidden = true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error), "error");
    }
  });
  const pasteArea = pasteBox.querySelector("textarea")!;
  pasteArea.addEventListener("paste", () => {
    pasteArea.value = "";
    window.setTimeout(() => dialog.querySelector<HTMLButtonElement>(".style-ai-apply")!.click());
  });

  const importInput = dialog.querySelector<HTMLInputElement>(".style-import-input")!;
  dialog.querySelector(".style-import")!.addEventListener("click", () => importInput.click());
  importInput.addEventListener("change", async () => {
    const file = importInput.files?.[0];
    importInput.value = "";
    if (!file) return;
    try {
      const bundle = readStyleBundle(extractJsonValue(await file.text()));
      if (!bundle) throw new Error(t("This file contains neither a graphic style nor a palette of PMaker."));
      useBundle(bundle, file.name.replace(/\.[^.]+$/, "").slice(0, 40));
      setStatus(t("Imported: check the preview, then apply it."), "success");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error), "error");
    }
  });
  dialog.querySelector(".style-export")!.addEventListener("click", () => {
    const what = dialog.querySelector<HTMLSelectElement>(".style-export-what")!.value;
    const entry = saved.find((item) => sameStyle(item, draft));
    const paletteName = entry?.name ?? (draft.palette.id === "custom" ? t("Palette") : draft.palette.id);
    const name = what === "palette" ? paletteName : what === "style" ? graphicStyleName(draft) : entry?.name ?? `${graphicStyleName(draft)} ${paletteName}`;
    const content = writeStyleFile({
      name: name.slice(0, 40),
      ...(what !== "palette" ? { graphicStyle: draft.graphicStyle, custom: draft.custom } : {}),
      ...(what !== "style" ? { palette: draft.palette } : {})
    });
    const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = (name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "style") + STYLE_FILE_EXTENSION;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setStatus(t("Exported: {file}", { file: link.download }), "success");
  });

  askButton.addEventListener("click", () => {
    void host.runAiTask(t("Claude is creating a style…"), async (context) => {
      const answer = await context.ask(STYLE_AI_SYSTEM, buildStylePrompt());
      applyAiAnswer(answer);
    });
  });

  function setStatus(text: string, kind: "info" | "error" | "success" = "info"): void {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  function buildStylePrompt(): string {
    const document = host.document();
    const description = brief.value.trim() || "A clear, modern and professional presentation.";
    const newStyle = dialog.querySelector<HTMLInputElement>('input[name="style-ai-kind"]:checked')!.value === "style";
    const answer = `{"name":"2-3 word name"${newStyle ? `,"custom":{"name":"2-3 word name of the graphic style","description":"its look in 5 to 9 words","radius":"…","border":"…","shadow":"…","cardBackground":"…","fontHeading":"…","fontBody":"…","headingWeight":700,"headingTracking":"-0.02em","css":["one rule","one rule"]}` : ""},"palette":{"background":"#…","surface":"#…","text":"#…","muted":"#…","accent":"#…","accent2":"#…"}`;
    return [
      newStyle ? "Design a new graphic style for the slides of a presentation, with its colour palette." : "Design the colour palette of a presentation.",
      `Presentation: ${document?.manifest.title || "(untitled)"} — written in ${languageName(host.presentationLanguage())}.`,
      `Wished mood: ${description}`,
      "",
      ...(newStyle ? [
        `THE GRAPHIC STYLE ("custom") — PMaker already has ${GRAPHIC_STYLE_IDS.join(", ")}. Yours must be recognisable at first sight beside them: a clear idea carried by the shapes, borders, shadows, type and background, not a variant of one of them.`,
        "It restyles slides that are already written, with these components: .pm-slide (whole slide, 1280 × 720), .pm-eyebrow (small label), .pm-title, .pm-subtitle, .pm-text, .pm-card, .pm-card-title, .pm-list > li (its ::before is the bullet), .pm-kpi, .pm-kpi-value, .pm-kpi-label, .pm-quote, .pm-image, .pm-table, .pm-table th, .pm-table td, .pm-tag, .pm-divider.",
        "- radius, border, shadow, cardBackground: CSS values of border-radius, border, box-shadow and background for the cards, figures, quotes, images and tables.",
        "- fontHeading, fontBody: font stacks made of fonts installed on Windows and macOS, ending with a generic family. No web font.",
        "- headingWeight: 100 to 900. headingTracking: letter-spacing in em.",
        "- css: 4 to 16 CSS rules, one string per rule, for what the values above cannot say: background of .pm-slide (gradients and patterns in pure CSS), title, label, tags, bullets, table heads, a ::before or ::after decoration.",
        "- Every colour is var(--pm-bg), var(--pm-surface), var(--pm-text), var(--pm-muted), var(--pm-accent) or var(--pm-accent-2), alone or in color-mix(in srgb, …): the style must also work with another palette, light or dark. Never a hex colour in custom.",
        "- Each selector starts with one of the classes above. No @rule, no url(), no animation. Do not set sizes, positions, margins or display of the components, they would break the slides; a ::before or ::after may be placed freely (position: absolute), and stays behind the content.",
        "- The text stays readable: a quiet background behind it, decorations faint or near the edges.",
        "",
        "THE PALETTE"
      ] : []),
      "palette: six hex colours — background (slide background), surface (cards), text, muted (secondary text), accent, accent2.",
      "Text must have a contrast of at least 4.5:1 on background and on surface; muted and accent at least 3:1 on background.",
      "",
      ...(bandsInput.checked ? [
        "",
        "Also propose the general overlays: a header band and a footer band drawn by PMaker above every slide (their colours follow the palette).",
        "Texts may use the tokens {title} (presentation), {chapter}, {slide}, {total} and {date}. Keep them short. Set enabled to false for a band the presentation does not need.",
        "Keep the footer's right side empty: the slide counter sits there.",
        `Add to the JSON object: ${BAND_PROPOSAL_FORMAT}`
      ] : []),
      "Reply with one JSON object only, valid, in one json code block. Inside its strings, use single quotes for CSS and no line break: " + answer + (bandsInput.checked ? ',"overlays":{…}}' : "}")
    ].join("\n");
  }

  function applyAiAnswer(answer: string): void {
    const value = extractJsonValue(answer);
    const bundle = readStyleBundle(value);
    if (!bundle) throw new Error(t("The answer contains no usable style. Copy the whole answer of the AI, or ask it again."));
    useBundle(bundle, t("AI style {number}", { number: saved.length + 1 }));
    proposedBands = bandsInput.checked ? sanitizeBandProposal((value as { overlays?: unknown }).overlays) : undefined;
    render();
    setStatus(proposedBands
      ? t("Style, header and footer proposed: check the preview, then apply them.")
      : t("Style proposed: check the preview, then apply it."), "success");
  }

  /** Takes the style, the palette or both, and keeps the result in "Your styles". */
  function useBundle(bundle: StyleBundle, fallbackName: string): void {
    if (bundle.graphicStyle) draft = { ...draft, graphicStyle: bundle.graphicStyle, custom: bundle.custom };
    if (bundle.palette) draft = { ...draft, palette: { ...bundle.palette } };
    remember({ name: bundle.name || fallbackName, graphicStyle: draft.graphicStyle, custom: draft.custom, palette: { ...draft.palette } });
    render();
  }

  function isSaved(theme: DeckTheme): boolean {
    return saved.some((entry) => sameStyle(entry, theme));
  }

  function remember(style: SavedStyle): void {
    saved = rememberStyle(saved, style);
    storeSavedStyles(saved);
  }

  function renderSaved(): void {
    savedSection.hidden = saved.length === 0;
    savedList.innerHTML = saved.map((entry, index) => {
      const selected = sameStyle(entry, draft);
      return `<div class="style-saved-item${selected ? " is-selected" : ""}">
        <button type="button" class="style-saved-pick" data-index="${index}" aria-pressed="${selected}">
          <span class="style-saved-swatches">${[entry.palette.background, entry.palette.surface, entry.palette.text, entry.palette.accent, entry.palette.accent2].map((color) => `<span style="background:${color}"></span>`).join("")}</span>
          <strong>${esc(entry.name)}</strong>
          <small>${esc(graphicStyleName(entry))}</small>
        </button>
        <button type="button" class="style-saved-remove" data-index="${index}" title="${esc(t("Remove"))}" aria-label="${esc(t("Remove"))}">×</button>
      </div>`;
    }).join("");
    savedList.querySelectorAll<HTMLButtonElement>(".style-saved-pick").forEach((button) => {
      button.addEventListener("click", () => {
        const entry = saved[Number(button.dataset.index)]!;
        draft = { ...draft, graphicStyle: entry.graphicStyle, custom: entry.custom, palette: { ...entry.palette } };
        render();
      });
    });
    savedList.querySelectorAll<HTMLButtonElement>(".style-saved-remove").forEach((button) => {
      button.addEventListener("click", () => {
        saved = saved.filter((_, index) => index !== Number(button.dataset.index));
        storeSavedStyles(saved);
        render();
      });
    });
  }

  function render(): void {
    applyTranslations(dialog);
    askButton.hidden = !host.connectedLabel();
    renderSaved();
    const customs = customStyles(draft, saved);
    cards.innerHTML = GRAPHIC_STYLE_IDS.map((id) => `
      <button type="button" class="style-card${draft.graphicStyle === id ? " is-selected" : ""}" data-style="${id}" aria-pressed="${draft.graphicStyle === id}">
        <span class="style-card-art style-art-${id}" aria-hidden="true"><i></i><i></i></span>
        <strong>${esc(t(STYLE_TEXT[id].name))}</strong>
        <span>${esc(t(STYLE_TEXT[id].description))}</span>
      </button>`).join("") + customs.map((style, index) => customStyleCard(style, index, draft, true)).join("");
    cards.querySelectorAll<HTMLButtonElement>("[data-custom]").forEach((button) => {
      button.addEventListener("click", () => {
        draft = { ...draft, graphicStyle: "custom", custom: customs[Number(button.dataset.custom)] };
        render();
      });
    });
    cards.querySelectorAll<HTMLButtonElement>("[data-style]").forEach((button) => {
      button.addEventListener("click", () => {
        draft = { ...draft, graphicStyle: button.dataset.style as BuiltInStyleId, custom: undefined };
        render();
      });
    });
    palettes.innerHTML = PALETTE_PRESETS.map((palette) => `
      <button type="button" class="style-palette${draft.palette.id === palette.id ? " is-selected" : ""}" data-palette="${palette.id}" title="${esc(palette.id)}" aria-pressed="${draft.palette.id === palette.id}">
        ${[palette.background, palette.surface, palette.text, palette.accent, palette.accent2].map((color) => `<span style="background:${color}"></span>`).join("")}
      </button>`).join("");
    palettes.querySelectorAll<HTMLButtonElement>(".style-palette").forEach((button) => {
      button.addEventListener("click", () => {
        const preset = PALETTE_PRESETS.find((palette) => palette.id === button.dataset.palette)!;
        draft = { ...draft, palette: { ...preset } };
        render();
      });
    });
    colors.innerHTML = PALETTE_FIELDS.map((field) => `
      <label class="style-color"><input type="color" data-key="${field.key}" value="${draft.palette[field.key]}"><span>${esc(t(field.label))}</span></label>`).join("");
    colors.querySelectorAll<HTMLInputElement>("input[type=color]").forEach((input) => {
      input.addEventListener("input", () => {
        draft = { ...draft, palette: { ...draft.palette, id: "custom", [input.dataset.key!]: input.value.toUpperCase() } };
        palettes.querySelectorAll(".style-palette").forEach((button) => button.classList.remove("is-selected"));
        renderContrast();
        schedulePreview();
      });
    });
    renderContrast();
    schedulePreview();
  }

  function renderContrast(): void {
    const labels: Record<string, MessageKey> = {
      text: "Text on background",
      "surface-text": "Text on cards",
      muted: "Secondary text on background",
      accent: "Accent on background"
    };
    const warnings = checkPaletteContrast(draft.palette);
    contrast.innerHTML = warnings.length
      ? warnings.map((warning) => `<li>${esc(t("Low contrast: {pair} ({ratio}:1, at least {minimum}:1 recommended)", {
          pair: t(labels[warning.pair]!), ratio: warning.ratio.toFixed(1), minimum: warning.minimum
        }))}</li>`).join("")
      : `<li class="is-ok">${esc(t("Readable colours: contrast checked."))}</li>`;
  }

  function schedulePreview(): void {
    if (previewTimer !== undefined) window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(renderPreview, 120);
  }

  function renderPreview(): void {
    const document = host.document();
    if (!document) return;
    const slides = document.manifest.chapters.flatMap((chapter) => chapter.slides);
    const sources: Array<{ path: string; html: string }> = [{ path: "slides/sample.html", html: sampleSlide(host.presentationLanguage()) }];
    for (const slide of slides.slice(0, 3)) {
      const file = document.files.find((entry) => entry.path === slide.file);
      if (file) sources.push({ path: slide.file, html: new TextDecoder().decode(file.data) });
      if (sources.length >= 3) break;
    }
    frames.replaceChildren(...sources.map((source) => {
      const wrapper = window.document.createElement("div");
      wrapper.className = "style-preview-frame";
      const frame = window.document.createElement("iframe");
      frame.setAttribute("sandbox", "");
      frame.setAttribute("tabindex", "-1");
      frame.setAttribute("aria-hidden", "true");
      const parsed = createStandaloneSlideDocument(document, source.path, source.html, { theme: draft, withoutVideos: true });
      frame.srcdoc = "<!doctype html>\n" + parsed.documentElement.outerHTML;
      wrapper.append(frame);
      return wrapper;
    }));
  }

  return {
    open(opener) {
      const document = host.document();
      if (!document) return;
      returnFocus = opener;
      draft = readDeckTheme(document);
      const rulesHost = dialog.querySelector<HTMLElement>(".style-rules")!;
      rulesHost.innerHTML = rulesFormHtml();
      bindRulesForm(rulesHost, draft.rules, (rules) => {
        draft = { ...draft, rules };
        schedulePreview();
      });
      // Styles of this presentation + those created in other presentations on this computer.
      saved = [];
      for (const entry of [...loadSavedStyles(), ...(draft.savedStyles ?? [])].reverse()) saved = rememberStyle(saved, entry);
      if (draft.palette.id === "custom" && !isSaved(draft)) {
        saved = rememberStyle(saved, { name: t("Current style"), graphicStyle: draft.graphicStyle, custom: draft.custom, palette: { ...draft.palette } });
      }
      proposedBands = undefined;
      setStatus("");
      render();
      if (!dialog.open) dialog.showModal();
    }
  };
}

const SAVED_STYLES_KEY = "pmaker-saved-styles";

type StyleChoice = Pick<SavedStyle, "graphicStyle" | "custom" | "palette">;

function sameStyle(a: StyleChoice, b: StyleChoice): boolean {
  return a.graphicStyle === b.graphicStyle && sameCustomStyle(a.custom, b.custom) &&
    (["background", "surface", "text", "muted", "accent", "accent2"] as const).every((key) => a.palette[key].toUpperCase() === b.palette[key].toUpperCase());
}

function loadSavedStyles(): SavedStyle[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SAVED_STYLES_KEY) ?? "[]");
    return sanitizeTheme({ savedStyles: value }).savedStyles ?? [];
  } catch {
    return [];
  }
}

function storeSavedStyles(list: SavedStyle[]): void {
  try {
    localStorage.setItem(SAVED_STYLES_KEY, JSON.stringify(list));
  } catch {
    // Storage may be unavailable; the styles stay in the presentation.
  }
}

function esc(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
