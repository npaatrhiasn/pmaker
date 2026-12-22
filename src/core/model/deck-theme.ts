import { sanitizeCustomStyle, type CustomGraphicStyle } from "./custom-style";
import type { PmakerDocument } from "./pmaker-document";

/**
 * Global style of a presentation, in two independent parts: the graphic
 * style (shapes, radii, shadows, type, effects) and the colour palette.
 * Stored in the archive as theme.json; every slide and general overlay
 * follows it through CSS variables and the component catalog.
 */
export const DECK_THEME_FILE = "theme.json";

export type BuiltInStyleId = "minimalist" | "glassmorphism" | "swiss" | "neumorphism" | "brutalism";
/** "custom": a style created by the user or the AI, held in `custom`. */
export type GraphicStyleId = BuiltInStyleId | "custom";

export const GRAPHIC_STYLE_IDS: readonly BuiltInStyleId[] = ["minimalist", "glassmorphism", "swiss", "neumorphism", "brutalism"];

export interface DeckPalette {
  /** Preset id, or "custom". */
  id: string;
  background: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  accent2: string;
}

export interface DeckTheme {
  version: 1;
  graphicStyle: GraphicStyleId;
  custom?: CustomGraphicStyle;
  palette: DeckPalette;
  /** Styles created by the user or the AI, kept so they can be chosen again. */
  savedStyles?: SavedStyle[];
  /** Rules for the whole presentation, set by the user (sizes, fonts, free rules). */
  rules?: DeckRules;
}

/**
 * Presentation-wide rules. Sizes are in slide pixels (1280×720). Empty
 * values keep the graphic style's defaults. Every slide follows them
 * through the theme CSS, and the AI receives them as mandatory rules.
 */
export interface DeckRules {
  titleSize?: number;
  subtitleSize?: number;
  bodySize?: number;
  headingFont?: string;
  bodyFont?: string;
  /** Free rules for the AI, one per line (e.g. "one idea per slide"). */
  notes?: string;
}

/** Fonts offered in the rules (system fonts: they work offline, in the exported file too). */
export const RULE_FONTS: ReadonlyArray<{ label: string; stack: string }> = [
  { label: "Inter / Segoe UI", stack: 'Inter, "Segoe UI", system-ui, sans-serif' },
  { label: "Arial", stack: "Arial, Helvetica, sans-serif" },
  { label: "Verdana", stack: "Verdana, Geneva, sans-serif" },
  { label: "Trebuchet MS", stack: '"Trebuchet MS", "Segoe UI", sans-serif' },
  { label: "Calibri", stack: 'Calibri, Carlito, "Segoe UI", sans-serif' },
  { label: "Georgia", stack: 'Georgia, "Times New Roman", serif' },
  { label: "Garamond", stack: 'Garamond, "EB Garamond", Georgia, serif' },
  { label: "Times New Roman", stack: '"Times New Roman", Times, serif' },
  { label: "Arial Black", stack: '"Arial Black", "Helvetica Neue", Arial, sans-serif' },
  { label: "Consolas", stack: 'Consolas, "Cascadia Mono", Menlo, monospace' }
];

export function sanitizeRules(value: unknown): DeckRules | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const rules: DeckRules = {};
  const size = (raw: unknown, min: number, max: number) => {
    const number = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(number) && number >= min && number <= max ? Math.round(number) : undefined;
  };
  const font = (raw: unknown) => typeof raw === "string" && raw.trim() && !/[;{}<>]/.test(raw) ? raw.trim().slice(0, 160) : undefined;
  const titleSize = size(record.titleSize, 16, 160);
  const subtitleSize = size(record.subtitleSize, 10, 120);
  const bodySize = size(record.bodySize, 10, 80);
  const headingFont = font(record.headingFont);
  const bodyFont = font(record.bodyFont);
  const notes = typeof record.notes === "string" && record.notes.trim() ? record.notes.trim().slice(0, 2000) : undefined;
  if (titleSize) rules.titleSize = titleSize;
  if (subtitleSize) rules.subtitleSize = subtitleSize;
  if (bodySize) rules.bodySize = bodySize;
  if (headingFont) rules.headingFont = headingFont;
  if (bodyFont) rules.bodyFont = bodyFont;
  if (notes) rules.notes = notes;
  return Object.keys(rules).length ? rules : undefined;
}

