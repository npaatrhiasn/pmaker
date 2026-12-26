import { FflateArchiveCodec } from "../adapters/archive/fflate-archive-codec";
import { BrowserPmakerFileAccess, getFileAccessSupport } from "../adapters/file-access/browser-pmaker-file-access";
import { applyPreviewTextEdit, createSlidePreviewSrcDoc, createStandaloneSlideDocument, slideVideoFiles, textIndexShift } from "../adapters/preview/slide-preview-document";
import type { PmakerDocument } from "../core/model/pmaker-document";
import {
  DeckFormatError,
  getPresentationSettings,
  type DeckManifest,
  type OverlayBounds,
  type PresentationSettings,
  type SlideCounterOverlay,
  type SlideReference,
  overlayShownOn
} from "../core/model/deck-manifest";
import { fileDataUrl } from "../adapters/preview/slide-preview-document";
import { fillBandTokens, getBandCssDeclarations, getBandHtml } from "../slide-runtime/band-overlay";
import type { PmakerFileHandle } from "../core/ports/pmaker-file-access";
import {
  assignChapterPresenter,
  assignSlidePresenter,
  createChapter,
  createSlide,
  deleteChapter,
  deleteSlide,
  duplicateSlide,
  moveSlide,
  renameChapter,
  renameSlide,
  reorderChapter
} from "../core/use-cases/deck-structure";
import { getPresentationLayoutConstraints } from "../core/use-cases/presentation-overlays";
import { getOverlayCssDeclarations } from "../slide-runtime/overlay-appearance";
import {
  mountPresentationSettingsSidebar,
  type DocumentOverlayPalette,
  type PresentationSettingsSidebarHandle
} from "../features/presentation-overlays/presentation-settings-sidebar";
import { openPmakerDocument } from "../core/use-cases/open-pmaker-document";
import {
  exportPmakerCopy,
  savePmakerDocument,
  type PmakerSaveDiagnostics
} from "../core/use-cases/save-pmaker-document";
import { renderDeckExplorer } from "../features/deck-explorer/deck-explorer";
import { openPresenterManager } from "../features/presenters/presenter-dialog";
import { PillScrollbar } from "../ui/pill-scrollbar";
import { createTutorialDocument } from "../tutorial/tutorial-document";
import { TUTORIAL_TEXT } from "../tutorial/tutorial-text";
import { mountAiPromptDialog } from "../features/ai-prompt/ai-prompt-dialog";
import { buildAiPrompt, systemPromptFor, type AiPromptContext, type AiPromptOptions, type AiStyleReference } from "../features/ai-prompt/prompt-builder";
import { createEmptyPmakerDocument } from "../core/use-cases/create-empty-pmaker-document";
import { initAppearance } from "../features/app-settings/appearance";
import { i18nCredits } from "../features/app-settings/credits";
import { openAppSettingsDialog } from "../features/app-settings/app-settings-dialog";
import { AiConnection, providerShortName } from "../features/ai-connection/ai-connection";
import { ProviderHttpError } from "../adapters/ai/openai-compatible-generator";
import { describeAiConnection, openAiConnectDialog } from "../features/ai-connection/ai-connect-dialog";
import { ClaudeStopError } from "../adapters/ai/claude-api-generator";
import { EditBlockError, hasEditBlocks, resolveSlideAnswer } from "../features/ai-prompt/edit-blocks";
import type { AiSlideRequest } from "../features/ai-prompt/ai-prompt-dialog";
import type { AiTaskContext } from "../features/three-step/creation-host";
import { readSlideHtml, trackUntrackedSlides } from "../features/three-step/creation-workflow";
import { measureSlideIssues } from "../features/three-step/slide-check";
import { applyBlockArrangement, checkBlockOnlyChange, findSlideBlock, readContainerStyles, type InnerElement } from "../features/slide-blocks/block-edit";
import { applyMotion, readMotionChange } from "../features/slide-blocks/block-motion";
import { listSlideSteps } from "../features/slide-blocks/slide-steps";
import { PendingChanges } from "../features/slide-blocks/pending-changes";
import { addToBlock } from "../features/slide-blocks/block-content";
import { readMediaSize } from "../features/slide-blocks/media-file";
import { replaceVideoSource, VIDEO_FOLDER } from "../core/model/slide-videos";
import { BLOCK_SYSTEM_PROMPT, buildBlockChangePrompt, buildNewBlockPrompt, insertBlock, nextBlockId, replaceBlock, uselessAnswer, simpleBlock } from "../features/slide-blocks/new-block";
import { mountNewBlockDialog } from "../features/slide-blocks/new-block-dialog";
import { languageName } from "../features/three-step/creation-prompts";
import { replaceImageSource, type ImageSize } from "../core/model/replaceable-images";
import { mountBlockAiDialog } from "../features/slide-blocks/block-ai-dialog";
import { mountAnnotateMode } from "../features/slide-annotate/annotate-mode";
import type { AnnotatedBlock } from "../features/slide-annotate/annotation-request";
import { readSlideNotes, writeSlideNotes } from "../core/model/slide-notes";
import { loadAnimationChoice } from "../features/ai-prompt/animation-control";
import { applyBandProposal, type BandProposal } from "../features/presentation-overlays/band-proposal";
import { isDraftSlideHtml } from "../features/three-step/draft-slide";
import { mountCreationDialog } from "../features/three-step/creation-dialog";
import { describeStyleSystem, themeBodyFont } from "../features/deck-style/theme-css";
import { mountStyleDialog } from "../features/deck-style/style-dialog";
import { hasDeckTheme, readDeckTheme, restyleCounterColors, writeDeckTheme, type DeckTheme } from "../core/model/deck-theme";
import { mountBandOverlaySections, type BandOverlaySectionsHandle } from "../features/presentation-overlays/band-overlay-sections";
import {
  DocumentHistory,
  restoreDocumentSnapshot,
  takeDocumentSnapshot
} from "../core/use-cases/document-history";
import { clearDraft, loadDraft, saveDraft, type StoredDraft } from "../adapters/recovery/draft-store";
import { openHtmlExportDialog, type HtmlExportAction } from "../features/html-export/html-export-dialog";
import { exportPresentationHtml, type HtmlExportLabels } from "../adapters/export/html-presentation-export";
import { saveHtmlFile } from "../adapters/export/save-html-file";
import type { ExportScope } from "../core/use-cases/export-selection";
import { openNewPresentationDialog } from "../features/new-presentation/new-presentation-dialog";
import {
  applyTranslations,
  getLanguage,
  i18nAttr,
  i18nText,
  onLanguageChange,
  t,
  tCount,
  type MessageKey
} from "../i18n/i18n";
import { messages } from "../i18n/messages";

interface DocumentSession {
  document: PmakerDocument;
  fileHandle?: PmakerFileHandle;
  fileName: string;
  dirty: boolean;
  selectedSlideId?: string;
}


/** Menus of the top bar and of the preview bar: a click on an entry runs it and closes the menu. */
function bindMenus(root: HTMLElement): void {
  const menus = [...root.querySelectorAll<HTMLElement>(".pm-menu")];
  const close = (except?: HTMLElement): void => {
    for (const menu of menus) {
      if (menu === except) continue;
      menu.querySelector<HTMLElement>(".pm-menu-panel")!.hidden = true;
      menu.querySelector(".pm-menu-trigger")!.setAttribute("aria-expanded", "false");
    }
  };
  for (const menu of menus) {
    const trigger = menu.querySelector<HTMLButtonElement>(".pm-menu-trigger")!;
    const panel = menu.querySelector<HTMLElement>(".pm-menu-panel")!;
    trigger.addEventListener("click", () => {
      const open = panel.hidden;
      close(menu);
      panel.hidden = !open;
      trigger.setAttribute("aria-expanded", String(open));
      if (open) panel.querySelector<HTMLButtonElement>(".pm-menu-item:not(:disabled)")?.focus();
    });
    // After the entry's own handler, which runs first.
    panel.addEventListener("click", (event) => {
      if ((event.target as Element).closest(".pm-menu-item")) close();
    });
  }
  document.addEventListener("pointerdown", (event) => {
    if (!(event.target as Element).closest?.(".pm-menu")) close();
  }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menus.some((menu) => !menu.querySelector<HTMLElement>(".pm-menu-panel")!.hidden)) {
      close();
    }
  });
}

