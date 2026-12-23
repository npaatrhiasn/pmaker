import { applyTranslations, i18nAttr, i18nText, t } from "../../i18n/i18n";

export interface NewBlockDialogHost {
  connectedLabel(): string | undefined;
  /** Prompt asking an AI for the block alone. */
  buildPrompt(slideId: string, description: string): string;
  /** Asks Claude in the background and inserts the block. */
  ask(slideId: string, description: string): void;
  /** Inserts the block of a pasted answer. Throws a readable error. */
  applyAnswer(slideId: string, answer: string): void;
  /** Inserts a plain card, without AI. */
  addSimple(slideId: string, text: string): void;
}

/** Window to add a block to the current slide from a description. */
export function mountNewBlockDialog(appHost: HTMLElement, host: NewBlockDialogHost): { open(slideId: string): void } {
  const dialog = document.createElement("dialog");
  dialog.className = "presenter-dialog block-ai-dialog new-block-dialog";
  dialog.setAttribute("aria-labelledby", "new-block-title");
  dialog.innerHTML = `
    <div class="block-ai-form">
      <header class="dialog-header">
        <div>
          <div class="eyebrow" ${i18nText("SLIDE BLOCK")}></div>
          <h2 id="new-block-title" ${i18nText("Add a block to this slide")}></h2>
        </div>
        <button type="button" class="dialog-close" ${i18nAttr("aria-label", "Close")}>×</button>
      </header>
      <p class="block-ai-intro" ${i18nText("Describe the block: the AI creates it in the deck style, on this slide only. You can then move it, resize it and edit its text.")}></p>
      <textarea class="new-block-description" rows="4" ${i18nAttr("aria-label", "Description of the block")} ${i18nAttr("placeholder", "e.g. a small card on the right with the pilot dates, a red “New” badge, a quote from a student…")}></textarea>
      <div class="block-ai-paste" hidden>
        <textarea rows="5" ${i18nAttr("placeholder", "Paste the AI's answer here…")}></textarea>
        <button type="button" class="button button-primary new-block-apply" ${i18nText("Add to the slide")}></button>
      </div>
      <p class="creation-status new-block-status" role="status" aria-live="polite"></p>
      <footer class="dialog-actions">
        <button type="button" class="button button-secondary new-block-simple" ${i18nText("Simple text card")} ${i18nAttr("title", "Without AI: a card with a title and a text to fill in")}></button>
        <button type="button" class="button button-secondary new-block-copy" ${i18nText("Copy the prompt")}></button>
        <button type="button" class="button button-primary new-block-ask" ${i18nText("Create with the AI")}></button>
      </footer>
    </div>
  `;
  appHost.append(dialog);

  const description = dialog.querySelector<HTMLTextAreaElement>(".new-block-description")!;
  const pasteBox = dialog.querySelector<HTMLElement>(".block-ai-paste")!;
  const pasteArea = pasteBox.querySelector("textarea")!;
  const status = dialog.querySelector<HTMLElement>(".new-block-status")!;
  const askButton = dialog.querySelector<HTMLButtonElement>(".new-block-ask")!;
  let slideId = "";

  function setStatus(text: string, kind: "info" | "error" | "success" = "info"): void {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  function requireDescription(): string | undefined {
    const value = description.value.trim();
    if (value) return value;
    setStatus(t("Describe the block first."), "error");
    description.focus();
    return undefined;
  }

  /** Runs an action that ends the window, or shows why it failed. */
  function finish(action: () => void): void {
    try {
      action();
      description.value = "";
      pasteArea.value = "";
      dialog.close();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error), "error");
    }
  }

  dialog.querySelector(".dialog-close")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".new-block-copy")!.addEventListener("click", async () => {
    const value = requireDescription();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(host.buildPrompt(slideId, value));
      pasteBox.hidden = false;
      pasteArea.focus();
      setStatus(t("Prompt copied. Paste the AI's answer below."), "success");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error), "error");
    }
  });
  dialog.querySelector(".new-block-apply")!.addEventListener("click", () => finish(() => host.applyAnswer(slideId, pasteArea.value)));
  dialog.querySelector(".new-block-simple")!.addEventListener("click", () => finish(() => host.addSimple(slideId, description.value.trim())));
  askButton.addEventListener("click", () => {
    const value = requireDescription();
    if (value) finish(() => host.ask(slideId, value));
  });

  return {
    open(target) {
      if (target !== slideId) {
        description.value = "";
        pasteArea.value = "";
      }
      slideId = target;
      applyTranslations(dialog);
      askButton.hidden = !host.connectedLabel();
      pasteBox.hidden = !pasteArea.value;
      setStatus("");
      if (!dialog.open) dialog.showModal();
      description.focus();
    }
  };
}