export interface SavedStyle {
  name: string;
  graphicStyle: GraphicStyleId;
  custom?: CustomGraphicStyle;
  palette: DeckPalette;
}

export const MAX_SAVED_STYLES = 24;

/** Adds a style at the front of the list (no duplicate colours/style), newest first. */
export function rememberStyle(list: SavedStyle[], style: SavedStyle): SavedStyle[] {
  const key = (entry: SavedStyle) => entry.graphicStyle + (entry.custom?.css ?? "") + (entry.custom?.name ?? "") + JSON.stringify({ ...entry.palette, id: "" });
  return [style, ...list.filter((entry) => key(entry) !== key(style))].slice(0, MAX_SAVED_STYLES);
}

export const PALETTE_PRESETS: readonly DeckPalette[] = [
  { id: "paper", background: "#F7F7FB", surface: "#FFFFFF", text: "#242435", muted: "#6E7487", accent: "#263D85", accent2: "#E4474C" },
  { id: "forest", background: "#F3F6F1", surface: "#FFFFFF", text: "#1D2B22", muted: "#5E6E63", accent: "#1D7A55", accent2: "#E0A526" },
  { id: "night", background: "#0F1626", surface: "#18223A", text: "#EEF2FA", muted: "#9AA6BE", accent: "#6EA8FF", accent2: "#F7B84B" },
  { id: "sand", background: "#F6F1E7", surface: "#FFFBF3", text: "#2E261C", muted: "#7A6C5A", accent: "#B5532E", accent2: "#2F6F73" },
  { id: "ocean", background: "#EEF6FA", surface: "#FFFFFF", text: "#0F2A3A", muted: "#5B7383", accent: "#0B7FAB", accent2: "#F06C4E" },
  { id: "graphite", background: "#16171B", surface: "#22242A", text: "#F2F2F4", muted: "#A0A3AD", accent: "#C8F169", accent2: "#FF7A59" },
  { id: "berry", background: "#FBF4F7", surface: "#FFFFFF", text: "#2B1830", muted: "#7B6580", accent: "#8E2D74", accent2: "#F0A202" },
  { id: "mono", background: "#FFFFFF", surface: "#F2F2F2", text: "#111111", muted: "#666666", accent: "#111111", accent2: "#FF3B30" }
];

export function createDefaultTheme(): DeckTheme {
  return { version: 1, graphicStyle: "minimalist", palette: { ...PALETTE_PRESETS[0]! } };
}

export function readDeckTheme(document: PmakerDocument): DeckTheme {
  const file = document.files.find((entry) => entry.path === DECK_THEME_FILE);
  if (!file) return createDefaultTheme();
  try {
    return sanitizeTheme(JSON.parse(new TextDecoder().decode(file.data)));
  } catch {
    return createDefaultTheme();
  }
}

export function hasDeckTheme(document: PmakerDocument): boolean {
  return document.files.some((entry) => entry.path === DECK_THEME_FILE);
}

export function writeDeckTheme(document: PmakerDocument, theme: DeckTheme): void {
  const data = new TextEncoder().encode(JSON.stringify(sanitizeTheme(theme), null, 2));
  const existing = document.files.find((entry) => entry.path === DECK_THEME_FILE);
  if (existing) existing.data = data;
  else document.files.push({ path: DECK_THEME_FILE, data });
}