export function mountApp(root: HTMLElement): void {
  const fileAccess = new BrowserPmakerFileAccess();
  const codec = new FflateArchiveCodec();
  const support = getFileAccessSupport();

  root.innerHTML = `
    <div class="app-shell">
      <header class="studio-header">
        <a class="brand" href="#" ${i18nAttr("aria-label", "PMaker home")}>
          <span class="brand-mark"><img src="./pm-monogram-soft.svg" alt="" /></span>
          <span class="brand-name">pmaker</span>
        </a>
        <span class="header-divider"></span>
        <button id="deck-title-display" class="deck-title-display" type="button" ${i18nAttr("title", "Double-click or press Enter to change the presentation title")} disabled hidden></button>
        <input id="deck-title-input" class="deck-title-input" type="text" maxlength="120" ${i18nAttr("placeholder", "Presentation title")} ${i18nAttr("aria-label", "Presentation title")} hidden>
        <span class="header-spacer"></span>
        <span id="document-status" class="document-status"></span>
        <div class="pm-menu file-menu">
          <button class="header-button file-action-button pm-menu-trigger" id="file-menu-open" type="button" aria-haspopup="menu" aria-expanded="false">
            <svg class="file-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg>
            <span class="file-action-label" ${i18nText("File")}></span>
            <svg class="pm-menu-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"></path></svg>
          </button>
          <div class="pm-menu-panel" role="menu" hidden>
            <button class="pm-menu-item" id="new-presentation" type="button" role="menuitem"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10z"></path><path d="M13 3v7h7M12 13v6M9 16h6"></path></svg><span ${i18nText("New presentation")}></span></button>
            <button class="pm-menu-item" id="open-presentation" type="button" role="menuitem"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v1"></path><path d="M3 10h18l-2 10H5z"></path></svg><span ${i18nText("Open…")}></span></button>
            <button class="pm-menu-item" id="save-document" type="button" role="menuitem" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h12l4 4v14H3V3z"></path><path d="M7 3v6h10V3M7 21v-7h10v7"></path></svg><span ${i18nText("Save")}></span><kbd>Ctrl S</kbd></button>
            <span class="pm-menu-separator" role="separator"></span>
            <button class="pm-menu-item" id="export-copy" type="button" role="menuitem" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"></rect><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2"></path><path d="M12 14h4m-2-2v4"></path></svg><span ${i18nText("Save a copy (.pmaker)")}></span></button>
          </div>
        </div>
        <button class="header-button file-action-button export-html-button" id="export-html" type="button" disabled ${i18nAttr("title", "Export as a single HTML file to present or share")}>
          <svg class="file-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><path d="M14 3v6h6"></path><path d="m10 13-2 2 2 2m4-4 2 2-2 2"></path></svg>
          <span class="file-action-label" ${i18nText("Export (HTML)")}></span>
        </button>
        <button class="header-button presentation-action-button" id="present-slides" type="button" disabled aria-pressed="false" ${i18nAttr("title", "Present from the current slide (Esc to stop)")}>
          <svg class="file-action-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="1.8"></rect><path d="M12 17v4M8 21h8M8 9l2.5 2.5L16 7"></path></svg>
          <span class="presentation-action-label" ${i18nText("Present")}></span>
        </button>
        <button class="header-icon-button" id="toggle-code-view" type="button" disabled aria-pressed="false">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M9 4v16"></path><path d="m15 9-3 3 3 3"></path></svg>
        </button>
        <span class="header-divider header-divider-settings"></span>
        <button class="ai-connect-pill" id="ai-connect" type="button" aria-haspopup="dialog" data-state="off">
          <span class="ai-connect-dot" aria-hidden="true"></span>
          <span id="ai-connect-label" class="ai-connect-label"></span>
        </button>
        <button class="header-icon-button app-settings-button" id="app-settings" type="button" aria-haspopup="dialog" ${i18nAttr("title", "Settings")} ${i18nAttr("aria-label", "Settings")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"></path><path d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 1 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 0 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 1 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2.1a1.7 1.7 0 0 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 1 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9Z"></path></svg>
        </button>
      </header>

      <div id="browser-warning" class="browser-warning" role="alert" hidden>
        <strong ${i18nText("Unsupported browser environment")}></strong>
        <span id="browser-warning-text"></span>
      </div>

      <div id="message" class="message" role="status" aria-live="polite" hidden></div>

      <section id="welcome-panel" class="welcome-panel">
        <div class="welcome-card">
          <div class="welcome-mark"><img src="./pm-monogram-soft.svg" alt="" /></div>
          <h1><span ${i18nText("Make ideas")}></span><br><span ${i18nText("presentable.")}></span></h1>
          <p ${i18nText("Start a blank presentation, open an existing .pmaker file, or follow an animated tour of the editor.")}></p>
          <div class="welcome-actions">
            <button class="button button-primary button-large" id="welcome-blank" type="button" ${i18nText("New presentation")}></button>
            <button class="button button-secondary button-large" id="welcome-create" type="button" ${i18nAttr("title", "Paste a text: PMaker builds the plan, the content, then the slides")} ${i18nText("Create from a text")}></button>
            <button class="button button-secondary button-large" id="welcome-open" type="button" ${i18nText("Open .pmaker")}></button>
            <button class="button button-secondary button-large" id="welcome-new" type="button" ${i18nText("Start guided tour")}></button>
          </div>
          <div id="draft-recovery" class="draft-recovery" role="region" ${i18nAttr("aria-label", "Unsaved draft")} hidden>
            <div class="draft-recovery-copy">
              <strong ${i18nText("A presentation was not saved")}></strong>
              <span id="draft-recovery-details"></span>
            </div>
            <div class="draft-recovery-actions">
              <button class="button button-primary" id="draft-restore" type="button" ${i18nText("Recover")}></button>
              <button class="button button-secondary" id="draft-discard" type="button" ${i18nText("Delete draft")}></button>
            </div>
          </div>
          <p class="welcome-credits">${i18nCredits()}</p>
        </div>
      </section>

      <div id="workspace" class="workspace" hidden>
        <aside class="studio-sidebar">
          <div id="deck-explorer" class="deck-explorer" ${i18nAttr("aria-label", "Deck structure")}></div>
        </aside>

        <div
          id="sidebar-resizer"
          class="sidebar-resizer"
          role="separator"
          aria-orientation="vertical"
          ${i18nAttr("aria-label", "Resize sidebar")}
          aria-valuemin="210"
          aria-valuemax="500"
          aria-valuenow="278"
          tabindex="0"
        ></div>

        <main class="studio-main">
          <div class="editor-split">
            <section class="editor-panel" ${i18nAttr("aria-label", "HTML source editor")}>
              <div class="editor-wrap">
                <pre id="editor-gutter" class="editor-gutter" aria-hidden="true">1</pre>
                <textarea
                  id="html-editor"
                  class="html-editor"
                  ${i18nAttr("aria-label", "Slide HTML source")}
                  autocomplete="off"
                  autocapitalize="off"
                  spellcheck="false"
                  wrap="off"
                  disabled
                ></textarea>
              </div>
              <div class="editor-statusbar">
                <span id="cursor-position"></span>
              </div>
            </section>

            <div
              id="editor-preview-resizer"
              class="editor-preview-resizer"
              role="separator"
              aria-orientation="vertical"
              ${i18nAttr("aria-label", "Resize code and preview")}
              aria-valuemin="260"
              aria-valuemax="1200"
              aria-valuenow="700"
              tabindex="0"
            ></div>

            <section class="preview-panel" ${i18nAttr("aria-label", "Slide preview")}>
              <div class="preview-toolbar" ${i18nAttr("aria-label", "Preview navigation")}>
                <div class="preview-toolbar-leading">
                  <div class="preview-toolbar-controls" role="group" ${i18nAttr("aria-label", "Move through data steps and slides")}>
                    <button id="preview-previous" class="preview-navigation-button" type="button" disabled ${i18nAttr("title", "Previous data step or slide")} ${i18nAttr("aria-label", "Previous data step or slide")}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5-7 7 7 7"></path></svg>
                    </button>
                    <button id="preview-next" class="preview-navigation-button" type="button" disabled ${i18nAttr("title", "Next data step or slide")} ${i18nAttr("aria-label", "Next data step or slide")}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 5 7 7-7 7"></path></svg>
                    </button>
                  </div>
                  <button id="creation-open" class="ai-prompt-trigger creation-trigger" type="button" disabled
                    aria-haspopup="dialog"
                    ${i18nAttr("title", "Create in 3 steps: structure, content, design")}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 6h5M4 12h9M4 18h13"></path>
                      <circle cx="18" cy="6" r="2"></circle>
                      <path d="m17 12 2 2 3-4"></path>
                    </svg>
                    <span ${i18nText("Create in 3 steps")}></span>
                  </button>
                  <button id="deck-style" class="ai-prompt-trigger" type="button" disabled
                    aria-haspopup="dialog"
                    ${i18nAttr("title", "Global style: graphic style and colour palette of every slide")}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3Z"></path>
                      <circle cx="7.5" cy="11" r="1.2"></circle><circle cx="10.5" cy="7" r="1.2"></circle><circle cx="15.5" cy="7.5" r="1.2"></circle>
                    </svg>
                    <span ${i18nText("Style")}></span>
                  </button>
                  <button id="presentation-overlays" class="ai-prompt-trigger overlays-trigger" type="button" disabled
                    aria-expanded="false" aria-controls="presentation-settings-sidebar"
                    ${i18nAttr("title", "Overlays shared by every slide (slide counter…)")}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"></path>
                      <path d="m3 12 9 4.5 9-4.5"></path>
                      <path d="m3 16.5 9 4.5 9-4.5"></path>
                    </svg>
                    <span ${i18nText("Overlays")}></span>
                  </button>
                  <div class="pm-menu more-menu">
                    <button id="more-tools-open" class="ai-prompt-trigger pm-menu-trigger" type="button" aria-haspopup="menu" aria-expanded="false" ${i18nAttr("title", "More tools")} ${i18nAttr("aria-label", "More tools")}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>
                    </button>
                    <div class="pm-menu-panel" role="menu" hidden>
                      <button class="pm-menu-item" id="ai-prompt-open" type="button" role="menuitem" disabled aria-haspopup="dialog" aria-controls="ai-prompt-dialog" ${i18nAttr("title", "Prepare an AI prompt for this slide")}><svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m12 3 1.8 5.2L19 10l-5.2 1.8-1.8 5.2-1.8-5.2L5 10l5.2-1.8L12 3Z"></path>
                      <path d="m19 14 1 2.2 2.2 1-2.2 1-1 2.2-2.2-1-2.2 1 2.2-1 1-2.2Z"></path>
                    </svg><span ${i18nText("AI prompt")}></span></button>
                      <button class="pm-menu-item" id="preview-add-block" type="button" role="menuitem" ${i18nAttr("title", "Add a block to this slide from a description")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg><span ${i18nText("Add a block")}></span></button>
                      <button class="pm-menu-item" id="preview-annotate" type="button" role="menuitem" aria-pressed="false" ${i18nAttr("title", "Draw and write instructions on the slide, then let the AI apply them")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16l-1 4zM14 6l3 3"></path></svg><span ${i18nText("Annotate")}></span></button>
                      <span class="pm-menu-separator" role="separator"></span>
                      <button class="pm-menu-item" id="preview-show-all" type="button" role="menuitem" aria-pressed="false" ${i18nAttr("title", "Show the slide at its last step, to edit all of it")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"></path></svg><span ${i18nText("Show all")}></span></button>
                    </div>
                  </div>
                  <div class="history-controls" role="group" ${i18nAttr("aria-label", "Undo and redo")}>
                    <button id="undo-change" class="preview-navigation-button history-button" type="button" disabled ${i18nAttr("title", "Undo (Ctrl+Z)")} ${i18nAttr("aria-label", "Undo")}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"></path><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"></path></svg>
                    </button>
                    <button id="redo-change" class="preview-navigation-button history-button" type="button" disabled ${i18nAttr("title", "Redo (Ctrl+Y)")} ${i18nAttr("aria-label", "Redo")}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 14 5-5-5-5"></path><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"></path></svg>
                    </button>
                  </div>
                  <div id="ai-job" class="ai-job" role="status" aria-live="polite" hidden>
                    <span class="ai-job-spinner" aria-hidden="true"></span>
                    <span id="ai-job-label" class="ai-job-label"></span>
                    <button id="ai-job-cancel" class="ai-job-cancel" type="button" ${i18nText("Cancel")}></button>
                  </div>
                </div>
                <div class="preview-toolbar-position" aria-live="polite">
                  <span id="preview-slide-position" class="preview-toolbar-slide"></span>
                  <span class="preview-toolbar-divider"></span>
                  <span id="preview-step-position"></span>
                </div>
              </div>
              <div id="harmonise-bar" class="harmonise-bar" hidden>
                <button type="button" class="button button-primary" id="harmonise-changes" ${i18nAttr("title", "Copies the prompt that asks the AI to rearrange the blocks you changed. The rest of the slide does not move.")}>
                  <span aria-hidden="true">✨</span> <span ${i18nText("Harmonise the changes")}></span>
                </button>
                <span id="harmonise-count" role="status" aria-live="polite"></span>
                <button type="button" class="harmonise-ignore" id="harmonise-ignore" ${i18nAttr("title", "Keep the slide as it is")} ${i18nAttr("aria-label", "Keep the slide as it is")}>×</button>
              </div>
              <div class="preview-work">
              <div class="preview-content">
                <div class="preview-stage" id="preview-stage">
                  <iframe
                    id="slide-preview"
                    ${i18nAttr("title", "Slide preview")}
                    sandbox="allow-scripts"
                    allow="fullscreen"
                    referrerpolicy="no-referrer"
                  ></iframe>
                  <div id="presentation-overlay-layer" class="presentation-overlay-layer" ${i18nAttr("aria-label", "Presentation overlays")}></div>
                  <div id="annotate-layer" class="annotate-layer" hidden></div>
                </div>
              </div>
              <div id="annotate-panel-host" class="annotate-panel-host"></div>
              </div>
              <input id="image-replace-input" type="file" accept="image/*" hidden>
              <input id="video-input" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.webm,.mov" hidden>
              <details class="slide-notes" id="slide-notes">
                <summary><span ${i18nText("Speaker notes")}></span><small id="slide-notes-summary"></small></summary>
                <textarea id="slide-notes-input" rows="4" ${i18nAttr("placeholder", "What you will say on this slide. Shown in the presenter view, never on the slide.")}></textarea>
              </details>
              <div id="presentation-hint" class="presentation-hint" role="status" aria-live="polite" hidden ${i18nText("Press Esc to return to the editor")}></div>
            </section>
          </div>
        </main>
        <aside id="presentation-settings-sidebar" class="presentation-settings-sidebar" ${i18nAttr("aria-label", "Presentation overlays")} hidden>
          <header class="presentation-settings-header">
            <div><span class="settings-eyebrow" ${i18nText("PRESENTATION")}></span><h2 ${i18nText("Overlays")}></h2></div>
            <button type="button" class="presentation-settings-close" ${i18nAttr("aria-label", "Close overlays")}>×</button>
          </header>
          <div id="presentation-settings-scroll" class="presentation-settings-scroll">
            <div id="presentation-settings-content"></div>
          </div>
          <footer class="presentation-settings-footer">
            <span id="overlay-position-hint"></span>
            <button type="button" id="overlay-edit-position-link-footer" class="button button-secondary" ${i18nText("Adjust position")}></button>
            <button type="button" id="finish-overlay-editing" class="button button-primary" hidden ${i18nText("Done")}></button>
          </footer>
        </aside>
      </div>
    </div>
  `;

  const newButton = requireElement<HTMLButtonElement>(root, "#new-presentation");
  const welcomeNewButton = requireElement<HTMLButtonElement>(root, "#welcome-new");
  const welcomeBlankButton = requireElement<HTMLButtonElement>(root, "#welcome-blank");
  const welcomeCreateButton = requireElement<HTMLButtonElement>(root, "#welcome-create");
  const openButton = requireElement<HTMLButtonElement>(root, "#open-presentation");
  const welcomeOpenButton = requireElement<HTMLButtonElement>(root, "#welcome-open");
  const saveButton = requireElement<HTMLButtonElement>(root, "#save-document");
  const exportButton = requireElement<HTMLButtonElement>(root, "#export-copy");
  const exportHtmlButton = requireElement<HTMLButtonElement>(root, "#export-html");
  const undoButton = requireElement<HTMLButtonElement>(root, "#undo-change");
  const redoButton = requireElement<HTMLButtonElement>(root, "#redo-change");
  const draftRecovery = requireElement<HTMLElement>(root, "#draft-recovery");
  const draftRecoveryDetails = requireElement<HTMLElement>(root, "#draft-recovery-details");
  const draftRestoreButton = requireElement<HTMLButtonElement>(root, "#draft-restore");
  const draftDiscardButton = requireElement<HTMLButtonElement>(root, "#draft-discard");
  const undoHistory = new DocumentHistory();
  let draftTimer: number | undefined;
  let pendingDraft: StoredDraft | undefined;
  const presentButton = requireElement<HTMLButtonElement>(root, "#present-slides");
  const overlaysButton = requireElement<HTMLButtonElement>(root, "#presentation-overlays");
  const presentationSettingsSidebar = requireElement<HTMLElement>(root, "#presentation-settings-sidebar");
  const presentationSettingsScroll = requireElement<HTMLElement>(root, "#presentation-settings-scroll");
  const presentationSettingsContent = requireElement<HTMLElement>(root, "#presentation-settings-content");
  const finishOverlayEditingButton = requireElement<HTMLButtonElement>(root, "#finish-overlay-editing");
  const overlayEditPositionFooterButton = requireElement<HTMLButtonElement>(root, "#overlay-edit-position-link-footer");
  const overlayPositionHint = requireElement<HTMLElement>(root, "#overlay-position-hint");
  const presentationSettingsFooter = requireElement<HTMLElement>(root, ".presentation-settings-footer");
  const titleDisplay = requireElement<HTMLButtonElement>(root, "#deck-title-display");
  const titleInput = requireElement<HTMLInputElement>(root, "#deck-title-input");
  const welcomePanel = requireElement<HTMLElement>(root, "#welcome-panel");
  const workspace = requireElement<HTMLElement>(root, "#workspace");
  const editorSplit = requireElement<HTMLElement>(root, ".editor-split");
  const editorPreviewResizer = requireElement<HTMLElement>(root, "#editor-preview-resizer");
  const toggleCodeViewButton = requireElement<HTMLButtonElement>(root, "#toggle-code-view");
  bindMenus(root);
  const settingsButton = requireElement<HTMLButtonElement>(root, "#app-settings");
  const appShell = requireElement<HTMLElement>(root, ".app-shell");
  applyTranslations(appShell);
  const documentStatus = requireElement<HTMLElement>(root, "#document-status");
  const browserWarning = requireElement<HTMLElement>(root, "#browser-warning");
  const browserWarningText = requireElement<HTMLElement>(root, "#browser-warning-text");
  const message = requireElement<HTMLElement>(root, "#message");
  const explorer = requireElement<HTMLElement>(root, "#deck-explorer");
  const sidebarResizer = requireElement<HTMLElement>(root, "#sidebar-resizer");
  const editor = requireElement<HTMLTextAreaElement>(root, "#html-editor");
  const editorWrap = requireElement<HTMLElement>(root, ".editor-wrap");
  const editorGutter = requireElement<HTMLElement>(root, "#editor-gutter");
  const cursorPosition = requireElement<HTMLElement>(root, "#cursor-position");
  const previewPanel = requireElement<HTMLElement>(root, ".preview-panel");
  const previewFrame = requireElement<HTMLIFrameElement>(root, "#slide-preview");
  const harmoniseBar = requireElement<HTMLElement>(root, "#harmonise-bar");
  const harmoniseButton = requireElement<HTMLButtonElement>(root, "#harmonise-changes");
  const harmoniseCount = requireElement<HTMLElement>(root, "#harmonise-count");
  const harmoniseIgnore = requireElement<HTMLButtonElement>(root, "#harmonise-ignore");
  const previewStage = requireElement<HTMLElement>(root, "#preview-stage");
  const notesInput = requireElement<HTMLTextAreaElement>(root, "#slide-notes-input");
  const notesSummary = requireElement<HTMLElement>(root, "#slide-notes-summary");
  const presentationOverlayLayer = requireElement<HTMLElement>(root, "#presentation-overlay-layer");
  const presentationHint = requireElement<HTMLElement>(root, "#presentation-hint");
  const previewPreviousButton = requireElement<HTMLButtonElement>(root, "#preview-previous");
  const previewNextButton = requireElement<HTMLButtonElement>(root, "#preview-next");
  const aiPromptButton = requireElement<HTMLButtonElement>(root, "#ai-prompt-open");
  const creationButton = requireElement<HTMLButtonElement>(root, "#creation-open");
  const styleButton = requireElement<HTMLButtonElement>(root, "#deck-style");
  const previewSlidePosition = requireElement<HTMLElement>(root, "#preview-slide-position");
  const previewStepPosition = requireElement<HTMLElement>(root, "#preview-step-position");
  const previewShowAllButton = requireElement<HTMLButtonElement>(root, "#preview-show-all");
  /** Editor option: show every slide at its last step, so all of it can be edited. */
  let showAllSteps = localStorage.getItem("pmaker-show-all-steps") !== "0";
  previewShowAllButton.setAttribute("aria-pressed", String(showAllSteps));
  previewShowAllButton.addEventListener("click", () => {
    showAllSteps = !showAllSteps;
    try { localStorage.setItem("pmaker-show-all-steps", showAllSteps ? "1" : "0"); } catch { /* not remembered */ }
    previewShowAllButton.setAttribute("aria-pressed", String(showAllSteps));
    if (previewStateReady) {
      previewBuild = showAllSteps ? previewTotalBuilds : 1;
      sendPreviewBuild(previewBuild);
      updatePreviewNavigation();
    }
  });
  const previewAnnotateButton = requireElement<HTMLButtonElement>(root, "#preview-annotate");
  const annotateLayer = requireElement<HTMLElement>(root, "#annotate-layer");
  const imageReplaceInput = requireElement<HTMLInputElement>(root, "#image-replace-input");
  const videoInput = requireElement<HTMLInputElement>(root, "#video-input");
  /** Preview tool: edit text (default), arrange the blocks, or annotate. */
  /** "edit": everything is done on the slide itself (move, write, add…). */
  let editorTool: "edit" | "annotate" = "edit";
  let hitTestCounter = 0;
  const hitTests = new Map<number, (results: AnnotatedBlock[][]) => void>();

  function setEditorTool(next: "edit" | "annotate"): void {
    editorTool = next;
    previewAnnotateButton.setAttribute("aria-pressed", String(next === "annotate"));
    if (next === "annotate") annotateMode.open();
    else if (annotateMode.isOpen()) annotateMode.close();
    sendEditorTool();
    if (next !== "edit" && previewStateReady && previewBuild < previewTotalBuilds) {
      // Annotate the whole slide: show its last step.
      previewBuild = previewTotalBuilds;
      sendPreviewBuild(previewBuild);
      updatePreviewNavigation();
    }
  }
  /** Element to select once the preview has reloaded (just added). */
  let elementToSelect: { blockId: string; path?: number[]; edit?: boolean } | undefined;
  function sendEditorTool(select?: { blockId: string; path?: number[]; edit?: boolean }): void {
    previewFrame.contentWindow?.postMessage({ type: "pmaker:set-tool", tool: editorTool === "annotate" ? "annotate" : "arrange", select }, "*");
  }
  function sendSlideVideos(): void {
    const slide = session?.selectedSlideId ? findSlide(session.document.manifest, session.selectedSlideId) : undefined;
    if (!session || !slide) return;
    const files = slideVideoFiles(session.document, slide.file, editor.value);
    if (files.length) previewFrame.contentWindow?.postMessage({ type: "pmaker:media", files }, "*");
  }
  // A click around the slide (clicks on it do not come here) closes the toolbar of the selected block.
  document.addEventListener("pointerdown", () => previewFrame.contentWindow?.postMessage({ type: "pmaker:deselect" }, "*"), true);
  previewAnnotateButton.addEventListener("click", () => setEditorTool(editorTool === "annotate" ? "edit" : "annotate"));
  /** Path, relative to the slide, given to a file added beside it. */
  function addSlideFile(slidePath: string, folder: string, file: File, bytes: Uint8Array): string {
    const directory = slidePath.includes("/") ? slidePath.slice(0, slidePath.lastIndexOf("/") + 1) : "";
    const safeName = file.name.normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "file";
    let name = safeName;
    const taken = (candidate: string): boolean => session!.document.files.some((entry) => entry.path === `${directory}${folder}/${candidate}`);
    for (let counter = 2; taken(name); counter += 1) name = safeName.replace(/(\.[^.]*)?$/, `-${counter}$1`);
    session!.document.files.push({ path: `${directory}${folder}/${name}`, data: bytes });
    return `${folder}/${name}`;
  }

  /** What the file chosen in the picker is for. */
  type MediaTarget =
    | { action: "replace"; kind: "image" | "video"; index: number; size?: ImageSize }
    | { action: "insert"; kind: "image" | "video"; blockId: string; inner?: InnerElement };
  let mediaTarget: (MediaTarget & { slideId: string }) | undefined;

  function chooseMedia(target: MediaTarget): void {
    if (!session?.selectedSlideId) return;
    mediaTarget = { ...target, slideId: session.selectedSlideId };
    (target.kind === "video" ? videoInput : imageReplaceInput).click();
  }

  async function useMediaFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    const target = mediaTarget;
    input.value = "";
    mediaTarget = undefined;
    if (!file || !target || !session) return;
    const startedSession = session;
    const size = await readMediaSize(file, target.kind);
    if (!size) {
      showMessage(target.kind === "video"
        ? t("The browser cannot read this video. Convert it to MP4 (H.264) or WebM, then try again.")
        : t("The browser cannot read this image."), "error");
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const slide = findSlide(startedSession.document.manifest, target.slideId);
    if (session !== startedSession || session.selectedSlideId !== target.slideId || !slide) {
      showMessage(t("The slide changed in the meantime: the file was not added."), "error");
      return;
    }
    const files = session.document.files;
    const count = files.length;
    const src = addSlideFile(slide.file, target.kind === "video" ? VIDEO_FOLDER : "images", file, bytes);
    let updated: string | undefined;
    if (target.action === "insert") {
      const added = addToBlock(editor.value, target.blockId, { kind: target.kind, src, label: file.name.replace(/\.[^.]*$/, ""), ...size }, target.inner);
      updated = added?.html;
      if (added) elementToSelect = { blockId: target.blockId, path: added.path };
    } else if (target.kind === "video") updated = replaceVideoSource(editor.value, target.index, src, target.size);
    else updated = replaceImageSource(editor.value, target.index, src, target.size);
    if (!updated) {
      files.length = count;
      showMessage(target.action === "insert" ? cannotHold() : t("This element no longer exists on the slide."), "error");
      return;
    }
    if (target.action === "insert") changesOf(session).track(target.slideId, target.blockId, editor.value);
    editor.value = updated;
    updateSource(true);
    const heavy = target.kind === "video" && file.size > 100 * 1024 * 1024;
    showMessage(heavy
      ? t("Video added ({size} MB). It makes the .pmaker and the exported HTML heavy: a lighter version is safer for presenting.", { size: Math.round(file.size / 1024 / 1024) })
      : target.action === "insert"
        ? t("Added. Drag it where you want.")
        : target.kind === "video" ? t("Video in place. Ctrl+Z to go back.") : t("Image replaced. Ctrl+Z to go back."), "success");
  }

  function cannotHold(): string {
    return t("This block cannot hold another element. Use “+ Block” to add one beside it.");
  }

  function addTextToBlock(blockId: string, inner?: InnerElement): void {
    const added = addToBlock(editor.value, blockId, { kind: "text", text: t("Your text here") }, inner);
    if (!added) {
      showMessage(cannotHold(), "error");
      return;
    }
    elementToSelect = { blockId, path: added.path, edit: true };
    changesOf(session!).track(session!.selectedSlideId!, blockId, editor.value);
    editor.value = added.html;
    updateSource(true);
    // The person can write in it at once: the keyboard goes to the slide.
    previewFrame.focus();
    showMessage(t("Write your text. Click outside to finish, then drag it where you want."), "success");
  }
  imageReplaceInput.addEventListener("change", () => void useMediaFile(imageReplaceInput));
  videoInput.addEventListener("change", () => void useMediaFile(videoInput));

  const editorVerticalScrollbar = new PillScrollbar(editor, editorWrap, { axis: "vertical" });
  const editorHorizontalScrollbar = new PillScrollbar(editor, editorWrap, {
    axis: "horizontal",
    insetStart: 54,
    insetEnd: 8
  });
  const aiPromptDialog = mountAiPromptDialog(appShell, (slideId, html) => {
    if (!session || session.selectedSlideId !== slideId) {
      return t("The selected slide changed. Reopen the AI workflow before applying this response.");
    }

    const slide = findSlide(session.document.manifest, slideId);
    const slideFile = slide
      ? session.document.files.find((file) => file.path === slide.file)
      : undefined;
    if (!slideFile) {
      return t("The selected slide source is no longer available.");
    }

    editor.value = html;
    updateSource();
    updateEditorMetadata();
    updateCursorPosition();
    editorVerticalScrollbar.refresh();
    editorHorizontalScrollbar.refresh();
    showMessage(t("AI response applied to the current slide. Save the presentation to keep it on disk."), "success");
    return undefined;
  }, {
    connectedLabel: () => {
      if (!aiConnection.isConnected()) return undefined;
      return aiConnection.getState().mode === "subscription"
        ? t("Claude · subscription")
        : t("Claude · API key");
    },
    generate: (slideId, request) => void runAiJob(slideId, request)
  });

  const aiConnection = new AiConnection();
  const aiConnectButton = requireElement<HTMLButtonElement>(root, "#ai-connect");
  const aiConnectLabel = requireElement<HTMLElement>(root, "#ai-connect-label");
  const aiJobChip = requireElement<HTMLElement>(root, "#ai-job");
  const aiJobLabel = requireElement<HTMLElement>(root, "#ai-job-label");
  const aiJobCancel = requireElement<HTMLButtonElement>(root, "#ai-job-cancel");
  let aiJob: {
    /** Text of the chip, e.g. "Claude is writing “Welcome”…". */
    label: string;
    controller: AbortController;
    startedAt: number;
    characters: number;
    timer: number;
  } | undefined;
  const aiJobListeners = new Set<() => void>();

  function renderAiConnection(): void {
    const { state, mode } = aiConnection.getState();
    aiConnectButton.dataset.state = state;
    aiConnectLabel.textContent = state === "connected"
      ? (mode === "subscription" ? t("Claude · subscription") : `${providerShortName(aiConnection.getSettings().provider)} · ${t("API key")}`)
      : state === "checking"
        ? t("AI…")
        : state === "error"
          ? t("AI: to check")
          : t("Connect an AI");
    aiConnectButton.title = describeAiConnection(aiConnection);
  }

  function renderAiJob(): void {
    if (!aiJob) {
      aiJobChip.hidden = true;
      return;
    }
    const seconds = Math.round((Date.now() - aiJob.startedAt) / 1000);
    aiJobLabel.textContent = `${aiJob.label} ${seconds} s` +
      (aiJob.characters > 0 ? ` · ${aiJob.characters.toLocaleString(getLanguage())} ${t("characters")}` : "");
    aiJobChip.hidden = false;
  }

  /**
   * Runs AI work in the background: the person keeps editing, the chip shows
   * progress and can cancel. Only one task runs at a time.
   */
  async function runAiTask(label: string, task: (context: AiTaskContext) => Promise<void>): Promise<boolean> {
    if (!session) return false;
    if (aiJob) {
      showMessage(t("The AI is already working. Wait for it or cancel it first."), "error");
      return false;
    }
    const generator = aiConnection.generator();
    if (!generator) {
      showMessage(t("The AI is not connected."), "error");
      return false;
    }
    const job = {
      label,
      controller: new AbortController(),
      startedAt: Date.now(),
      characters: 0,
      timer: window.setInterval(renderAiJob, 1000)
    };
    aiJob = job;
    renderAiJob();
    aiJobListeners.forEach((listener) => listener());
    try {
      await task({
        generator,
        signal: job.controller.signal,
        setLabel: (text) => {
          job.label = text;
          job.characters = 0;
          renderAiJob();
        },
        ask: (system, user) => generator.generate({ system, user }, {
          signal: job.controller.signal,
          onText: (chunk) => {
            job.characters += chunk.length;
          }
        })
      });
      return true;
    } catch (error) {
      if (job.controller.signal.aborted) {
        showMessage(t("Generation cancelled. What was finished is kept."), "success");
      } else {
        showMessage(describeAiError(error), "error");
      }
      return false;
    } finally {
      window.clearInterval(job.timer);
      if (aiJob === job) aiJob = undefined;
      renderAiJob();
      aiJobListeners.forEach((listener) => listener());
    }
  }

  /** Writes a slide's new HTML and refreshes the editor if it is open. */
  function writeSlideFile(slideId: string, html: string): boolean {
    if (!session) return false;
    const target = findSlide(session.document.manifest, slideId);
    const file = target ? session.document.files.find((entry) => entry.path === target.file) : undefined;
    if (!file) return false;
    file.data = new TextEncoder().encode(html);
    refreshOpenSlide(slideId);
    return true;
  }

  function refreshOpenSlide(slideId: string): void {
    if (!session || session.selectedSlideId !== slideId) return;
    const target = findSlide(session.document.manifest, slideId);
    const file = target ? session.document.files.find((entry) => entry.path === target.file) : undefined;
    if (!file) return;
    editor.value = new TextDecoder().decode(file.data);
    updateEditorMetadata();
    updateCursorPosition();
    editorVerticalScrollbar.refresh();
    editorHorizontalScrollbar.refresh();
    renderPreview();
  }

  /**
   * Asks Claude for one slide. Targeted changes (FIND/REPLACE) are applied
   * to the slide as it is when the answer arrives; if they do not fit, the
   * complete document is asked once.
   */
  async function askSlide(context: AiTaskContext, slideId: string, request: AiSlideRequest): Promise<string> {
    const answer = await context.ask(request.system, request.prompt);
    const current = readSlideHtml(session!.document, slideId) ?? "";
    try {
      return resolveSlideAnswer(answer, current, request.operation === "replace");
    } catch (error) {
      if (!(error instanceof EditBlockError) || !request.fallback) throw error;
      const full = await context.ask(request.fallback.system, request.fallback.prompt);
      return resolveSlideAnswer(full, current, request.operation === "replace");
    }
  }

  /** One slide written or modified by Claude in the background (one undo step). */
  async function runAiJob(slideId: string, request: AiSlideRequest): Promise<void> {
    if (!session) return;
    const startedSession = session;
    const title = findSlide(session.document.manifest, slideId)?.title?.trim() || t("current slide");
    await runAiTask(t("The AI is writing “{title}”…", { title }), async (context) => {
      const html = await askSlide(context, slideId, request);
      if (session !== startedSession) {
        showMessage(t("The AI finished, but another presentation is open now: the result was not applied."), "error");
        return;
      }
      if (!writeSlideFile(slideId, html)) {
        showMessage(t("The slide was deleted while the AI was working: the result was not applied."), "error");
        return;
      }
      markDirty();
      // Overlay zones are forbidden to the AI: check the result after each generation.
      await warnAboutOverlayZones(slideId, html, title);
    });
  }

  function describeAiError(error: unknown): string {
    if (error instanceof ProviderHttpError && (error.status === 413 || error.status === 451)) {
      return error.status === 451
        ? t("The AI declined this request. Rephrase it and try again.")
        : t("The answer was too long and was cut off. Ask for a simpler slide.");
    }
    if (error instanceof ClaudeStopError) {
      return error.reason === "refusal"
        ? t("The AI declined this request. Rephrase it and try again.")
        : t("The answer was too long and was cut off. Ask for a simpler slide.");
    }
    const status = (error as { status?: number } | null)?.status;
    if (status === 401 || status === 403) return t("The API key was refused.");
    if (status === 402) return t("This AI account has no credit left. Add credit on the service's website, or use copy and paste.");
    if (status === 429) return t("The AI's usage limit is reached for now. Wait a moment and try again.");
    if (status === 529 || (typeof status === "number" && status >= 500)) {
      return t("The AI is overloaded. Try again in a moment.");
    }
    const message = error instanceof Error ? error.message : String(error);
    return t("The AI could not finish: {reason}", { reason: message });
  }

  const creationDialog = mountCreationDialog(appShell, {
    document: () => session?.document,
    presentationLanguage: () => session?.document.manifest.language || getLanguage(),
    connectedLabel: () => {
      if (!aiConnection.isConnected()) return undefined;
      return aiConnection.getState().mode === "subscription" ? t("Claude · subscription") : t("Claude · API key");
    },
    aiBusy: () => Boolean(aiJob),
    onAiBusyChange: (listener) => {
      aiJobListeners.add(listener);
      return () => aiJobListeners.delete(listener);
    },
    runAiTask,
    promptContext: (slideId, html) => getAiPromptContext(slideId, html),
    changed: ({ structure, slideIds, coalesceKey }) => {
      if (!session) return;
      for (const slideId of slideIds ?? []) refreshOpenSlide(slideId);
      if (structure) renderExplorer();
      markDirty(coalesceKey);
    },
    selectSlide: (slideId) => selectSlide(slideId),
    applyStyle: (theme) => applyDeckStyle(theme),
    openStyleDialog: (opener) => styleDialog.open(opener),
    showMessage,
    rules: () => session ? readDeckTheme(session.document).rules : undefined,
    setRules: (rules) => {
      if (!session) return;
      writeDeckTheme(session.document, { ...readDeckTheme(session.document), rules });
      markDirty("deck-rules");
      renderPreview();
    }
  });

  /** Local overlays: one block of a slide changed by the AI, the rest kept. */
  function blockChangePrompt(slideId: string, blockIds: string[], instruction: string): string {
    const context = getAiPromptContext(slideId);
    if (!session || !context) throw new Error(t("The selected slide no longer exists."));
    const added = changesOf(session).list(slideId, context.currentSlideHtml).filter((change) => change.isNew).map((change) => change.blockId);
    return buildBlockChangePrompt({
      blocks: blockIds.map((blockId) => {
        const block = findSlideBlock(context.currentSlideHtml, blockId);
        if (!block) throw new Error(t("This block no longer exists on the slide."));
        return { blockId, blockHtml: block.html, isNew: added.includes(blockId) };
      }),
      instruction,
      slideSize: context.slideSize,
      slideHtml: context.currentSlideHtml,
      styleSystem: context.styleSystem,
      layoutConstraints: context.layoutConstraints
    });
  }

  /** The new slide, from the block alone (expected) or from FIND/REPLACE blocks or a whole slide. */
  function resolveBlockAnswer(before: string, blockId: string, answer: string): string {
    if (hasEditBlocks(answer)) return resolveSlideAnswer(answer, before);
    // From a whole slide, only the block is taken.
    const html = replaceBlock(before, answer, blockId, /<html\b/i.test(answer));
    if (!html) throw new Error(t("The answer does not contain the block “{block}”. Copy the whole code block of the AI's answer, or ask it again.", { block: blockId }));
    return html;
  }

  /** Puts the blocks of an answer in the slide, one by one; nothing is written if one of them cannot be. */
  function applyBlockAnswer(slideId: string, blockIds: string[], answer: string): void {
    if (!session) return;
    let html = readSlideHtml(session.document, slideId) ?? "";
    const useless = uselessAnswer(html, answer, blockIds);
    if (useless) {
      throw new Error(useless === "prompt"
        ? t("This is the prompt, not the AI's answer. Send it to your AI, then copy the code block it returns.")
        : t("The AI returned the block without any change. Ask it again, describing what you want to see."));
    }
    const missing: string[] = [];
    for (const blockId of blockIds) {
      const next = blockIds.length === 1 ? resolveBlockAnswer(html, blockId, answer) : replaceBlock(html, answer, blockId, true);
      if (!next) {
        missing.push(blockId);
        continue;
      }
      const check = checkBlockOnlyChange(html, next, blockId);
      if (!check.ok) {
        throw new Error(check.reason === "missing-block"
          ? t("The answer no longer contains the block “{block}”. Nothing was changed.", { block: blockId })
          : t("The answer also changed other parts of the slide. Nothing was changed: ask again, insisting on this block only."));
      }
      html = next;
    }
    if (missing.length === blockIds.length) {
      throw new Error(t("The answer does not contain the block “{block}”. Copy the whole code block of the AI's answer, or ask it again.", { block: missing.join(", ") }));
    }
    const changes = changesOf(session);
    blockIds.filter((blockId) => !missing.includes(blockId)).forEach((blockId) => changes.done(slideId, blockId, html));
    if (!writeSlideFile(slideId, html)) throw new Error(t("The selected slide no longer exists."));
    markDirty();
    if (missing.length) showMessage(t("Applied, except “{block}”, missing from the answer: it stays in “Harmonise the changes”.", { block: missing.join(", ") }), "error");
    else if (/<script\b/i.test(answer)) showMessage(t("Applied, but the answer animated the block with JavaScript, which PMaker removes from a block. If it does not move, ask the AI for a CSS animation."), "error");
    else void warnAboutOverlayZones(slideId, html, blockIds.join(", "));
  }

  async function warnAboutOverlayZones(slideId: string, html: string, title: string): Promise<void> {
    if (!session) return;
    const issues = await measureSlideIssues("<!doctype html>\n" + createStandaloneSlideDocument(session.document, findSlide(session.document.manifest, slideId)?.file ?? "slides/slide.html", html, { withoutVideos: true }).documentElement.outerHTML, getPresentationLayoutConstraints(session.document.manifest, slideId));
    if (issues.some((issue) => issue.kind === "overlay")) {
      showMessage(t("The AI updated “{title}”, but some text overlaps a header, footer or counter zone. Ask the AI to move it, or hide that overlay on this slide.", { title }), "error");
    } else {
      showMessage(t("The AI updated “{title}”. Ctrl+Z to go back.", { title }), "success");
    }
  }

  const blockAiDialog = mountBlockAiDialog(appShell, {
    connectedLabel: () => aiConnection.isConnected() ? t("Claude") : undefined,
    buildPrompt: blockChangePrompt,
    ask: (slideId, blockIds, instruction) => {
      const startedSession = session;
      const prompt = blockChangePrompt(slideId, blockIds, instruction);
      void runAiTask(t("The AI is changing the block “{block}”…", { block: blockIds.join(", ") }), async (context) => {
        const answer = await context.ask(BLOCK_SYSTEM_PROMPT, prompt);
        if (session !== startedSession) {
          showMessage(t("The AI finished, but another presentation is open now: the result was not applied."), "error");
          return;
        }
        applyBlockAnswer(slideId, blockIds, answer);
      });
    },
    applyAnswer: applyBlockAnswer
  });

  /* Additions and deletions are remembered: one button above the slide gives the prompt that harmonises them all. */
  const pendingChanges = new WeakMap<DocumentSession, PendingChanges>();
  function changesOf(current: DocumentSession): PendingChanges {
    const changes = pendingChanges.get(current) ?? new PendingChanges();
    pendingChanges.set(current, changes);
    return changes;
  }
  function refreshHarmonise(): void {
    const slideId = session?.selectedSlideId;
    const count = session && slideId && changesOf(session).has(slideId) ? changesOf(session).list(slideId, editor.value).length : 0;
    harmoniseBar.hidden = count === 0;
    harmoniseCount.textContent = count > 1 ? t("{n} blocks changed", { n: count }) : t("1 block changed");
  }
  harmoniseButton.addEventListener("click", () => {
    const slideId = session?.selectedSlideId;
    if (!session || !slideId) return;
    // The prompt is copied at once; the dialog awaits the answer and also offers Claude when it is connected.
    blockAiDialog.open(slideId, changesOf(session).list(slideId, editor.value).map((change) => change.blockId), {
      instruction: t("Harmonise the changes made by hand (elements added, removed or moved): rearrange each block so that everything is aligned, balanced and readable, in the style of the slide, and appears at the right moment. Keep all the texts, images and videos.")
    });
  });
  harmoniseIgnore.addEventListener("click", () => {
    if (session?.selectedSlideId) changesOf(session).ignore(session.selectedSlideId);
    refreshHarmonise();
  });

  /** Rank of the click that reveals a block; 0 when it is visible from the start. */
  function clickOf(html: string, blockId: string): number {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const step = parsed.querySelector(`[data-pm-block="${blockId}"]`)?.getAttribute("data-step");
    return step ? listSlideSteps(parsed).findIndex(({ value }) => value === Number.parseFloat(step)) + 1 : 0;
  }

  /** Adds one block to a slide, then selects it. */
  function addBlock(slideId: string, build: (blockId: string) => string): void {
    const before = session ? readSlideHtml(session.document, slideId) : undefined;
    if (!session || before === undefined) throw new Error(t("The selected slide no longer exists."));
    const blockId = nextBlockId(before);
    const html = insertBlock(before, build(blockId), blockId, session.document.manifest.slideSize);
    if (!html) throw new Error(t("The answer contains no block. Ask the AI again for the block alone, in an html code block."));
    elementToSelect = session.selectedSlideId === slideId ? { blockId } : undefined;
    changesOf(session).track(slideId, blockId, before);
    writeSlideFile(slideId, html);
    markDirty();
    if (session.selectedSlideId === slideId) setEditorTool("edit");
    const click = clickOf(html, blockId);
    showMessage(click
      ? t("Block added. It appears on click {n}: “Animation” lets you change that.", { n: click })
      : t("Block added: drag it where you want, click its text to edit it."), "success");
  }

  function newBlockPrompt(slideId: string, description: string): string {
    const context = getAiPromptContext(slideId);
    if (!context) throw new Error(t("The selected slide no longer exists."));
    return buildNewBlockPrompt({
      blockId: nextBlockId(context.currentSlideHtml),
      description,
      language: languageName(context.deckLanguage || getLanguage()),
      slideSize: context.slideSize,
      slideHtml: context.currentSlideHtml,
      styleSystem: context.styleSystem,
      layoutConstraints: context.layoutConstraints
    });
  }

  const newBlockDialog = mountNewBlockDialog(appShell, {
    connectedLabel: () => aiConnection.isConnected() ? t("Claude") : undefined,
    buildPrompt: newBlockPrompt,
    ask: (slideId, description) => {
      const startedSession = session;
      const prompt = newBlockPrompt(slideId, description);
      void runAiTask(t("The AI is creating the block…"), async (context) => {
        const answer = await context.ask(BLOCK_SYSTEM_PROMPT, prompt);
        if (session !== startedSession) {
          showMessage(t("The AI finished, but another presentation is open now: the result was not applied."), "error");
          return;
        }
        addBlock(slideId, () => answer);
      });
    },
    applyAnswer: (slideId, answer) => addBlock(slideId, () => answer),
    addSimple: (slideId, text) => addBlock(slideId, (blockId) => simpleBlock(blockId, t("Title"), text || t("Your text here")))
  });
  requireElement<HTMLButtonElement>(root, "#preview-add-block").addEventListener("click", () => {
    if (session?.selectedSlideId) newBlockDialog.open(session.selectedSlideId);
  });

  /** Phase 7: annotate the whole slide, then the AI applies targeted edits. */
  function buildAnnotationAiRequest(request: string, format: "edits" | "document" = "edits"): { system: string; prompt: string } {
    const slideId = session?.selectedSlideId;
    const context = slideId ? getAiPromptContext(slideId) : undefined;
    if (!slideId || !context) throw new Error(t("The selected slide no longer exists."));
    const base = (context.deckLanguage || getLanguage()).toLowerCase().split("-")[0];
    const options: AiPromptOptions = {
      operation: "modify",
      request,
      language: base === "fr" || base === "en" || base === "it" ? base : "auto",
      theme: "match",
      composition: "auto",
      animation: loadAnimationChoice(),
      useDeckStyleReferences: true,
      modifyFormat: format
    };
    return { system: systemPromptFor(options), prompt: buildAiPrompt(options, context) };
  }

  const annotateMode = mountAnnotateMode(annotateLayer, requireElement<HTMLElement>(root, "#annotate-panel-host"), {
    slideSize: () => session?.document.manifest.slideSize ?? { width: 1280, height: 720 },
    hitTest: (rects) => new Promise((resolve) => {
      const requestId = ++hitTestCounter;
      hitTests.set(requestId, (results) => {
        // Send the real source of each block, not the preview copy (inlined images).
        resolve(results.map((blocks) => blocks.map((block) => {
          const source = block.id ? findSlideBlock(editor.value, block.id) : undefined;
          return source ? { id: block.id, html: source.html } : block;
        })));
      });
      previewFrame.contentWindow?.postMessage({ type: "pmaker:hit-test", requestId, rects }, "*");
      window.setTimeout(() => {
        if (hitTests.delete(requestId)) resolve(rects.map(() => []));
      }, 1500);
    }),
    connected: () => aiConnection.isConnected(),
    buildPrompt: (request) => buildAnnotationAiRequest(request),
    ask: (requestText) => {
      if (!session?.selectedSlideId) return;
      const startedSession = session;
      const slideId = session.selectedSlideId;
      const title = findSlide(session.document.manifest, slideId)?.title ?? slideId;
      const request: AiSlideRequest = {
        ...buildAnnotationAiRequest(requestText),
        operation: "modify",
        fallback: buildAnnotationAiRequest(requestText, "document")
      };
      void runAiTask(t("The AI is applying your annotations to “{title}”…", { title }), async (context) => {
        const html = await askSlide(context, slideId, request);
        if (session !== startedSession) {
          showMessage(t("The AI finished, but another presentation is open now: the result was not applied."), "error");
          return;
        }
        if (!writeSlideFile(slideId, html)) throw new Error(t("The selected slide no longer exists."));
        markDirty();
        if (session.selectedSlideId === slideId) schedulePreview();
        await warnAboutOverlayZones(slideId, html, title);
      });
    },
    applyAnswer: (answer) => {
      const slideId = session?.selectedSlideId;
      if (!session || !slideId) return;
      const before = readSlideHtml(session.document, slideId) ?? "";
      const html = resolveSlideAnswer(answer, before);
      if (!writeSlideFile(slideId, html)) throw new Error(t("The selected slide no longer exists."));
      markDirty();
      schedulePreview();
      void warnAboutOverlayZones(slideId, html, findSlide(session.document.manifest, slideId)?.title ?? slideId);
    },
    onClose: () => setEditorTool("edit")
  });

  function applyDeckStyle(theme: DeckTheme, bands?: BandProposal): void {
    if (!session) return;
    if (bands) session.document.manifest.presentation = applyBandProposal(session.document.manifest.presentation, bands);
    const previousPalette = readDeckTheme(session.document).palette;
    for (const overlay of session.document.manifest.presentation?.overlays ?? []) {
      if (overlay.type === "slide-counter") restyleCounterColors(overlay.style, previousPalette, theme.palette);
    }
    writeDeckTheme(session.document, theme);
    markDirty();
    renderPreview();
    renderPresentationOverlays();
    // The Overlays panel shows the new colours (and the proposed bands).
    if (!presentationSettingsSidebar.hidden) openOverlaysSidebar();
    showMessage(t("Style applied to the whole presentation. Ctrl+Z to go back."), "success");
  }

  const styleDialog = mountStyleDialog(appShell, {
    document: () => session?.document,
    apply: applyDeckStyle,
    onClose: () => creationDialog.refresh(),
    connectedLabel: () => aiConnection.isConnected() ? t("Claude") : undefined,
    runAiTask,
    presentationLanguage: () => session?.document.manifest.language || getLanguage()
  });

  aiConnection.onChange(renderAiConnection);
  aiConnectButton.addEventListener("click", () => openAiConnectDialog(appShell, aiConnection, aiConnectButton));
  aiJobCancel.addEventListener("click", () => aiJob?.controller.abort());
  renderAiConnection();
  if (aiConnection.getSettings().mode !== "off") void aiConnection.check();

  let explorerScrollbar: PillScrollbar | undefined;
  let settingsScrollbar: PillScrollbar | undefined;
  let settingsSidebarHandle: PresentationSettingsSidebarHandle | undefined;
  let bandSectionsHandle: BandOverlaySectionsHandle | undefined;
  let session: DocumentSession | undefined;
  let previewTimer: number | undefined;
  let messageTimer: number | undefined;
  let previewStateTimer: number | undefined;
  let previewRevision = 0;
  let previewBuild = 1;
  let previewTotalBuilds = 1;
  let previewStateReady = false;
  let pendingPreviewBuild: "end" | undefined;
  let presentationMode = false;
  let overlayEditing = false;
  let applicationBusy = false;
  let overlayDragState: {
    pointerId: number;
    overlay: SlideCounterOverlay;
    element: HTMLElement;
    mode: "move" | "resize";
    startX: number;
    startY: number;
    layerWidth: number;
    layerHeight: number;
    startBounds: OverlayBounds;
    changed: boolean;
  } | undefined;
  let presentationHintTimer: number | undefined;

  const appearance = initAppearance(appShell);
  settingsButton.addEventListener("click", () => {
    openAppSettingsDialog(appShell, appearance, settingsButton, session ? {
      language: session.document.manifest.language,
      onChange: (language) => {
        if (!session || session.document.manifest.language === language) return;
        if (language) session.document.manifest.language = language;
        else delete session.document.manifest.language;
        markDirty();
      }
    } : undefined);
  });

  if (!support.supported) {
    browserWarning.hidden = false;
    newButton.disabled = true;
    welcomeNewButton.disabled = true;
    welcomeBlankButton.disabled = true;
    welcomeCreateButton.disabled = true;
    openButton.disabled = true;
    welcomeOpenButton.disabled = true;
  }

  function renderBrowserWarning(): void {
    browserWarningText.textContent = support.secureContext
      ? t("This browser does not provide both required file picker APIs. Use a recent Chromium-based browser such as Chrome or Edge.")
      : t("PMaker is not running in a secure context. Open it through HTTPS or localhost.");
  }

  const resizeObserver = new ResizeObserver(updatePreviewScale);
  resizeObserver.observe(previewStage);
  window.addEventListener("resize", updatePreviewScale);

  let resizingSidebar = false;
  let sidebarPointerId: number | undefined;
  const defaultSidebarWidth = 278;
  const minSidebarWidth = 210;
  const maxSidebarWidth = 500;

  function setSidebarWidth(width: number): void {
    const nextWidth = Math.max(minSidebarWidth, Math.min(maxSidebarWidth, width));
    workspace.style.setProperty("--sidebar-width", `${nextWidth}px`);
    sidebarResizer.setAttribute("aria-valuenow", String(Math.round(nextWidth)));
    updatePreviewScale();
  }

  sidebarResizer.addEventListener("pointerdown", (event: PointerEvent) => {
    if (event.button !== 0) return;
    resizingSidebar = true;
    sidebarPointerId = event.pointerId;
    sidebarResizer.setPointerCapture(event.pointerId);
    document.body.classList.add("is-resizing-sidebar");
    event.preventDefault();
  });

  sidebarResizer.addEventListener("pointermove", (event: PointerEvent) => {
    if (!resizingSidebar || event.pointerId !== sidebarPointerId) return;
    const workspaceLeft = workspace.getBoundingClientRect().left;
    setSidebarWidth(event.clientX - workspaceLeft);
  });

  const finishSidebarResize = (event: PointerEvent): void => {
    if (!resizingSidebar || event.pointerId !== sidebarPointerId) return;
    resizingSidebar = false;
    sidebarPointerId = undefined;
    document.body.classList.remove("is-resizing-sidebar");
    if (sidebarResizer.hasPointerCapture(event.pointerId)) {
      sidebarResizer.releasePointerCapture(event.pointerId);
    }
  };

  sidebarResizer.addEventListener("pointerup", finishSidebarResize);
  sidebarResizer.addEventListener("pointercancel", finishSidebarResize);
  sidebarResizer.addEventListener("lostpointercapture", () => {
    resizingSidebar = false;
    sidebarPointerId = undefined;
    document.body.classList.remove("is-resizing-sidebar");
  });

  // Reset = back to the stylesheet width (narrower on compact screens).
  const resetSidebarWidth = (): void => {
    workspace.style.removeProperty("--sidebar-width");
    sidebarResizer.setAttribute("aria-valuenow", String(Math.round(
      document.querySelector<HTMLElement>(".studio-sidebar")?.getBoundingClientRect().width ?? defaultSidebarWidth
    )));
    updatePreviewScale();
  };
  sidebarResizer.addEventListener("dblclick", resetSidebarWidth);
  sidebarResizer.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home") return;
    event.preventDefault();
    const current = Number.parseFloat(
      getComputedStyle(workspace).getPropertyValue("--sidebar-width")
    ) || defaultSidebarWidth;
    if (event.key === "Home") resetSidebarWidth();
    else setSidebarWidth(current + (event.key === "ArrowRight" ? 16 : -16));
  });

  let resizingEditorPreview = false;
  let editorPreviewPointerId: number | undefined;
  const defaultEditorPaneRatio = 0.52;
  const minEditorPaneWidth = 260;
  const minPreviewPaneWidth = 260;

  function setEditorPaneWidth(width: number): void {
    const available = editorSplit.clientWidth - 6;
    const paneMinimum = Math.min(minEditorPaneWidth, window.innerWidth * 0.3);
    const maximum = Math.max(paneMinimum, available - Math.min(minPreviewPaneWidth, paneMinimum));
    const nextWidth = Math.max(paneMinimum, Math.min(maximum, width));
    editorSplit.style.setProperty("--editor-pane-width", `${nextWidth}px`);
    editorPreviewResizer.setAttribute("aria-valuenow", String(Math.round(nextWidth)));
    updatePreviewScale();
  }

  function resetEditorPaneWidth(): void {
    const width = editorSplit.clientWidth * defaultEditorPaneRatio;
    setEditorPaneWidth(width);
  }

  editorPreviewResizer.addEventListener("pointerdown", (event: PointerEvent) => {
    if (event.button !== 0 || workspace.classList.contains("preview-only")) return;
    resizingEditorPreview = true;
    editorPreviewPointerId = event.pointerId;
    editorPreviewResizer.setPointerCapture(event.pointerId);
    document.body.classList.add("is-resizing-sidebar");
    event.preventDefault();
  });

  editorPreviewResizer.addEventListener("pointermove", (event: PointerEvent) => {
    if (!resizingEditorPreview || event.pointerId !== editorPreviewPointerId) return;
    const splitLeft = editorSplit.getBoundingClientRect().left;
    setEditorPaneWidth(event.clientX - splitLeft);
  });

  const finishEditorPreviewResize = (event: PointerEvent): void => {
    if (!resizingEditorPreview || event.pointerId !== editorPreviewPointerId) return;
    resizingEditorPreview = false;
    editorPreviewPointerId = undefined;
    document.body.classList.remove("is-resizing-sidebar");
    if (editorPreviewResizer.hasPointerCapture(event.pointerId)) {
      editorPreviewResizer.releasePointerCapture(event.pointerId);
    }
  };

  editorPreviewResizer.addEventListener("pointerup", finishEditorPreviewResize);
  editorPreviewResizer.addEventListener("pointercancel", finishEditorPreviewResize);
  editorPreviewResizer.addEventListener("lostpointercapture", () => {
    resizingEditorPreview = false;
    editorPreviewPointerId = undefined;
    document.body.classList.remove("is-resizing-sidebar");
  });
  editorPreviewResizer.addEventListener("dblclick", resetEditorPaneWidth);
  editorPreviewResizer.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home") return;
    event.preventDefault();

    if (event.key === "Home") {
      resetEditorPaneWidth();
      return;
    }

    const current = Number.parseFloat(
      getComputedStyle(editorSplit).getPropertyValue("--editor-pane-width")
    ) || editorSplit.clientWidth * defaultEditorPaneRatio;
    setEditorPaneWidth(current + (event.key === "ArrowRight" ? 16 : -16));
  });

  const showCodeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"></path></svg>';
  const hideCodeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M9 4v16"></path><path d="m15 9-3 3 3 3"></path></svg>';

  function setPreviewOnly(enabled: boolean): void {
    workspace.classList.toggle("preview-only", enabled);
    toggleCodeViewButton.innerHTML = enabled ? showCodeIcon : hideCodeIcon;
    toggleCodeViewButton.setAttribute("aria-pressed", String(enabled));
    const label = enabled ? t("Show code editor") : t("Hide code editor");
    toggleCodeViewButton.title = label;
    toggleCodeViewButton.setAttribute("aria-label", label);
    requestAnimationFrame(updatePreviewScale);
  }

  toggleCodeViewButton.addEventListener("click", () => {
    setPreviewOnly(!workspace.classList.contains("preview-only"));
  });

  previewPreviousButton.addEventListener("click", () => navigatePreview("previous"));
  previewNextButton.addEventListener("click", () => navigatePreview("next"));
  aiPromptButton.addEventListener("click", () => {
    const context = getAiPromptContext();
    if (context) aiPromptDialog.open(context, aiPromptButton);
  });
  presentButton.addEventListener("click", () => void startPlayerPresentation());
  overlaysButton.addEventListener("click", () => {
    if (!session) return;
    if (presentationSettingsSidebar.hidden) openOverlaysSidebar();
    else closeOverlaysSidebar();
  });
  presentationSettingsSidebar.querySelector<HTMLButtonElement>(".presentation-settings-close")!
    .addEventListener("click", closeOverlaysSidebar);
  overlayEditPositionFooterButton.addEventListener("click", () => setOverlayEditing(true));
  finishOverlayEditingButton.addEventListener("click", () => {
    setOverlayEditing(false);
    showMessage(t("Overlay position saved in the open document."), "success");
  });

  function openOverlaysSidebar(): void {
    if (!session) return;
    const settings = session.document.manifest.presentation ??
      getPresentationSettings(session.document.manifest);
    session.document.manifest.presentation = settings;
    presentationSettingsSidebar.hidden = false;
    overlaysButton.setAttribute("aria-expanded", "true");
    overlaysButton.classList.add("is-active");
    settingsSidebarHandle?.destroy();
    presentationSettingsContent.replaceChildren();
    settingsSidebarHandle = mountPresentationSettingsSidebar(
      presentationSettingsContent,
      settings,
      {
        palette: readDocumentOverlayPalette(session.document),
        onChange: (settings) => {
          savePresentationSettings(settings, false);
          syncOverlayPositionFooter();
        },
        onContentChange: () => settingsScrollbar?.refresh()
      }
    );
    bandSectionsHandle = mountBandOverlaySections(presentationSettingsContent, settings, {
      slideId: () => session?.selectedSlideId,
      onChange: (settings) => {
        savePresentationSettings(settings, false);
        syncOverlayPositionFooter();
      },
      onContentChange: () => settingsScrollbar?.refresh(),
      saveLogo: (type, fileName, bytes) => saveOverlayLogo(type, fileName, bytes)
    });
    syncOverlayPositionFooter();
    settingsScrollbar?.destroy();
    settingsScrollbar = new PillScrollbar(presentationSettingsScroll, presentationSettingsSidebar, { axis: "vertical" });
  }

  function closeOverlaysSidebar(): void {
    if (overlayEditing) setOverlayEditing(false);
    presentationSettingsSidebar.hidden = true;
    overlaysButton.focus({ preventScroll: true });
    overlaysButton.setAttribute("aria-expanded", "false");
    overlaysButton.classList.remove("is-active");
    settingsScrollbar?.destroy();
    settingsScrollbar = undefined;
    settingsSidebarHandle?.destroy();
    settingsSidebarHandle = undefined;
    bandSectionsHandle = undefined;
  }

  function playerLabels(): HtmlExportLabels {
    return {
      previous: t("Previous"),
      next: t("Next"),
      fullscreen: t("Full screen (F)"),
      controls: t("Presentation controls"),
      presenter: {
        presenterView: t("Presenter view (P)"),
        overview: t("Overview (G)"),
        goTo: t("Go to slide"),
        current: t("Current slide"),
        nextSlide: t("Next"),
        end: t("End of the presentation"),
        notes: t("Speaker notes"),
        noNotes: t("No notes for this slide."),
        timer: t("Timer"),
        start: t("Start"),
        pause: t("Pause"),
        reset: t("Reset"),
        laser: t("Laser (L)"),
        laserHint: t("Move the mouse over the slide to point."),
        step: t("Step"),
        popupBlocked: t("The presenter view was blocked: allow pop-ups for this page.")
      }
    };
  }

  function refreshNotesField(): void {
    const slideId = session?.selectedSlideId;
    notesInput.disabled = !slideId;
    if (document.activeElement === notesInput && notesInput.dataset.slide === slideId) return;
    notesInput.dataset.slide = slideId ?? "";
    notesInput.value = session && slideId ? readSlideNotes(session.document, slideId) : "";
    updateNotesSummary();
  }

  function updateNotesSummary(): void {
    const text = notesInput.value.trim();
    notesSummary.textContent = text ? (text.length > 70 ? text.slice(0, 70) + "…" : text).replace(/\s+/g, " ") : t("None");
  }

  notesInput.addEventListener("input", () => {
    const slideId = notesInput.dataset.slide;
    if (!session || !slideId) return;
    writeSlideNotes(session.document, slideId, notesInput.value);
    updateNotesSummary();
    markDirty(`notes:${slideId}`);
  });

  function saveOverlayLogo(type: "header" | "footer", fileName: string, bytes: Uint8Array): string {
    const extension = (/\.(png|jpe?g|svg|webp)$/i.exec(fileName)?.[1] ?? "png").toLowerCase();
    const path = `assets/overlays/${type}-logo-${Date.now().toString(36)}.${extension}`;
    session!.document.files.push({ path, data: bytes });
    return path;
  }

  function savePresentationSettings(settings: PresentationSettings, notify = true): void {
    if (!session) return;
    session.document.manifest.presentation = settings;
    markDirty(notify ? undefined : "overlay-settings");
    renderPresentationOverlays();
    if (notify) showMessage(t("Presentation settings updated."), "success");
  }

  function syncOverlayPositionFooter(): void {
    const anyOverlayEnabled = Boolean(session &&
      getPresentationSettings(session.document.manifest).overlays.some((overlay) => overlay.enabled)
    );
    overlayEditPositionFooterButton.hidden = !anyOverlayEnabled || overlayEditing;
    finishOverlayEditingButton.hidden = !overlayEditing;
    overlayPositionHint.hidden = !anyOverlayEnabled && !overlayEditing;
    presentationSettingsFooter.hidden = !anyOverlayEnabled && !overlayEditing;
  }

  function setOverlayEditing(enabled: boolean): void {
    if (!session || presentationMode) return;
    if (enabled && !session.document.manifest.presentation) {
      session.document.manifest.presentation = getPresentationSettings(session.document.manifest);
    }
    if (enabled && presentationSettingsSidebar.hidden) openOverlaysSidebar();
    overlayEditing = enabled;
    overlayDragState = undefined;
    previewPanel.classList.toggle("overlay-editing", enabled);
    presentationOverlayLayer.classList.toggle("is-editing", enabled);
    renderOverlayPositionHint();
    syncOverlayPositionFooter();
    previewFrame.contentWindow?.postMessage({
      type: "pmaker:set-overlay-edit-mode",
      enabled
    }, "*");
    renderPresentationOverlays();
    if (enabled) finishOverlayEditingButton.focus({ preventScroll: true });
    else overlayEditPositionFooterButton.focus({ preventScroll: true });
  }

  function renderOverlayPositionHint(): void {
    overlayPositionHint.textContent = overlayEditing
      ? t("Drag the slide counter to move it · use its corner to resize.")
      : t("Drag the slide counter on the slide to move it.");
  }

  function renderPresentationOverlays(): void {
    presentationOverlayLayer.replaceChildren();
    if (!session?.selectedSlideId) {
      sendPresentationLayoutConstraints();
      return;
    }

    const slides = getSlides();
    const slideIndex = slides.findIndex((slide) => slide.id === session!.selectedSlideId);
    if (slideIndex < 0) {
      sendPresentationLayoutConstraints();
      return;
    }

    bandSectionsHandle?.refresh();
    refreshNotesField();
    const overlays = getPresentationSettings(session.document.manifest).overlays;
    const selectedSlideId = session.selectedSlideId;
    for (const overlay of overlays) {
      if (!overlayShownOn(overlay, selectedSlideId)) continue;

      if (overlay.type !== "slide-counter") {
        const band = document.createElement("div");
        band.dataset.overlayId = overlay.id;
        band.className = `presentation-overlay presentation-band presentation-band-${overlay.type}`;
        const manifest = session.document.manifest;
        for (const [property, value] of Object.entries(getBandCssDeclarations(overlay, manifest.slideSize.height, readDeckTheme(session.document).palette, hasDeckTheme(session.document) ? themeBodyFont(readDeckTheme(session.document)) : undefined))) {
          band.style.setProperty(property, value);
        }
        const chapter = manifest.chapters.find((entry) => entry.slides.some((slide) => slide.id === selectedSlideId));
        band.innerHTML = fillBandTokens(
          getBandHtml(overlay, overlay.logo ? fileDataUrl(session.document, overlay.logo) : undefined),
          {
            title: manifest.title,
            chapter: chapter?.title ?? "",
            slide: slideIndex + 1,
            total: slides.length,
            date: new Date().toLocaleDateString(manifest.language ?? getLanguage())
          }
        );
        band.setAttribute("aria-hidden", "true");
        presentationOverlayLayer.append(band);
        continue;
      }

      const element = document.createElement("div");
      element.dataset.overlayId = overlay.id;
      element.className = "presentation-overlay slide-counter-overlay";
      const currentNumber = String(slideIndex + 1).padStart(2, "0");
      const currentPart = document.createElement("span");
      currentPart.className = "slide-counter-current";
      currentPart.textContent = currentNumber;
      element.append(currentPart);
      if (overlay.format === "current-total") {
        const separator = document.createElement("span");
        separator.className = "slide-counter-separator";
        separator.textContent = "/";
        const totalPart = document.createElement("span");
        totalPart.className = "slide-counter-total";
        totalPart.textContent = String(slides.length).padStart(2, "0");
        element.append(separator, totalPart);
        element.setAttribute("aria-label", t("Slide {current} of {total}", { current: currentNumber, total: slides.length }));
      } else {
        element.setAttribute("aria-label", t("Slide {current}", { current: currentNumber }));
      }

      applyOverlayAppearance(element, overlay);
      if (overlayEditing) {
        element.classList.add("is-editing");
        element.setAttribute("role", "group");
        element.setAttribute("aria-label", t("Slide counter. Drag to move; drag the bottom-right handle to resize."));
        const safeArea = document.createElement("span");
        safeArea.className = "overlay-safe-boundary";
        safeArea.style.inset = `${-overlay.safeMargin}px`;
        safeArea.setAttribute("aria-hidden", "true");
        const resizeHandle = document.createElement("span");
        resizeHandle.className = "overlay-resize-handle";
        resizeHandle.title = t("Resize counter");
        resizeHandle.setAttribute("aria-hidden", "true");
        element.append(safeArea, resizeHandle);
        bindOverlayPointerEditing(element, overlay);
      }
      presentationOverlayLayer.append(element);
    }

    sendPresentationLayoutConstraints();
  }

  function applyOverlayAppearance(element: HTMLElement, overlay: SlideCounterOverlay): void {
    for (const [property, value] of Object.entries(getOverlayCssDeclarations(overlay))) {
      element.style.setProperty(property, value);
    }
  }

  function bindOverlayPointerEditing(element: HTMLElement, overlay: SlideCounterOverlay): void {
    element.addEventListener("pointerdown", (event: PointerEvent) => {
      if (!overlayEditing || event.button !== 0 || !event.isPrimary) return;
      const target = event.target instanceof Element ? event.target : null;
      const mode = target?.closest(".overlay-resize-handle") ? "resize" : "move";
      const layerRect = presentationOverlayLayer.getBoundingClientRect();
      if (layerRect.width <= 0 || layerRect.height <= 0) return;

      overlayDragState = {
        pointerId: event.pointerId,
        overlay,
        element,
        mode,
        startX: event.clientX,
        startY: event.clientY,
        layerWidth: layerRect.width,
        layerHeight: layerRect.height,
        startBounds: { ...overlay.bounds },
        changed: false
      };
      element.setPointerCapture(event.pointerId);
      element.classList.add("is-dragging");
      event.preventDefault();
      event.stopPropagation();
    });

    element.addEventListener("pointermove", (event: PointerEvent) => {
      const state = overlayDragState;
      if (!state || state.pointerId !== event.pointerId || state.element !== element) return;

      const deltaX = (event.clientX - state.startX) / state.layerWidth;
      const deltaY = (event.clientY - state.startY) / state.layerHeight;
      const start = state.startBounds;
      const minimumWidth = 52 / session!.document.manifest.slideSize.width;
      const minimumHeight = 30 / session!.document.manifest.slideSize.height;

      if (state.mode === "move") {
        let x = clampUnit(start.x + deltaX, 0, 1 - start.width);
        let y = clampUnit(start.y + deltaY, 0, 1 - start.height);
        x = snapToAnchor(x, [0, (1 - start.width) / 2, 1 - start.width], 10 / state.layerWidth);
        y = snapToAnchor(y, [0, (1 - start.height) / 2, 1 - start.height], 10 / state.layerHeight);
        overlay.bounds.x = clampUnit(x, 0, 1 - start.width);
        overlay.bounds.y = clampUnit(y, 0, 1 - start.height);
      } else {
        overlay.bounds.width = clampUnit(start.width + deltaX, minimumWidth, 1 - start.x);
        overlay.bounds.height = clampUnit(start.height + deltaY, minimumHeight, 1 - start.y);
      }

      if (Math.abs(deltaX) > 0.0001 || Math.abs(deltaY) > 0.0001) {
        state.changed = true;
      }
      applyOverlayAppearance(element, overlay);
      event.preventDefault();
    });

    const finish = (event: PointerEvent): void => {
      const state = overlayDragState;
      if (!state || state.pointerId !== event.pointerId || state.element !== element) return;
      overlayDragState = undefined;
      element.classList.remove("is-dragging");
      if (state.changed) {
        markDirty();
        sendPresentationLayoutConstraints();
      }
      if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
    };
    element.addEventListener("pointerup", finish);
    element.addEventListener("pointercancel", finish);
  }
  function sendPresentationLayoutConstraints(): void {
    if (!session) return;
    previewFrame.contentWindow?.postMessage({
      type: "pmaker:presentation-layout-constraints",
      constraints: getPresentationLayoutConstraints(session.document.manifest, session.selectedSlideId)
    }, "*");
  }

  function setPresentationMode(enabled: boolean): void {
    if (presentationMode === enabled) return;
    presentationMode = enabled;
    if (enabled && editorTool !== "edit") setEditorTool("edit");
    appShell.classList.toggle(
      "presentation-mode-fallback",
      enabled && document.fullscreenElement !== previewPanel
    );
    presentButton.setAttribute("aria-pressed", String(enabled));
    updateHistoryButtons();

    if (presentationHintTimer !== undefined) window.clearTimeout(presentationHintTimer);
    presentationHintTimer = undefined;
    presentationHint.hidden = !enabled;

    previewFrame.contentWindow?.postMessage({
      type: "pmaker:set-presentation-mode",
      enabled
    }, "*");

    if (enabled) {
      presentationHintTimer = window.setTimeout(() => {
        presentationHint.hidden = true;
        presentationHintTimer = undefined;
      }, 1500);
      requestAnimationFrame(() => {
        updatePreviewScale();
        previewFrame.focus();
      });
    } else {
      appShell.classList.remove("presentation-mode-fallback");
      requestAnimationFrame(updatePreviewScale);
      presentButton.focus({ preventScroll: true });
    }
  }

  /**
   * Presents the whole deck from the current slide with the same player as
   * the exported HTML file, in full screen above the editor.
   */
  async function startPlayerPresentation(): Promise<void> {
    if (!session?.selectedSlideId || document.querySelector(".player-presentation")) return;
    if (overlayEditing) setOverlayEditing(false);
    const slides = getSlides();
    const startNumber = Math.max(1, slides.findIndex((slide) => slide.id === session!.selectedSlideId) + 1);

    let html: string;
    try {
      html = exportPresentationHtml(session.document, {
        scope: { kind: "all" },
        language: session.document.manifest.language ?? getLanguage(),
        labels: playerLabels(),
        embedded: true,
        withNotes: true
      }).html;
    } catch (error) {
      showError(error);
      return;
    }

    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    const host = document.createElement("div");
    host.className = "player-presentation";
    const frame = document.createElement("iframe");
    frame.title = t("Presentation player");
    frame.setAttribute("sandbox", "allow-scripts allow-popups");
    frame.setAttribute("allow", "fullscreen");
    frame.allowFullscreen = true;
    frame.src = `${url}#${startNumber}`;
    host.append(frame);
    document.body.append(host);
    presentButton.setAttribute("aria-pressed", "true");

    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      if (document.fullscreenElement === host) void document.exitFullscreen().catch(() => undefined);
      host.remove();
      URL.revokeObjectURL(url);
      presentButton.setAttribute("aria-pressed", "false");
      presentButton.focus({ preventScroll: true });
    };
    const onMessage = (event: MessageEvent<unknown>): void => {
      if (event.source !== frame.contentWindow) return;
      const data = event.data as Record<string, unknown> | null;
      if (data && data["pmakerPlayer"] === "exit") close();
      if (data && data["pmakerPlayer"] === "video-zoom") videoZoomed = data["on"] === true;
      if (data && (data["pmakerPlayer"] === "input" || data["pmakerPlayer"] === "video-zoom") && wantsFullscreen) restoreFullscreen();
      if (data && data["pmakerPlayer"] === "presenter-open") presenterOpen = true;
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    // With the presenter view open, leaving full screen keeps the presentation (Esc closes it).
    let presenterOpen = false;
    // Esc in an enlarged video leaves every full screen at once: the presentation stays open,
    // and goes back to full screen now or, if the browser refuses, on the next click or key.
    let wantsFullscreen = false;
    const restoreFullscreen = (): void => {
      wantsFullscreen = false;
      host.requestFullscreen({ navigationUI: "hide" }).catch(() => { wantsFullscreen = !closed; });
    };
    let videoZoomed = false;
    const onFullscreenChange = (): void => {
      if (document.fullscreenElement) return;
      if (videoZoomed) {
        frame.contentWindow?.postMessage({ pmakerPlayer: "video-key", key: "Escape" }, "*");
        restoreFullscreen();
        return;
      }
      // The player's "presenter view opened" message can arrive just after the browser leaves full screen.
      window.setTimeout(() => {
        if (!document.fullscreenElement && !presenterOpen) close();
      }, 400);
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKey, true);
    frame.addEventListener("load", () => frame.contentWindow?.focus());

    try {
      await host.requestFullscreen({ navigationUI: "hide" });
      document.addEventListener("fullscreenchange", onFullscreenChange);
    } catch {
      // The player still covers the whole window.
    }
  }

  function exitPresentationMode(): void {
    if (!presentationMode) return;
    const wasFullscreen = document.fullscreenElement === previewPanel;
    appShell.classList.remove("presentation-mode-fallback");
    setPresentationMode(false);
    if (wasFullscreen && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {
        // The app has already restored its editor layout.
      });
    }
  }

  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement === previewPanel) {
      setPresentationMode(true);
    } else if (presentationMode && !appShell.classList.contains("presentation-mode-fallback")) {
      setPresentationMode(false);
    }
  });

  function getSlides(): SlideReference[] {
    return session?.document.manifest.chapters.flatMap((chapter) => chapter.slides) ?? [];
  }

  function collectSlideStylesheets(
    slidePath: string,
    html: string
  ): Array<{ path: string; content: string }> {
    if (!session) return [];

    const parsed = new DOMParser().parseFromString(html, "text/html");
    const references = Array.from(
      parsed.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"][href]')
    );
    const collected: Array<{ path: string; content: string }> = [];
    const seen = new Set<string>();

    for (const link of references) {
      if (collected.length >= 3) break;
      const path = resolveDocumentRelativePath(link.getAttribute("href") ?? "", slidePath);
      if (!path || seen.has(path)) continue;

      const file = session.document.files.find((entry) => entry.path === path);
      if (!file) continue;

      seen.add(path);
      collected.push({ path, content: new TextDecoder().decode(file.data) });
    }

    return collected;
  }

  function resolveDocumentRelativePath(reference: string, sourcePath: string): string | undefined {
    const raw = reference.trim();
    if (
      !raw ||
      raw.startsWith("#") ||
      raw.startsWith("//") ||
      /^(?:[a-z][a-z0-9+.-]*:)/i.test(raw)
    ) return undefined;

    const suffixIndex = raw.search(/[?#]/);
    const pathPart = suffixIndex >= 0 ? raw.slice(0, suffixIndex) : raw;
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
      if (!segment || segment === ".") continue;
      if (segment === "..") {
        if (segments.length === 0) return undefined;
        segments.pop();
      } else {
        segments.push(segment);
      }
    }

    return segments.length > 0 ? segments.join("/") : undefined;
  }

  /**
   * Everything the slide prompt needs for one slide (the selected one by
   * default). Draft slides of the 3-step creation are never used as style
   * references.
   */
  function getAiPromptContext(slideId = session?.selectedSlideId, htmlOverride?: string): AiPromptContext | undefined {
    if (!session || !slideId) return undefined;

    const manifest = session.document.manifest;
    const slides = getSlides();
    const slideIndex = slides.findIndex((slide) => slide.id === slideId);
    const selectedSlide = slides[slideIndex];
    if (!selectedSlide || slideIndex < 0) return undefined;
    const currentHtml = htmlOverride ??
      (slideId === session.selectedSlideId ? editor.value : readSlideHtml(session.document, slideId) ?? "");

    const chapterIndex = manifest.chapters.findIndex((chapter) =>
      chapter.slides.some((slide) => slide.id === selectedSlide.id)
    );
    const chapter = manifest.chapters[chapterIndex];

    const candidates = slides
      .map((slide, index) => {
        const ownerIndex = manifest.chapters.findIndex((item) =>
          item.slides.some((itemSlide) => itemSlide.id === slide.id)
        );
        return { slide, index, sameChapter: ownerIndex === chapterIndex };
      })
      .filter((item) => item.slide.id !== selectedSlide.id)
      .sort((left, right) => {
        if (left.sameChapter !== right.sameChapter) return left.sameChapter ? -1 : 1;
        return Math.abs(left.index - slideIndex) - Math.abs(right.index - slideIndex);
      });

    const styleReferences: AiStyleReference[] = candidates
      .flatMap(({ slide }) => {
        const file = session!.document.files.find((entry) => entry.path === slide.file);
        if (!file) return [];
        const html = new TextDecoder().decode(file.data);
        if (isDraftSlideHtml(html)) return [];
        return [{
          title: slide.title ?? slide.file,
          html,
          source: "neighbor" as const,
          stylesheets: collectSlideStylesheets(slide.file, html)
        }];
      })
      .slice(0, 2);

    if (styleReferences.length === 0 && slides.length === 1 && !isDraftSlideHtml(currentHtml)) {
      styleReferences.push({
        title: selectedSlide.title ?? "Current slide",
        html: currentHtml,
        source: "current-slide-fallback",
        stylesheets: collectSlideStylesheets(selectedSlide.file, currentHtml)
      });
    }

    return {
      slideId: selectedSlide.id,
      deckTitle: manifest.title,
      deckLanguage: manifest.language,
      chapterTitle: chapter?.title ?? "Unassigned chapter",
      slideTitle: selectedSlide.title ?? "Slide " + (slideIndex + 1),
      slidePosition: slideIndex + 1,
      totalSlides: slides.length,
      slideSize: { ...manifest.slideSize },
      currentSlideHtml: currentHtml,
      currentSlideStylesheets: collectSlideStylesheets(selectedSlide.file, currentHtml),
      styleReferences,
      layoutConstraints: getPresentationLayoutConstraints(manifest, selectedSlide.id),
      styleSystem: hasDeckTheme(session.document) ? describeStyleSystem(readDeckTheme(session.document)) : undefined
    };
  }

  function updatePreviewNavigation(): void {
    const slides = getSlides();
    const slideIndex = session?.selectedSlideId
      ? slides.findIndex((slide) => slide.id === session!.selectedSlideId)
      : -1;
    const hasSlide = slideIndex >= 0;
    const currentStep = Math.max(0, Math.min(previewBuild - 1, previewTotalBuilds - 1));
    const totalSteps = Math.max(0, previewTotalBuilds - 1);

    previewSlidePosition.textContent = hasSlide
      ? t("Slide {current} / {total}", {
        current: String(slideIndex + 1).padStart(2, "0"),
        total: String(slides.length).padStart(2, "0")
      })
      : t("Slide {current} / {total}", { current: "—", total: "—" });
    previewStepPosition.textContent = t("Step {current} / {total}", { current: currentStep, total: totalSteps });

    const navigationReady = hasSlide && previewStateReady;
    previewPreviousButton.disabled = !navigationReady ||
      (slideIndex === 0 && (previewBuild <= 1 || showAllSteps));
    previewNextButton.disabled = !navigationReady ||
      (slideIndex === slides.length - 1 && previewBuild >= previewTotalBuilds);
  }

  function sendPreviewBuild(build: number): void {
    previewFrame.contentWindow?.postMessage({ slideui: "setBuild", build }, "*");
  }

  function navigatePreview(direction: "previous" | "next"): void {
    if (!session || !session.selectedSlideId || !previewStateReady) return;

    if (direction === "next") {
      if (previewBuild < previewTotalBuilds) {
        previewBuild += 1;
        updatePreviewNavigation();
        sendPreviewBuild(previewBuild);
        return;
      }

      const slides = getSlides();
      const currentIndex = slides.findIndex((slide) => slide.id === session!.selectedSlideId);
      const nextSlide = slides[currentIndex + 1];
      if (nextSlide) selectSlide(nextSlide.id);
      return;
    }

    if (previewBuild > 1 && !showAllSteps) {
      previewBuild -= 1;
      updatePreviewNavigation();
      sendPreviewBuild(previewBuild);
      return;
    }

    const slides = getSlides();
    const currentIndex = slides.findIndex((slide) => slide.id === session!.selectedSlideId);
    const previousSlide = slides[currentIndex - 1];
    if (previousSlide) selectSlide(previousSlide.id, true);
  }

  const createTutorial = (): void => {
    if (!support.supported || !confirmDiscard()) return;

    session = {
      document: createTutorialDocument(),
      fileName: `${TUTORIAL_TEXT[getLanguage()].deck}.pmaker`,
      dirty: true
    };
    displayDocument();
    showMessage(t("Guided tour opened. Try the real editor controls as you follow along."), "success");
  };

  const startBlankPresentation = (trigger: HTMLElement, then?: () => void): void => {
    if (!support.supported || !confirmDiscard()) return;

    openNewPresentationDialog(appShell, (title, theme, language) => {
      session = {
        document: createEmptyPmakerDocument(title, {
          language,
          chapterTitle: t("Chapter 1"),
          slideTitle: t("Title slide"),
          eyebrow: t("01 / Introduction"),
          heading: t("Your presentation starts here."),
          body: t("Replace this content with your first slide.")
        }),
        fileName: `${sanitizeFileName(title) || t("Untitled presentation")}.pmaker`,
        dirty: true
      };
      writeDeckTheme(session.document, theme);
      displayDocument();
      showMessage(t("New presentation created. Save it to choose where the .pmaker file goes."), "success");
      // A new presentation starts with the 3-step creation (closable).
      (then ?? (() => creationDialog.open("structure", creationButton)))();
    }, trigger);
  };

  const openDocument = async (): Promise<void> => {
    if (!support.supported || !confirmDiscard()) return;

    setBusy(true);
    clearMessage();

    try {
      const opened = await openPmakerDocument(fileAccess, codec);
      session = {
        document: opened.document,
        fileHandle: opened.fileHandle,
        fileName: opened.fileHandle.name,
        dirty: false
      };
      displayDocument();
      showMessage(t("Opened {name}.", { name: opened.fileHandle.name }), "success");
    } catch (error) {
      if (!isAbortError(error)) showError(error);
    } finally {
      setBusy(false);
    }
  };

  const saveDocument = async (): Promise<void> => {
    if (!session || !support.supported) return;

    setBusy(true);
    clearMessage();

    try {
      let diagnostics: PmakerSaveDiagnostics;
      if (!session.fileHandle) {
        const exported = await exportPmakerCopy(
          fileAccess,
          codec,
          session.document,
          session.fileName
        );
        session.fileHandle = exported.fileHandle;
        session.fileName = exported.fileHandle.name;
        diagnostics = exported.diagnostics;
      } else {
        diagnostics = await savePmakerDocument(codec, session.fileHandle, session.document);
      }

      session.dirty = false;
      forgetDraft();
      refreshDocumentStatus();
      showMessage(
        `${t("Saved {name}", { name: session.fileName })} · ${formatBytes(diagnostics.archiveSizeBytes)} · ZIP ${formatDuration(diagnostics.encodeDurationMs)} · perm ${formatDuration(diagnostics.write.permissionDurationMs)} · open ${formatDuration(diagnostics.write.openStreamDurationMs)} · data ${formatDuration(diagnostics.write.writeDataDurationMs)} · commit ${formatDuration(diagnostics.write.commitDurationMs)}`,
        "success"
      );
    } catch (error) {
      if (!isAbortError(error)) showError(error);
    } finally {
      setBusy(false);
    }
  };

  const exportCopy = async (): Promise<void> => {
    if (!session || !support.supported) return;

    setBusy(true);
    clearMessage();

    try {
      const exported = await exportPmakerCopy(
        fileAccess,
        codec,
        session.document,
        session.fileName.replace(/\.pmaker$/i, " copy.pmaker")
      );
      const { diagnostics } = exported;
      showMessage(
        `${t("Exported copy: {name}", { name: exported.fileHandle.name })} · ${formatBytes(diagnostics.archiveSizeBytes)} · ZIP ${formatDuration(diagnostics.encodeDurationMs)} · perm ${formatDuration(diagnostics.write.permissionDurationMs)} · open ${formatDuration(diagnostics.write.openStreamDurationMs)} · data ${formatDuration(diagnostics.write.writeDataDurationMs)} · commit ${formatDuration(diagnostics.write.commitDurationMs)}`,
        "success"
      );
    } catch (error) {
      if (!isAbortError(error)) showError(error);
    } finally {
      setBusy(false);
    }
  };

  function openHtmlExport(): void {
    if (!session) return;
    const slides = getSlides();
    const currentIndex = slides.findIndex((slide) => slide.id === session!.selectedSlideId);
    openHtmlExportDialog(
      appShell,
      session.document.manifest,
      currentIndex + 1,
      (action, scope, withNotes) => void runHtmlExport(action, scope, withNotes),
      exportHtmlButton
    );
  }

  async function runHtmlExport(action: HtmlExportAction, scope: ExportScope, withNotes: boolean): Promise<void> {
    if (!session) return;
    clearMessage();
    try {
      const result = exportPresentationHtml(session.document, {
        scope,
        language: session.document.manifest.language ?? getLanguage(),
        labels: playerLabels(),
        withNotes
      });
      const blob = new Blob([result.html], { type: "text/html" });
      const notes: string[] = [];
      if (result.missingSlides.length > 0) {
        notes.push(t("Skipped slides without source: {list}.", { list: result.missingSlides.join(", ") }));
      }
      if (result.externalHosts.length > 0) {
        notes.push(t("Some slides load content from the internet ({list}): it will not show offline.", { list: result.externalHosts.join(", ") }));
      }

      if (action === "preview") {
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank", "noopener");
        window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
        if (notes.length > 0) showMessage(notes.join(" "), "error");
        return;
      }

      const baseName = sanitizeFileName(session.document.manifest.title) ||
        session.fileName.replace(/\.pmaker$/i, "") || "presentation";
      const fileName = await saveHtmlFile(blob, `${baseName}.html`);
      if (!fileName) return;
      showMessage(
        [t("Exported {count} slides to {name}", { count: result.slideCount, name: fileName }) + ` · ${formatBytes(blob.size)}.`, ...notes].join(" "),
        notes.length > 0 ? "error" : "success"
      );
    } catch (error) {
      if (!isAbortError(error)) showError(error);
    }
  }

  function confirmDiscard(): boolean {
    if (!session?.dirty) return true;
    const discard = window.confirm(t("This presentation has unsaved changes. Discard them?"));
    if (discard) forgetDraft();
    return discard;
  }

  function displayDocument(): void {
    if (!session) return;
    undoHistory.reset(takeDocumentSnapshot(session.document));
    updateHistoryButtons();
    draftRecovery.hidden = true;

    welcomePanel.hidden = true;
    workspace.hidden = false;
    titleDisplay.disabled = false;
    titleDisplay.hidden = false;
    titleInput.hidden = true;
    titleInput.value = session.document.manifest.title;

    saveButton.disabled = false;
    exportButton.disabled = false;
    exportHtmlButton.disabled = false;
    toggleCodeViewButton.disabled = false;
    overlaysButton.disabled = false;
    creationButton.disabled = false;
    styleButton.disabled = false;
    setPreviewOnly(true);
    pageTitleUpdate();
    renderExplorer();

    const firstSlide = session.document.manifest.chapters
      .flatMap((chapter) => chapter.slides)[0];

    if (firstSlide) selectSlide(firstSlide.id);
    else showEmptyEditor();

    refreshDocumentStatus();
  }

  function pageTitleUpdate(): void {
    if (!session) return;

    const title = session.document.manifest.title.trim();
    const hasTitle = title.length > 0;
    titleDisplay.textContent = hasTitle ? title : t("Double click here to change title");
    titleDisplay.classList.toggle("is-placeholder", !hasTitle);
    titleDisplay.setAttribute(
      "aria-label",
      hasTitle
        ? t("Presentation title: {title}. Double-click or press Enter to rename.", { title })
        : t("Presentation has no title. Double-click or press Enter to add one.")
    );
    document.title = `${hasTitle ? title : t("Untitled presentation")} — pmaker`;
  }

  function beginDeckRename(): void {
    if (!session) return;

    titleInput.value = session.document.manifest.title;
    titleInput.placeholder = t("Presentation title");
    titleDisplay.hidden = true;
    titleInput.hidden = false;
    titleInput.focus();
    titleInput.select();
  }

  function finishDeckRename(commit: boolean): void {
    if (!session) return;

    const value = titleInput.value.trim();
    titleInput.hidden = true;
    titleDisplay.hidden = false;

    if (commit && value && value !== session.document.manifest.title) {
      session.document.manifest.title = value;
      markDirty();
      pageTitleUpdate();
    } else {
      titleInput.value = session.document.manifest.title;
    }
  }

  function renderExplorer(): void {
    if (!session) return;

    const previousList = explorer.querySelector<HTMLElement>(".explorer-list");
    const previousScrollTop = previousList?.scrollTop ?? 0;
    const previousScrollLeft = previousList?.scrollLeft ?? 0;
    explorerScrollbar?.destroy();
    explorerScrollbar = undefined;

    renderDeckExplorer(
      explorer,
      session.document.manifest,
      session.selectedSlideId,
      {
        onCreateSlide: (chapterId) => {
          const slide = createSlide(session!.document, chapterId);
          trackUntrackedSlides(session!.document, session!.document.manifest.language || getLanguage());
          markDirty();
          renderExplorer();
          selectSlide(slide.id);
          showMessage(t("Slide added."), "success");
        },
        onCreateChapter: () => {
          const manifest = session!.document.manifest;
          const chapter = createChapter(
            manifest,
            t("Chapter {number}", { number: manifest.chapters.length + 1 })
          );
          markDirty();
          renderExplorer();
          showMessage(t("Created {title}.", { title: chapter.title }), "success");
        },
        onDeleteChapter: (chapterId) => {
          const chapter = session!.document.manifest.chapters
            .find((item) => item.id === chapterId);
          if (!chapter) return;

          const slideCount = chapter.slides.length;
          const confirmation = [
            t("Delete “{title}”?", { title: chapter.title }),
            "",
            slideCount > 0
              ? tCount(
                slideCount,
                "This will also delete the only slide in this chapter and remove its HTML source file from the open document.",
                "This will also delete all {count} slides in this chapter and remove their HTML source files from the open document."
              )
              : t("This chapter is empty and will be removed."),
            "",
            t("This action cannot be undone: Ctrl+Z will not restore the chapter or its slides."),
            "",
            t("The deletion changes the open document immediately, but the .pmaker file is only updated when you save. Cancel if you are not completely sure, or postpone saving until you are certain.")
          ].join("\n");
          if (!window.confirm(confirmation)) return;

          const previousOrder = session!.document.manifest.chapters
            .flatMap((item) => item.slides);
          const selectedIndex = previousOrder.findIndex(
            (slide) => slide.id === session!.selectedSlideId
          );
          const selectionWillBeDeleted = chapter.slides.some(
            (slide) => slide.id === session!.selectedSlideId
          );

          deleteChapter(session!.document, chapterId);
          markDirty();

          if (selectionWillBeDeleted) {
            const remaining = session!.document.manifest.chapters
              .flatMap((item) => item.slides);
            const next = remaining[
              Math.min(Math.max(0, selectedIndex), remaining.length - 1)
            ];
            if (next) {
              selectSlide(next.id);
            } else {
              renderExplorer();
              showEmptyEditor();
            }
          } else {
            renderExplorer();
          }

          showMessage(
            slideCount > 0
              ? tCount(slideCount, "Chapter and 1 slide deleted.", "Chapter and {count} slides deleted.")
              : t("Chapter deleted."),
            "success"
          );
        },
        onSelectSlide: (slideId) => selectSlide(slideId),
        onRenameSlide: (slideId, title) => {
          renameSlide(session!.document.manifest, slideId, title);
          markDirty();
          renderExplorer();
        },
        onRenameChapter: (chapterId, title) => {
          renameChapter(session!.document.manifest, chapterId, title);
          markDirty();
          renderExplorer();
        },
        onDuplicateSlide: (slideId) => {
          try {
            const duplicate = duplicateSlide(session!.document, slideId);
            trackUntrackedSlides(session!.document, session!.document.manifest.language || getLanguage(), { [duplicate.id]: slideId });
            markDirty();
            renderExplorer();
            selectSlide(duplicate.id);
            showMessage(t("Slide duplicated."), "success");
          } catch (error) {
            showError(error);
          }
        },
        onDeleteSlide: (slideId) => {
          const removedSlide = findSlide(session!.document.manifest, slideId);
          const title = removedSlide?.title ?? t("this slide");
          const confirmation = [
            t("Delete “{title}”?", { title }),
            "",
            t("This action cannot be undone: Ctrl+Z will not restore a deleted slide."),
            "",
            t("The deletion changes the open document immediately, but the .pmaker file is only updated when you save. Cancel if you are not completely sure, or postpone saving until you are certain.")
          ].join("\n");
          if (!window.confirm(confirmation)) return;

          const previousOrder = session!.document.manifest.chapters
            .flatMap((chapter) => chapter.slides);
          const oldIndex = previousOrder.findIndex((slide) => slide.id === slideId);
          deleteSlide(session!.document, slideId);
          markDirty();

          const remaining = session!.document.manifest.chapters
            .flatMap((chapter) => chapter.slides);
          const next = remaining[Math.min(Math.max(0, oldIndex), remaining.length - 1)];
          if (next) session!.selectedSlideId = next.id;
          else session!.selectedSlideId = undefined;

          renderExplorer();
          if (next) selectSlide(next.id);
          else showEmptyEditor();
          showMessage(t("Slide deleted."), "success");
        },
        onMoveSlide: (slideId, targetChapterId, targetSlideId, placeAfter) => {
          try {
            moveSlide(
              session!.document.manifest,
              slideId,
              targetChapterId,
              targetSlideId,
              placeAfter
            );
            markDirty();
            renderExplorer();
            if (session!.selectedSlideId) highlightSelectedSlide();
          } catch (error) {
            showError(error);
          }
        },
        onReorderChapter: (chapterId, targetChapterId, placeAfter) => {
          reorderChapter(
            session!.document.manifest,
            chapterId,
            targetChapterId,
            placeAfter
          );
          markDirty();
          renderExplorer();
          highlightSelectedSlide();
        },
        onAssignSlidePresenter: (slideId, presenterId) => {
          assignSlidePresenter(session!.document.manifest, slideId, presenterId);
          markDirty();
          renderExplorer();
        },
        onAssignChapterPresenter: (chapterId, presenterId) => {
          assignChapterPresenter(session!.document.manifest, chapterId, presenterId);
          markDirty();
          renderExplorer();
          showMessage(t("Presenter applied to chapter."), "success");
        },
        onManagePresenters: () => {
          openPresenterManager(session!.document.manifest.presenters ?? [], (presenters) => {
            const ids = new Set(presenters.map((presenter) => presenter.id));
            for (const chapter of session!.document.manifest.chapters) {
              if (chapter.presenterId && !ids.has(chapter.presenterId)) {
                delete chapter.presenterId;
              }
              for (const slide of chapter.slides) {
                if (slide.presenterId && !ids.has(slide.presenterId)) {
                  delete slide.presenterId;
                }
              }
            }
            session!.document.manifest.presenters = presenters;
            markDirty();
            renderExplorer();
            showMessage(t("Presenter list updated."), "success");
          });
        }
      }
    );

    const updatedList = explorer.querySelector<HTMLElement>(".explorer-list");
    if (updatedList) {
      updatedList.scrollTop = previousScrollTop;
      updatedList.scrollLeft = previousScrollLeft;
      explorerScrollbar = new PillScrollbar(updatedList, explorer, { axis: "vertical" });
    }
    renderPresentationOverlays();
  }

  function selectSlide(slideId: string, revealFinal = false): void {
    if (!session) return;

    const slide = findSlide(session.document.manifest, slideId);
    if (!slide) return;

    const file = session.document.files.find((entry) => entry.path === slide.file);
    if (!file) {
      showError(new Error(t("The document is missing slide source: {file}.", { file: slide.file })));
      return;
    }

    if (slideId !== session.selectedSlideId) annotateMode.reset();
    if (previewStateTimer !== undefined) window.clearTimeout(previewStateTimer);
    previewStateTimer = undefined;
    previewBuild = 1;
    previewTotalBuilds = 1;
    previewStateReady = false;
    pendingPreviewBuild = revealFinal ? "end" : undefined;

    session.selectedSlideId = slideId;
    aiPromptButton.disabled = applicationBusy;
    presentButton.disabled = false;
    editor.value = new TextDecoder().decode(file.data);
    editor.scrollTop = 0;
    editorGutter.style.transform = "translateY(0)";
    editor.disabled = false;


    updateEditorMetadata();
    renderExplorer();
    renderPreview();
    updateCursorPosition();
    updatePreviewNavigation();
  }

  function showEmptyEditor(): void {
    if (!session) return;
    if (overlayEditing) {
      overlayEditing = false;
      previewPanel.classList.remove("overlay-editing");
      presentationOverlayLayer.classList.remove("is-editing");
      finishOverlayEditingButton.hidden = true;
      overlayEditPositionFooterButton.hidden = false;
      previewFrame.contentWindow?.postMessage({
        type: "pmaker:set-overlay-edit-mode",
        enabled: false
      }, "*");
    }

    if (previewStateTimer !== undefined) window.clearTimeout(previewStateTimer);
    previewStateTimer = undefined;
    previewBuild = 1;
    previewTotalBuilds = 1;
    previewStateReady = false;
    pendingPreviewBuild = undefined;
    session.selectedSlideId = undefined;
    aiPromptButton.disabled = true;
    presentButton.disabled = true;
    editor.value = "";
    editor.disabled = true;
    editorGutter.textContent = "";
    cursorPosition.textContent = t("Ln {line}, Col {column}", { line: 1, column: 1 });
    previewRevision += 1;
    previewFrame.srcdoc = "";
    renderPresentationOverlays();
    updatePreviewScale();
    updatePreviewNavigation();
  }

  function highlightSelectedSlide(): void {
    if (!session?.selectedSlideId) return;
    const active = explorer.querySelector<HTMLElement>(
      `.slide-row[data-slide-id="${CSS.escape(session.selectedSlideId)}"]`
    );
    explorer.querySelectorAll(".slide-row.is-active").forEach((row) => {
      row.classList.remove("is-active");
    });
    active?.classList.add("is-active");
  }

  /**
   * Called after every change to the document: records an undo step and
   * schedules the local rescue copy. Changes sharing `coalesceKey` within a
   * short delay (typing, dragging a slider) form a single undo step.
   */
  function markDirty(coalesceKey?: string): void {
    if (!session) return;
    session.dirty = true;
    undoHistory.record(takeDocumentSnapshot(session.document, session.selectedSlideId), coalesceKey);
    updateHistoryButtons();
    scheduleDraftSave();
    refreshDocumentStatus();
  }

  function updateHistoryButtons(): void {
    undoButton.disabled = !session || !undoHistory.canUndo || presentationMode;
    redoButton.disabled = !session || !undoHistory.canRedo || presentationMode;
  }

  function applyHistory(direction: "undo" | "redo"): void {
    if (!session || presentationMode) return;
    if (overlayEditing) setOverlayEditing(false);
    const snapshot = direction === "undo"
      ? undoHistory.undo(session.selectedSlideId)
      : undoHistory.redo(session.selectedSlideId);
    if (!snapshot) return;

    session.document = restoreDocumentSnapshot(snapshot);
    session.dirty = true;
    const slides = getSlides();
    const target = [snapshot.selectedSlideId, session.selectedSlideId, slides[0]?.id]
      .find((id) => id !== undefined && slides.some((slide) => slide.id === id));
    titleInput.value = session.document.manifest.title;
    pageTitleUpdate();
    if (target) {
      selectSlide(target);
    } else {
      renderExplorer();
      showEmptyEditor();
    }
    if (!presentationSettingsSidebar.hidden) openOverlaysSidebar();
    refreshDocumentStatus();
    updateHistoryButtons();
    scheduleDraftSave();
  }

  function scheduleDraftSave(): void {
    if (draftTimer !== undefined) window.clearTimeout(draftTimer);
    draftTimer = window.setTimeout(() => void writeDraft(), 2000);
  }

  async function writeDraft(): Promise<void> {
    if (draftTimer !== undefined) window.clearTimeout(draftTimer);
    draftTimer = undefined;
    if (!session?.dirty) return;
    try {
      await saveDraft({
        bytes: codec.encode(session.document),
        fileName: session.fileName,
        title: session.document.manifest.title,
        savedAt: Date.now()
      });
    } catch (error) {
      console.warn("PMaker could not write the rescue draft.", error);
    }
  }

  function forgetDraft(): void {
    if (draftTimer !== undefined) window.clearTimeout(draftTimer);
    draftTimer = undefined;
    pendingDraft = undefined;
    draftRecovery.hidden = true;
    void clearDraft().catch(() => {
      // Nothing to clean when IndexedDB is unavailable.
    });
  }

  function renderDraftRecovery(): void {
    if (!pendingDraft || session) {
      draftRecovery.hidden = true;
      return;
    }
    const title = pendingDraft.title.trim() || t("Untitled presentation");
    const date = new Date(pendingDraft.savedAt).toLocaleString(getLanguage(), {
      dateStyle: "medium",
      timeStyle: "short"
    });
    draftRecoveryDetails.textContent = t("“{title}”, last change {date}. You can recover it, then save it.", { title, date });
    draftRecovery.hidden = false;
  }

  function restoreDraft(): void {
    if (!pendingDraft || !support.supported) return;
    try {
      const document = codec.decode(pendingDraft.bytes);
      session = {
        document,
        fileName: pendingDraft.fileName,
        dirty: true
      };
      pendingDraft = undefined;
      draftRecovery.hidden = true;
      displayDocument();
      showMessage(t("Draft recovered. Save it to keep it in a .pmaker file."), "success");
    } catch (error) {
      showError(error);
    }
  }

  function refreshDocumentStatus(): void {
    if (!session) {
      documentStatus.textContent = t("No document");
      return;
    }

    documentStatus.textContent = session.dirty ? t("Unsaved changes") : t("Saved");
    documentStatus.classList.toggle("is-dirty", session.dirty);
  }

  function updateSource(refreshPreview = true, coalesceKey?: string): void {
    if (!session?.selectedSlideId) return;

    const slide = findSlide(session.document.manifest, session.selectedSlideId);
    if (!slide) return;

    const file = session.document.files.find((entry) => entry.path === slide.file);
    if (!file) return;

    file.data = new TextEncoder().encode(editor.value);
    markDirty(coalesceKey);
    updateEditorMetadata();
    if (refreshPreview) schedulePreview();
  }

  function updateEditorMetadata(): void {
    const lineTotal = Math.max(1, editor.value.split("\n").length);
    editorGutter.textContent = Array.from(
      { length: lineTotal },
      (_, index) => String(index + 1)
    ).join("\n");
    refreshHarmonise();
  }

  function updateCursorPosition(): void {
    const beforeCursor = editor.value.slice(0, editor.selectionStart);
    const lines = beforeCursor.split("\n");
    cursorPosition.textContent = t("Ln {line}, Col {column}", {
      line: lines.length,
      column: (lines.at(-1)?.length ?? 0) + 1
    });
  }

  function schedulePreview(): void {
    if (previewTimer !== undefined) window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(renderPreview, 220);
  }

  function renderPreview(): void {
    if (!session?.selectedSlideId) {
      previewRevision += 1;
      previewFrame.srcdoc = "";
      return;
    }

    const slide = findSlide(session.document.manifest, session.selectedSlideId);
    if (!slide) return;

    previewRevision += 1;
    if (showAllSteps) pendingPreviewBuild = "end";
    previewFrame.srcdoc = createSlidePreviewSrcDoc(
      session.document,
      slide.file,
      editor.value,
      slide.id,
      previewRevision,
      {
        tools: {
          replaceImage: t("Replace image"),
          replaceVideo: t("Choose the video"),
          add: t("Add"),
          addText: t("Text"),
          addImage: t("Image"),
          addVideo: t("Video"),
          step: t("Step"),
          stepHelp: t("When this element appears"),
          color: t("Colour"),
          textColor: t("Text colour"),
          backgroundColor: t("Background colour"),
          otherColor: t("Other colour"),
          defaultColor: t("Default colour"),
          withSlide: t("With the slide"),
          onClick: t("On click {n}"),
          onNewClick: t("On a new click ({n})"),
          replace: t("Replace"),
          move: t("Drag to move"),
          close: t("Close (Esc)"),
          ai: t("AI"),
          aiHelp: t("Change this block with AI"),
          selectParent: t("Select the containing element"),
          smallerText: t("Smaller text"),
          biggerText: t("Bigger text"),
          resetPosition: t("Reset position and size"),
          remove: t("Delete (Del)")
        }
      }
    );
    updatePreviewScale();
  }

  function handlePreviewMessage(event: MessageEvent<unknown>): void {
    if (
      !session ||
      event.source !== previewFrame.contentWindow ||
      event.origin !== "null"
    ) {
      return;
    }

    if (typeof event.data !== "object" || event.data === null) return;
    const request = event.data as Record<string, unknown>;

    if (request["slideui"] === "build-state") {
      const build = request["build"];
      const totalBuilds = request["totalBuilds"];
      if (
        typeof build !== "number" ||
        !Number.isInteger(build) ||
        typeof totalBuilds !== "number" ||
        !Number.isInteger(totalBuilds) ||
        totalBuilds < 1
      ) {
        return;
      }

      previewStateReady = true;
      previewBuild = Math.max(1, Math.min(build, totalBuilds));
      previewTotalBuilds = totalBuilds;

      if (pendingPreviewBuild === "end") {
        pendingPreviewBuild = undefined;
        if (previewBuild < previewTotalBuilds) {
          previewBuild = previewTotalBuilds;
          sendPreviewBuild(previewBuild);
          return;
        }
      }

      updatePreviewNavigation();
      return;
    }

    // Ctrl+S pressed while the slide had the focus: same as in the editor.
    if (request["type"] === "pmaker:save") {
      void saveDocument();
      return;
    }

    if (request["type"] === "pmaker:preview-navigation") {
      if (
        request["slideId"] !== session.selectedSlideId ||
        request["revision"] !== previewRevision ||
        (request["direction"] !== "previous" && request["direction"] !== "next")
      ) {
        return;
      }
      navigatePreview(request["direction"]);
      return;
    }

    if (request["type"] === "pmaker:exit-presentation") {
      if (
        presentationMode &&
        request["slideId"] === session.selectedSlideId &&
        request["revision"] === previewRevision
      ) {
        exitPresentationMode();
      }
      return;
    }

    if (request["type"] === "pmaker:hit-result") {
      const resolve = hitTests.get(Number(request["requestId"]));
      if (resolve && Array.isArray(request["results"])) {
        hitTests.delete(Number(request["requestId"]));
        resolve(request["results"] as AnnotatedBlock[][]);
      }
      return;
    }

    if (request["slideId"] === session.selectedSlideId && request["revision"] === previewRevision && !presentationMode) {
      if (request["type"] === "pmaker:block-arrange" && typeof request["blockId"] === "string") {
        const updated = applyBlockArrangement(editor.value, request["blockId"], {
          translateX: Number(request["translateX"]) || 0,
          translateY: Number(request["translateY"]) || 0,
          width: typeof request["width"] === "number" ? request["width"] : undefined,
          height: typeof request["height"] === "number" ? request["height"] : undefined,
          reset: request["reset"] === true,
          remove: request["remove"] === true,
          styles: readContainerStyles(request["styles"])
        }, Array.isArray(request["path"]) && typeof request["tag"] === "string"
          ? { path: request["path"].map(Number), tag: request["tag"] }
          : undefined);
        if (updated && updated !== editor.value) {
          if (request["remove"] === true) changesOf(session).track(session.selectedSlideId!, request["blockId"], editor.value);
          editor.value = updated;
          // The preview already shows the new position: no reload.
          // A deletion shifts the element numbers used by text editing: reload.
          // The parts of one move (a bubble and its number) are one step of Ctrl+Z.
          updateSource(request["remove"] === true, typeof request["group"] === "string" ? request["group"] : undefined);
          if (request["remove"] === true) showMessage(t("Element deleted. Ctrl+Z to go back."), "success");
        }
        return;
      }
      if (request["type"] === "pmaker:history" && (request["direction"] === "undo" || request["direction"] === "redo")) {
        applyHistory(request["direction"]);
        return;
      }
      if ((request["type"] === "pmaker:image-replace" || request["type"] === "pmaker:video-replace") && typeof request["imageIndex"] === "number") {
        chooseMedia({
          action: "replace",
          kind: request["type"] === "pmaker:video-replace" ? "video" : "image",
          index: request["imageIndex"],
          size: typeof request["width"] === "number" && typeof request["height"] === "number"
            ? { width: request["width"], height: request["height"] }
            : undefined
        });
        return;
      }
      if (request["type"] === "pmaker:block-insert" && typeof request["blockId"] === "string") {
        const inner = Array.isArray(request["path"]) && typeof request["tag"] === "string"
          ? { path: request["path"].map(Number), tag: request["tag"] }
          : undefined;
        if (request["kind"] === "text") addTextToBlock(request["blockId"], inner);
        else if (request["kind"] === "image" || request["kind"] === "video") {
          chooseMedia({ action: "insert", kind: request["kind"], blockId: request["blockId"], inner });
        }
        return;
      }
      if (request["type"] === "pmaker:block-motion" && typeof request["blockId"] === "string") {
        const path = Array.isArray(request["path"]) ? request["path"].map(Number) : undefined;
        const change = readMotionChange(request["motion"], request["step"]);
        const updated = applyMotion(editor.value, request["blockId"], change,
          path && typeof request["tag"] === "string" ? { path, tag: request["tag"] } : undefined);
        if (!updated || updated === editor.value) return;
        editor.value = updated;
        // The preview already plays the effect; only the clicks need a reload.
        if (change.step !== undefined) elementToSelect = { blockId: request["blockId"], path };
        updateSource(change.step !== undefined);
        if (typeof change.step === "number") showMessage(t("This element now appears on a click. “Present” shows it."), "success");
        return;
      }
    }

    if (request["type"] === "pmaker:block-ai") {
      const blockId = request["blockId"];
      if (
        request["slideId"] === session.selectedSlideId &&
        request["revision"] === previewRevision &&
        typeof blockId === "string" && blockId &&
        !presentationMode
      ) {
        blockAiDialog.open(session.selectedSlideId!, [blockId]);
      }
      return;
    }

    const elementIndex = request["elementIndex"];
    const editedHtml = request["html"];

    if (
      request["type"] !== "pmaker:inline-text-edit" ||
      request["slideId"] !== session.selectedSlideId ||
      request["revision"] !== previewRevision ||
      typeof elementIndex !== "number" ||
      !Number.isInteger(elementIndex) ||
      typeof editedHtml !== "string"
    ) {
      return;
    }

    const updatedSource = applyPreviewTextEdit(editor.value, elementIndex, editedHtml);
    if (updatedSource === undefined || updatedSource === editor.value) return;
    const shift = textIndexShift(editor.value, updatedSource, elementIndex);
    if (shift.delta) previewFrame.contentWindow?.postMessage({ type: "pmaker:text-shift", ...shift }, "*");

    editor.value = updatedSource;
    // The iframe already contains the committed text. Avoid reloading it so
    // the user can continue editing other text elements in the same preview.
    updateSource(false);
  }

  function updatePreviewScale(): void {
    const slideWidth = session?.document.manifest.slideSize.width ?? 1280;
    const slideHeight = session?.document.manifest.slideSize.height ?? 720;
    previewStage.style.aspectRatio = `${slideWidth} / ${slideHeight}`;
    previewStage.style.setProperty("--slide-aspect-ratio", String(slideWidth / slideHeight));

    const availableWidth = previewStage.clientWidth;
    const availableHeight = previewStage.clientHeight;
    if (availableWidth <= 0 || availableHeight <= 0) return;

    const scale = Math.min(availableWidth / slideWidth, availableHeight / slideHeight);
    previewFrame.contentWindow?.postMessage({ type: "pmaker:ui-scale", scale }, "*");
    previewFrame.style.transform = `scale(${scale})`;
    previewFrame.style.width = `${slideWidth}px`;
    previewFrame.style.height = `${slideHeight}px`;
    presentationOverlayLayer.style.transform = `scale(${scale})`;
    presentationOverlayLayer.style.width = `${slideWidth}px`;
    presentationOverlayLayer.style.height = `${slideHeight}px`;
    annotateLayer.style.transform = `scale(${scale})`;
    annotateLayer.style.width = `${slideWidth}px`;
    annotateLayer.style.height = `${slideHeight}px`;
  }

  function setBusy(busy: boolean): void {
    applicationBusy = busy;
    aiPromptButton.disabled = busy || !session?.selectedSlideId;
    newButton.disabled = busy || !support.supported;
    welcomeNewButton.disabled = busy || !support.supported;
    welcomeBlankButton.disabled = busy || !support.supported;
    welcomeCreateButton.disabled = busy || !support.supported;
    creationButton.disabled = busy || !session;
    styleButton.disabled = busy || !session;
    openButton.disabled = busy || !support.supported;
    welcomeOpenButton.disabled = busy || !support.supported;
    saveButton.disabled = busy || !session || !support.supported;
    exportButton.disabled = busy || !session || !support.supported;
    toggleCodeViewButton.disabled = busy || !session;
    presentButton.disabled = busy || !session?.selectedSlideId;
    overlaysButton.disabled = busy || !session;
    if (busy) documentStatus.textContent = t("Working…");
    else refreshDocumentStatus();
  }

  function clearMessage(): void {
    if (messageTimer !== undefined) window.clearTimeout(messageTimer);
    message.hidden = true;
    message.textContent = "";
    message.className = "message";
  }

  function showMessage(text: string, kind: "success" | "error"): void {
    clearMessage();
    message.textContent = text;
    message.className = `message message-${kind}`;
    message.hidden = false;
    messageTimer = window.setTimeout(clearMessage, kind === "error" ? 8000 : 3200);
  }

  function showError(error: unknown): void {
    const raw = error instanceof Error ? error.message : String(error);
    // Core errors are written in English; known ones are translated, and
    // technical format errors get a translated explanation in front.
    const description = raw in messages ? t(raw as MessageKey) : raw;
    showMessage(
      error instanceof DeckFormatError && !(raw in messages)
        ? `${t("This file is not a valid PMaker presentation.")} ${description}`
        : description,
      "error"
    );
  }

  function findSlide(manifest: DeckManifest, slideId: string): SlideReference | undefined {
    return manifest.chapters.flatMap((chapter) => chapter.slides)
      .find((slide) => slide.id === slideId);
  }

  titleDisplay.addEventListener("dblclick", beginDeckRename);
  titleDisplay.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    beginDeckRename();
  });
  titleInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finishDeckRename(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finishDeckRename(false);
    }
  });
  titleInput.addEventListener("blur", () => finishDeckRename(true));


  newButton.addEventListener("click", () => startBlankPresentation(newButton));
  welcomeBlankButton.addEventListener("click", () => startBlankPresentation(welcomeBlankButton));
  welcomeCreateButton.addEventListener("click", () => startBlankPresentation(welcomeCreateButton, () => creationDialog.open("structure", creationButton)));
  creationButton.addEventListener("click", () => creationDialog.open(undefined, creationButton));
  styleButton.addEventListener("click", () => styleDialog.open(styleButton));
  welcomeNewButton.addEventListener("click", createTutorial);
  openButton.addEventListener("click", () => void openDocument());
  welcomeOpenButton.addEventListener("click", () => void openDocument());
  saveButton.addEventListener("click", () => void saveDocument());
  exportButton.addEventListener("click", () => void exportCopy());
  exportHtmlButton.addEventListener("click", openHtmlExport);
  undoButton.addEventListener("click", () => applyHistory("undo"));
  redoButton.addEventListener("click", () => applyHistory("redo"));
  draftRestoreButton.addEventListener("click", restoreDraft);
  draftDiscardButton.addEventListener("click", () => {
    if (window.confirm(t("Delete this unsaved draft for good?"))) forgetDraft();
  });
  void loadDraft().then((draft) => {
    pendingDraft = draft;
    renderDraftRecovery();
  }).catch(() => {
    // No recovery when IndexedDB is unavailable.
  });


  editor.addEventListener("input", () => {
    updateSource(true, `typing:${session?.selectedSlideId ?? ""}`);
    editorVerticalScrollbar.refresh();
    editorHorizontalScrollbar.refresh();
  });
  window.addEventListener("message", handlePreviewMessage);
  previewFrame.addEventListener("load", () => {
    if (previewStateTimer !== undefined) window.clearTimeout(previewStateTimer);
    previewFrame.contentWindow?.postMessage({ slideui: "queryState" }, "*");
    sendSlideVideos();
    updatePreviewScale();
    if (!presentationMode) {
      // What was just added may belong to the last step.
      if (editorTool === "annotate" || elementToSelect) pendingPreviewBuild = "end";
      sendEditorTool(elementToSelect);
      elementToSelect = undefined;
    }
    if (presentationMode) {
      previewFrame.contentWindow?.postMessage({
        type: "pmaker:set-presentation-mode",
        enabled: true
      }, "*");
    }
    if (overlayEditing) {
      previewFrame.contentWindow?.postMessage({
        type: "pmaker:set-overlay-edit-mode",
        enabled: true
      }, "*");
    }
    sendPresentationLayoutConstraints();
    previewStateTimer = window.setTimeout(() => {
      if (previewStateReady) return;
      previewStateReady = true;
      previewBuild = 1;
      previewTotalBuilds = 1;
      pendingPreviewBuild = undefined;
      updatePreviewNavigation();
    }, 450);
  });

  window.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key === "Escape" && overlayEditing) {
      event.preventDefault();
      setOverlayEditing(false);
      return;
    }
    if (event.key === "Escape" && presentationMode) {
      event.preventDefault();
      exitPresentationMode();
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (!session || overlayEditing) return;

    const target = event.target;
    if (
      target instanceof Element &&
      target.closest("dialog, input, textarea, select, [contenteditable='true'], .html-editor, .studio-sidebar")
    ) {
      return;
    }

    const previewHasFocus = target === document.body ||
      target === document.documentElement ||
      target === previewFrame ||
      (target instanceof Element && target.closest(".preview-panel"));
    if (!previewHasFocus) return;

    event.preventDefault();
    navigatePreview(event.key === "ArrowRight" ? "next" : "previous");
  });

  editor.addEventListener("click", updateCursorPosition);
  editor.addEventListener("keyup", updateCursorPosition);
  editor.addEventListener("scroll", () => {
    editorGutter.style.transform = `translateY(-${editor.scrollTop}px)`;
  });

  editor.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key !== "Tab") return;

    event.preventDefault();
    const start = editor.selectionStart;
    const end = editor.selectionEnd;

    if (event.shiftKey) {
      const lineStart = editor.value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
      if (editor.value.slice(lineStart, lineStart + 2) === "  ") {
        editor.setRangeText("", lineStart, lineStart + 2, "preserve");
        editor.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }

    editor.setRangeText("  ", start, end, "end");
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  });

  window.addEventListener("keydown", (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void saveDocument();
      return;
    }
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || event.altKey || (key !== "z" && key !== "y")) return;
    const target = event.target;
    // Text fields keep their own native undo (the HTML editor included).
    if (target instanceof Element && target.closest("input, textarea, select, [contenteditable='true']")) return;
    if (!session || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    applyHistory(key === "y" || event.shiftKey ? "redo" : "undo");
  });

  /** Re-renders every text that is computed in code (static markup is handled by applyTranslations). */
  function refreshLocalizedUi(): void {
    applyTranslations(appShell);
    renderBrowserWarning();
    renderOverlayPositionHint();
    setPreviewOnly(workspace.classList.contains("preview-only"));
    refreshDocumentStatus();
    updatePreviewNavigation();
    renderDraftRecovery();
    renderAiConnection();
    renderAiJob();
    if (session) {
      pageTitleUpdate();
      if (session.selectedSlideId) updateCursorPosition();
      else cursorPosition.textContent = t("Ln {line}, Col {column}", { line: 1, column: 1 });
      renderExplorer();
      if (!presentationSettingsSidebar.hidden && !overlayEditing) openOverlaysSidebar();
    } else {
      cursorPosition.textContent = t("Ln {line}, Col {column}", { line: 1, column: 1 });
    }
  }

  onLanguageChange(refreshLocalizedUi);
  refreshLocalizedUi();

  window.addEventListener("beforeunload", (event: BeforeUnloadEvent) => {
    if (!session?.dirty) return;
    if (draftTimer !== undefined) void writeDraft();
    event.preventDefault();
    event.returnValue = "";
  });
}

