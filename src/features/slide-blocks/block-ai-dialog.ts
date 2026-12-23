import { applyTranslations, i18nAttr, i18nText, t } from "../../i18n/i18n";

/** A request already written, still editable: its prompt is copied as soon as the dialog opens. */
export interface ReadyRequest {
  instruction: string;
}

export interface BlockAiDialogHost {
  connectedLabel(): string | undefined;
  /** Prompt asking the AI for the whole changed blocks. */
  buildPrompt(slideId: string, blockIds: string[], instruction: string): string;
  /** Sends the request to Claude in the background and applies the answer. */
  ask(slideId: string, blockIds: string[], instruction: string): void;
  /** Applies an answer pasted from another AI. Throws a readable error. */
  applyAnswer(slideId: string, blockIds: string[], answer: string): void;
}

export interface BlockAiDialogHandle {
  open(slideId: string, blockIds: string[], ready?: ReadyRequest): void;
}

/** Small window to change one block of a slide, or several, with the AI. */
export function mountBlockAiDialog(appHost: HTMLElement, host: BlockAiDialogHost): BlockAiDialogHandle {
  const dialog = document.createElement("dialog");
  dialog.className = "presenter-dialog block-ai-dialog";
  dialog.setAttribute("aria-labelledby", "block-ai-title");
  dialog.innerHTML = `
    <div class="block-ai-form">
      <header class="dialog-header">
        <div>
          <div class="eyebrow" ${i18nText("SLIDE BLOCK")}></div>
          <h2 id="block-ai-title"></h2>
        </div>
        <button type="button" class="dialog-close" ${i18nAttr("aria-label", "Close")}>×</button>
      </header>
      <p class="block-ai-intro"></p>
      <textarea class="block-ai-instruction" rows="4" ${i18nAttr("placeholder", "What should change? e.g. make it a 3-column comparison, shorten the text, add an icon…")}></textarea>
      <div class="block-ai-paste" hidden>
        <textarea rows="5" ${i18nAttr("placeholder", "Paste the AI's answer here…")}></textarea>
        <button type="button" class="button button-primary block-ai-apply" ${i18nText("Apply the answer")}></button>
      </div>
      <p class="creation-status block-ai-status" role="status" aria-live="polite"></p>
      <footer class="dialog-actions">
        <button type="button" class="button button-secondary block-ai-copy" ${i18nText("Copy the prompt")}></button>
        <button type="button" class="button button-secondary block-ai-paste-toggle" ${i18nText("Paste the answer")}></button>
        <button type="button" class="button button-primary block-ai-ask"></button>
      </footer>
    </div>
  `;
  appHost.append(dialog);

  const title = dialog.querySelector<HTMLElement>("#block-ai-title")!;
  const intro = dialog.querySelector<HTMLElement>(".block-ai-intro")!;
  const instruction = dialog.querySelector<HTMLTextAreaElement>(".block-ai-instruction")!;
  const pasteBox = dialog.querySelector<HTMLElement>(".block-ai-paste")!;
  const pasteArea = pasteBox.querySelector<HTMLTextAreaElement>("textarea")!;
  const status = dialog.querySelector<HTMLElement>(".block-ai-status")!;
  const askButton = dialog.querySelector<HTMLButtonElement>(".block-ai-ask")!;
  let target: { slideId: string; blockIds: string[] } | undefined;

  function setStatus(text: string, kind: "info" | "error" | "success" = "info"): void {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  function requireInstruction(): string | undefined {
    const value = instruction.value.trim();
    if (!value) {
      setStatus(t("Describe the change first."), "error");
      instruction.focus();
      return undefined;
    }
    return value;
  }

  dialog.querySelector(".dialog-close")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".block-ai-paste-toggle")!.addEventListener("click", () => {
    pasteBox.hidden = !pasteBox.hidden;
    if (!pasteBox.hidden) pasteArea.focus();
  });
  async function copyPrompt(): Promise<void> {
    const value = requireInstruction();
    if (!value || !target) return;
    try {
      await navigator.clipboard.writeText(host.buildPrompt(target.slideId, target.blockIds, value));
      pasteBox.hidden = false;
      pasteArea.focus();
      setStatus(t("Prompt copied. Paste it in your AI, then paste its answer here: PMaker applies it at once."), "success");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error), "error");
    }
  }
  dialog.querySelector(".block-ai-copy")!.addEventListener("click", () => void copyPrompt());
  dialog.querySelector(".block-ai-apply")!.addEventListener("click", applyPasted);
  // Pasting the answer is enough: it is applied, or the reason why it cannot be is shown.
  pasteArea.addEventListener("paste", () => {
    pasteArea.value = "";
    window.setTimeout(applyPasted);
  });
  function applyPasted(): void {
    if (!target) return;
    try {
      host.applyAnswer(target.slideId, target.blockIds, pasteArea.value);
      pasteArea.value = "";
      dialog.close();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error), "error");
    }
  }
  askButton.addEventListener("click", () => {
    const value = requireInstruction();
    if (!value || !target) return;
    host.ask(target.slideId, target.blockIds, value);
    dialog.close();
  });

  return {
    open(slideId, blockIds, ready) {
      const changed = !target || target.slideId !== slideId || target.blockIds.join() !== blockIds.join();
      target = { slideId, blockIds };
      applyTranslations(dialog);
      title.textContent = ready ? t("Harmonise the changes") : t("Change the block “{block}”", { block: blockIds.join(", ") });
      intro.textContent = ready
        ? t("The AI changes only the blocks you modified. The rest of the slide stays as it is, and PMaker checks it.")
        : t("The AI changes this block only. The rest of the slide stays as it is, and PMaker checks it.");
      askButton.textContent = ready ? t("Harmonise with the AI") : t("Change with the AI");
      askButton.hidden = !host.connectedLabel();
      if (changed) {
        instruction.value = "";
        pasteArea.value = "";
        pasteBox.hidden = true;
      }
      if (ready) instruction.value = ready.instruction;
      setStatus("");
      if (!dialog.open) dialog.showModal();
      if (ready) void copyPrompt();
      else instruction.focus();
    }
  };
}