export function sanitizeTheme(value: unknown): DeckTheme {
  const theme = createDefaultTheme();
  if (!value || typeof value !== "object") return theme;
  const record = value as Record<string, unknown>;
  if (GRAPHIC_STYLE_IDS.includes(record.graphicStyle as BuiltInStyleId)) theme.graphicStyle = record.graphicStyle as BuiltInStyleId;
  const custom = record.graphicStyle === "custom" ? sanitizeCustomStyle(record.custom) : undefined;
  if (custom) {
    theme.graphicStyle = "custom";
    theme.custom = custom;
  }
  const palette = record.palette;
  if (palette && typeof palette === "object") {
    const raw = palette as Record<string, unknown>;
    for (const key of ["background", "surface", "text", "muted", "accent", "accent2"] as const) {
      const color = normalizeHex(raw[key]);
      if (color) theme.palette[key] = color;
    }
    theme.palette.id = typeof raw.id === "string" && raw.id ? raw.id : "custom";
  }
  if (Array.isArray(record.savedStyles)) {
    const saved: SavedStyle[] = [];
    for (const entry of record.savedStyles.slice(0, MAX_SAVED_STYLES)) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const parsed = sanitizeTheme({ graphicStyle: item.graphicStyle, custom: item.custom, palette: item.palette });
      const name = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 40) : "Style";
      saved.push({ name, graphicStyle: parsed.graphicStyle, ...(parsed.custom ? { custom: parsed.custom } : {}), palette: { ...parsed.palette, id: "custom" } });
    }
    if (saved.length) theme.savedStyles = saved;
  }
  const rules = sanitizeRules(record.rules);
  if (rules) theme.rules = rules;
  return theme;
}

export function normalizeHex(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return undefined;
  const hex = match[1]!.length === 3 ? match[1]!.split("").map((c) => c + c).join("") : match[1]!;
  return "#" + hex.toUpperCase();
}

/** WCAG contrast ratio between two hex colours (1 to 21). */
export function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const value = normalizeHex(hex) ?? "#000000";
    const channels = [1, 3, 5].map((index) => Number.parseInt(value.slice(index, index + 2), 16) / 255)
      .map((channel) => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
  };
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}

export interface ContrastWarning {
  pair: "text" | "muted" | "accent" | "surface-text";
  ratio: number;
  minimum: number;
}

/** Readability check of a palette (WCAG AA: 4.5 for text, 3 for large text and accents). */
export function checkPaletteContrast(palette: DeckPalette): ContrastWarning[] {
  const checks: Array<[ContrastWarning["pair"], string, string, number]> = [
    ["text", palette.text, palette.background, 4.5],
    ["surface-text", palette.text, palette.surface, 4.5],
    ["muted", palette.muted, palette.background, 3],
    ["accent", palette.accent, palette.background, 3]
  ];
  return checks
    .map(([pair, foreground, background, minimum]) => ({ pair, ratio: contrastRatio(foreground, background), minimum }))
    .filter((check) => check.ratio < check.minimum);
}

const PALETTE_ROLES = ["text", "surface", "accent", "accent2", "muted", "background"] as const;

/**
 * Makes the slide counter follow a palette change: every counter colour that
 * was one of the old palette's colours takes the same role in the new one.
 * The untouched default counter (white on dark grey) takes the new palette too.
 * Colours the user picked by hand stay as they are.
 */
export function restyleCounterColors(
  style: { textColor: string; backgroundColor: string; borderColor: string },
  previous: DeckPalette,
  next: DeckPalette
): void {
  const isDefault = style.textColor.toUpperCase() === "#FFFFFF" && style.backgroundColor.toUpperCase() === "#202020";
  if (isDefault) {
    style.textColor = next.text;
    style.backgroundColor = next.surface;
    style.borderColor = next.accent;
    return;
  }
  for (const key of ["textColor", "backgroundColor", "borderColor"] as const) {
    const role = PALETTE_ROLES.find((candidate) => previous[candidate].toUpperCase() === style[key].toUpperCase());
    if (role) style[key] = next[role];
  }
}
