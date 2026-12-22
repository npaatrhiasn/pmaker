import type { DeckRules } from "../../core/model/deck-theme";
import type { PmakerDocument } from "../../core/model/pmaker-document";
import type { DeckTheme } from "../../core/model/deck-theme";
import type { AiGenerator } from "../../core/ports/ai-generator";
import type { AiPromptContext } from "../ai-prompt/prompt-builder";

/** Context given to a background AI task by the application. */
export interface AiTaskContext {
  generator: AiGenerator;
  signal: AbortSignal;
  /** Changes the text of the progress chip. */
  setLabel(label: string): void;
  /** Runs one prompt; the characters received are counted on the chip. */
  ask(system: string, user: string): Promise<string>;
}

/** What the 3-step creation needs from the application. */
export interface CreationHost {
  document(): PmakerDocument | undefined;
  /** Presentation language (manifest), or the interface language. */
  presentationLanguage(): string;
  /** Label of the connected AI, undefined when nothing is connected. */
  connectedLabel(): string | undefined;
  /** True while a background AI task runs. */
  aiBusy(): boolean;
  onAiBusyChange(listener: () => void): () => void;
  runAiTask(label: string, task: (context: AiTaskContext) => Promise<void>): Promise<boolean>;
  promptContext(slideId: string, html?: string): AiPromptContext | undefined;
  /** The document changed: records an undo step, refreshes the explorer and the open slide. */
  changed(change: { structure?: boolean; slideIds?: string[]; coalesceKey?: string }): void;
  selectSlide(slideId: string): void;
  /** Applies a graphic style to the whole presentation (one undo step). */
  applyStyle(theme: DeckTheme): void;
  /** Opens the complete Style window; the creation window refreshes when it closes. */
  openStyleDialog(opener: HTMLElement): void;
  showMessage(text: string, kind: "success" | "error"): void;
  /** Presentation rules (theme.json). */
  rules(): DeckRules | undefined;
  setRules(rules: DeckRules | undefined): void;
}
