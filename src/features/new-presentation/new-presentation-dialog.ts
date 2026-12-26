import { createDefaultTheme, type DeckTheme } from "../../core/model/deck-theme";
import { applyTranslations, getLanguage, i18nAttr, i18nText, SUPPORTED_LANGUAGES } from "../../i18n/i18n";
import { bindRulesForm, readRules, rulesFormHtml } from "../deck-style/rules-form";

/** Languages offered for the slides, beyond the interface languages. */
const MORE_SLIDE_LANGUAGES: ReadonlyArray<{ id: string; label: string }> = [
  { id: "es", label: "Español" },
  { id: "de", label: "Deutsch" },
  { id: "pt", label: "Português" },
  { id: "zh", label: "中文" }
];

/**
 * Quick start of a blank presentation: title, language of the slides and the
 * presentation rules, prefilled with good values. The graphic style is chosen
 * at the design step (or any time in Style), so starting stays one click on "Create".
 */
export function openNewPresentationDialog(
  host: HTMLElement,
  onCreate: (title: string, theme: DeckTheme, language: string) => void,
  returnFocus?: HTMLElement
): void {
  host.querySelector("dialog.new-presentation-dialog")?.remove();

  const dialog = document.createElement("dialog");
  dialog.className = "presenter-dialog new-presentation-dialog quick-start-dialog";
  dialog.setAttribute("aria-labelledby", "new-presentation-title");
  dialog.innerHTML = `
    <form method="dialog" class="presenter-dialog-form">
      <header class="dialog-header">
        <div>
          <div class="eyebrow" ${i18nText("QUICK START")}></div>
          <h2 id="new-presentation-title" ${i18nText("New presentation")}></h2>
        </div>
        <button type="button" class="dialog-close" ${i18nAttr("aria-label", "Close")}>×</button>
      </header>
      <p class="dialog-description" ${i18nText("Everything is already set to good values: change what you like, or create right away. You choose the graphic style at the design step.")}></p>
      <label class="new-presentation-field" for="new-presentation-name">
        <span ${i18nText("Presentation title")}></span>
        <input id="new-presentation-name" class="dialog-name-input" type="text" maxlength="120" autocomplete="off" ${i18nAttr("placeholder", "Untitled presentation")}>
      </label>
      <label class="new-presentation-field" for="new-presentation-language">
        <span ${i18nText("Language of the slides")}></span>
        <select id="new-presentation-language" class="app-settings-select">
          ${[...SUPPORTED_LANGUAGES, ...MORE_SLIDE_LANGUAGES].map((language) => `<option value="${language.id}">${language.label}</option>`).join("")}
        </select>
      </label>
      <section class="quick-start-section">
        <h3 ${i18nText("Presentation rules")}></h3>
        <div class="quick-start-rules">${rulesFormHtml()}</div>
      </section>
      <footer class="dialog-actions">
        <button type="button" class="button button-secondary dialog-cancel" ${i18nText("Cancel")}></button>
        <button type="submit" class="button button-primary" value="create" ${i18nText("Create presentation")}></button>
      </footer>
    </form>
  `;

  const form = dialog.querySelector<HTMLFormElement>("form")!;
  const input = dialog.querySelector<HTMLInputElement>("#new-presentation-name")!;
  const languageSelect = dialog.querySelector<HTMLSelectElement>("#new-presentation-language")!;
  languageSelect.value = getLanguage();
  const rulesBox = dialog.querySelector<HTMLElement>(".quick-start-rules")!;
  // Rules start on Auto: the graphic style decides until the person sets a value.
  const theme: DeckTheme = createDefaultTheme();
  let created = false;

  bindRulesForm(rulesBox, theme.rules, () => undefined);

  form.addEventListener("submit", () => {
    created = true;
  });
  dialog.querySelector<HTMLButtonElement>(".dialog-close")!
    .addEventListener("click", () => dialog.close());
  dialog.querySelector<HTMLButtonElement>(".dialog-cancel")!
    .addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (created) onCreate(input.value.trim(), { ...theme, rules: readRules(rulesBox) }, languageSelect.value);
    else returnFocus?.focus({ preventScroll: true });
  });

  applyTranslations(dialog);
  host.append(dialog);
  dialog.showModal();
  input.focus();
}
