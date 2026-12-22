import { createDefaultTheme, type DeckRules, type DeckTheme } from "../../core/model/deck-theme";
import { applyTranslations, i18nAttr, i18nText } from "../../i18n/i18n";
import { bindRulesForm, readRules, rulesFormHtml } from "../deck-style/rules-form";
import { bindStylePicker, stylePickerHtml } from "../deck-style/style-picker";

/** Good starting values for the presentation rules; all can be changed or cleared. */
export const QUICK_START_RULES: DeckRules = { titleSize: 44, subtitleSize: 26, bodySize: 20 };

/**
 * Quick start of a blank presentation: title, graphic style, palette and the
 * presentation rules, prefilled with good values. Everything can be changed
 * later (Style), so starting stays one click on "Create".
 */
export function openNewPresentationDialog(
  host: HTMLElement,
  onCreate: (title: string, theme: DeckTheme) => void,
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
      <p class="dialog-description" ${i18nText("Everything is already set to good values: change what you like, or create right away. All of it stays editable in Style.")}></p>
      <label class="new-presentation-field" for="new-presentation-name">
        <span ${i18nText("Presentation title")}></span>
        <input id="new-presentation-name" class="dialog-name-input" type="text" maxlength="120" autocomplete="off" ${i18nAttr("placeholder", "Untitled presentation")}>
      </label>
      <section class="quick-start-section">
        <h3 ${i18nText("Style and colours")}></h3>
        <div class="quick-start-style"></div>
      </section>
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
  const styleBox = dialog.querySelector<HTMLElement>(".quick-start-style")!;
  const rulesBox = dialog.querySelector<HTMLElement>(".quick-start-rules")!;
  let theme: DeckTheme = { ...createDefaultTheme(), rules: { ...QUICK_START_RULES } };
  let created = false;

  const renderStyle = (): void => {
    styleBox.innerHTML = stylePickerHtml(theme);
    bindStylePicker(styleBox, theme, (next) => {
      theme = next;
      renderStyle();
    });
  };
  renderStyle();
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
    if (created) onCreate(input.value.trim(), { ...theme, rules: readRules(rulesBox) });
    else returnFocus?.focus({ preventScroll: true });
  });

  applyTranslations(dialog);
  host.append(dialog);
  dialog.showModal();
  input.focus();
}