function clampUnit(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function readDocumentOverlayPalette(document: PmakerDocument): DocumentOverlayPalette {
  if (hasDeckTheme(document)) {
    const palette = readDeckTheme(document).palette;
    return {
      background: palette.background, foreground: palette.text, surface: palette.surface,
      accent: palette.accent, accent2: palette.accent2, accent3: palette.muted
    };
  }
  const fallback: DocumentOverlayPalette = {
    background: "#F8F7F4", foreground: "#16202E", surface: "#FFFFFF",
    accent: "#1E3A8A", accent2: "#D9534F", accent3: "#D97706"
  };
  const path = document.manifest.theme;
  const file = path ? document.files.find((entry) => entry.path === path) : undefined;
  if (!file) return fallback;
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(file.data));
    if (typeof value !== "object" || value === null || Array.isArray(value)) return fallback;
    const record = value as Record<string, unknown>;
    const color = (key: string, defaultValue: string): string => {
      const candidate = record[key];
      return typeof candidate === "string" && /^#[0-9a-fA-F]{6}$/.test(candidate)
        ? candidate
        : defaultValue;
    };
    return {
      background: color("bg", fallback.background),
      foreground: color("fg", fallback.foreground),
      surface: color("card", fallback.surface),
      accent: color("accent", fallback.accent),
      accent2: color("accent2", fallback.accent2),
      accent3: color("accent3", fallback.accent3)
    };
  } catch {
    return fallback;
  }
}

function snapToAnchor(value: number, anchors: number[], threshold: number): number {
  const match = anchors.find((anchor) => Math.abs(anchor - value) <= threshold);
  return match ?? value;
}

function sanitizeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

function formatDuration(durationMs: number): string {
  return durationMs < 1 ? "<1 ms" : `${durationMs.toFixed(durationMs < 10 ? 1 : 0)} ms`;
}

function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

function requireElement<T extends HTMLElement>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing application element: ${selector}.`);
  return element;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

