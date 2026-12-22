import { RULE_FONTS, sanitizeRules, type DeckRules } from "../../core/model/deck-theme";
import { i18nAttr, i18nText, t } from "../../i18n/i18n";

/**
 * Form of the presentation rules (title / subtitle / text sizes, fonts and
 * free rules). Used in the Style window and in the 3-step creation window.
 */
export function rulesFormHtml(): string {
  const fontOptions = (empty: string) => `<option value="" ${i18nText(empty as "Graphic style font")}></option>` +
    RULE_FONTS.map((font) => `<option value="${escapeAttribute(font.stack)}">${font.label}</option>`).join("");
  return `
    <div class="rules-form">
      <label class="rules-field"><span ${i18nText("Title size")}></span><span class="rules-input"><input type="number" min="16" max="160" step="1" data-rule="titleSize" ${i18nAttr("placeholder", "Default")}><small>px</small></span></label>
      <label class="rules-field"><span ${i18nText("Subtitle size")}></span><span class="rules-input"><input type="number" min="10" max="120" step="1" data-rule="subtitleSize" ${i18nAttr("placeholder", "Default")}><small>px</small></span></label>
      <label class="rules-field"><span ${i18nText("Text size")}></span><span class="rules-input"><input type="number" min="10" max="80" step="1" data-rule="bodySize" ${i18nAttr("placeholder", "Default")}><small>px</small></span></label>
      <label class="rules-field"><span ${i18nText("Title font")}></span><select data-rule="headingFont">${fontOptions("Graphic style font")}</select></label>
      <label class="rules-field"><span ${i18nText("Text font")}></span><select data-rule="bodyFont">${fontOptions("Graphic style font")}</select></label>
      <label class="rules-field rules-notes"><span ${i18nText("Other rules for the AI (one per line)")}></span><textarea rows="2" data-rule="notes" ${i18nAttr("placeholder", "e.g. One idea per slide. Never more than 4 bullet points. Always cite the source of figures.")}></textarea></label>
    </div>`;
}

/** Fills the form and calls onChange with the sanitized rules on every edit. */
export function bindRulesForm(container: HTMLElement, rules: DeckRules | undefined, onChange: (rules: DeckRules | undefined) => void): void {
  const fields = Array.from(container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[data-rule]"));
  for (const field of fields) {
    const key = field.dataset.rule as keyof DeckRules;
    const value = rules?.[key];
    if (field instanceof HTMLSelectElement && typeof value === "string" && value && !Array.from(field.options).some((option) => option.value === value)) {
      // A font typed elsewhere (or by the AI): keep it selectable.
      field.add(new Option(value.split(",")[0]!.replaceAll('"', ""), value));
    }
    field.value = value === undefined ? "" : String(value);
    field.addEventListener("input", () => onChange(readRules(container)));
    field.addEventListener("change", () => onChange(readRules(container)));
  }
}

export function readRules(container: HTMLElement): DeckRules | undefined {
  const raw: Record<string, unknown> = {};
  container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[data-rule]").forEach((field) => {
    if (field.value.trim()) raw[field.dataset.rule!] = field.type === "number" ? Number(field.value) : field.value;
  });
  return sanitizeRules(raw);
}

/** One-line summary, e.g. "Titles 40 px · subtitles 32 px · Georgia". */
export function rulesSummary(rules: DeckRules | undefined): string {
  if (!rules) return t("Graphic style defaults");
  const parts: string[] = [];
  if (rules.titleSize) parts.push(t("titles {size} px", { size: rules.titleSize }));
  if (rules.subtitleSize) parts.push(t("subtitles {size} px", { size: rules.subtitleSize }));
  if (rules.bodySize) parts.push(t("text {size} px", { size: rules.bodySize }));
  const font = rules.headingFont ?? rules.bodyFont;
  if (font) parts.push(font.split(",")[0]!.replaceAll('"', ""));
  if (rules.notes) parts.push(t("{count} rule(s) for the AI", { count: rules.notes.split("\n").filter((line) => line.trim()).length }));
  return parts.join(" · ");
}

function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}
