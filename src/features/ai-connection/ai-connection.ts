import {
  ClaudeApiGenerator,
  DEFAULT_CLAUDE_MODEL,
  type ClaudeEffort
} from "../../adapters/ai/claude-api-generator";
import { ClaudeCodeLocalGenerator } from "../../adapters/ai/claude-code-local-generator";
import { COMPATIBLE_PROVIDERS, OpenAiCompatibleGenerator, relayAvailable, type CompatibleProvider } from "../../adapters/ai/openai-compatible-generator";
import type { AiGenerator } from "../../core/ports/ai-generator";

/** The Claude subscription goes through a bridge that only `npm run dev` starts: a published PMaker does not offer it. */
export const SUBSCRIPTION_AVAILABLE: boolean = import.meta.env.DEV;

export type AiConnectionMode = "off" | "subscription" | "api-key";
export type AiConnectionState = "off" | "checking" | "connected" | "error";

/** Who answers with an API key: Claude, or an OpenAI-compatible service. */
export type AiProvider = "anthropic" | CompatibleProvider;
export const AI_PROVIDERS: ReadonlyArray<AiProvider> = ["anthropic", "openai", "gemini", "deepseek", "xai"];

export function providerLabel(provider: AiProvider): string {
  return provider === "anthropic" ? "Claude (Anthropic)" : COMPATIBLE_PROVIDERS[provider].label;
}

/** Short name for the header pill. */
export function providerShortName(provider: AiProvider): string {
  return { anthropic: "Claude", openai: "ChatGPT", gemini: "Gemini", deepseek: "DeepSeek", xai: "Grok" }[provider];
}

export function providerModels(provider: AiProvider): string[] {
  return provider === "anthropic" ? CLAUDE_MODELS.map((model) => model.id) : COMPATIBLE_PROVIDERS[provider].models;
}

export interface AiConnectionSettings {
  mode: AiConnectionMode;
  /** Service used with an API key. */
  provider: AiProvider;
  model: string;
  effort: ClaudeEffort;
  claudePath: string;
  rememberKey: boolean;
}

const SETTINGS_KEY = "pmaker-ai-settings";
const apiKeyStorage = (provider: AiProvider): string => `pmaker-ai-key-${provider}`;

export const CLAUDE_MODELS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" }
];

const DEFAULT_SETTINGS: AiConnectionSettings = {
  mode: "off",
  provider: "anthropic",
  model: DEFAULT_CLAUDE_MODEL,
  effort: "medium",
  claudePath: "",
  rememberKey: false
};

/**
 * Holds how PMaker reaches Claude. Preferences live in localStorage; the API
 * key stays in memory for this tab only, unless the person asks to remember it.
 */
export class AiConnection {
  private settings: AiConnectionSettings;
  private readonly apiKeys = new Map<AiProvider, string>();
  private state: AiConnectionState = "off";
  private relay = false;
  private detail = "";
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.settings = readSettings();
    if (this.settings.rememberKey) {
      for (const provider of AI_PROVIDERS) {
        try {
          const key = localStorage.getItem(apiKeyStorage(provider));
          if (key) this.apiKeys.set(provider, key);
        } catch {
          // No stored key.
        }
      }
    }
  }

  getSettings(): AiConnectionSettings {
    return { ...this.settings };
  }

  hasApiKey(provider: AiProvider = this.settings.provider): boolean {
    return (this.apiKeys.get(provider) ?? "").length > 0;
  }

  private get apiKey(): string {
    return this.apiKeys.get(this.settings.provider) ?? "";
  }

  getState(): { state: AiConnectionState; detail: string; mode: AiConnectionMode } {
    return { state: this.state, detail: this.detail, mode: this.settings.mode };
  }

  isConnected(): boolean {
    return this.state === "connected";
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Saves new settings; `apiKey` undefined keeps the current key. */
  update(settings: AiConnectionSettings, apiKey?: string): void {
    this.settings = { ...settings };
    if (apiKey !== undefined) this.apiKeys.set(this.settings.provider, apiKey.trim());
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
      for (const provider of AI_PROVIDERS) {
        const key = this.apiKeys.get(provider);
        if (this.settings.rememberKey && key) localStorage.setItem(apiKeyStorage(provider), key);
        else localStorage.removeItem(apiKeyStorage(provider));
      }
    } catch {
      // Preferences stay for this tab only.
    }
    this.setState(this.settings.mode === "off" ? "off" : "checking", "");
  }

  /** Verifies the connection and updates the state. Returns the state. */
  async check(): Promise<AiConnectionState> {
    const mode = this.settings.mode;
    if (mode === "off") {
      this.setState("off", "");
      return this.state;
    }
    this.setState("checking", "");

    if (mode === "subscription") {
      const status = await ClaudeCodeLocalGenerator.status(this.settings.claudePath);
      if (this.settings.mode !== mode) return this.state;
      if (!status) this.setState("error", "bridge-missing");
      else if (!status.available) this.setState("error", status.userPathInvalid ? "path-invalid" : "claude-missing");
      else this.setState("connected", status.version ?? "");
      return this.state;
    }

    if (!this.apiKey) {
      this.setState("error", "key-missing");
      return this.state;
    }
    const provider = this.settings.provider;
    this.relay = await relayAvailable();
    try {
      await this.apiGenerator()!.check();
      if (this.settings.mode === mode && this.settings.provider === provider) this.setState("connected", "");
    } catch (error) {
      const status = (error as { status?: number }).status;
      this.setState("error", status === 401 || status === 403 || status === 400 ? "key-invalid" : status === 404 ? "model-missing" : "network");
    }
    return this.state;
  }

  /** The generator to use now, or undefined when nothing is connected. */
  generator(): AiGenerator | undefined {
    if (this.state !== "connected") return undefined;
    if (this.settings.mode === "subscription") {
      return new ClaudeCodeLocalGenerator({
        model: this.settings.model,
        effort: this.settings.effort,
        claudePath: this.settings.claudePath
      });
    }
    if (this.settings.mode === "api-key" && this.apiKey) return this.apiGenerator();
    return undefined;
  }

  private apiGenerator(): ClaudeApiGenerator | OpenAiCompatibleGenerator | undefined {
    if (!this.apiKey) return undefined;
    const { provider, model, effort } = this.settings;
    if (provider === "anthropic") return new ClaudeApiGenerator({ apiKey: this.apiKey, model, effort });
    return new OpenAiCompatibleGenerator({ provider, apiKey: this.apiKey, model, viaRelay: this.relay });
  }

  private setState(state: AiConnectionState, detail: string): void {
    this.state = state;
    this.detail = detail;
    this.listeners.forEach((listener) => listener());
  }
}

function readSettings(): AiConnectionSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null") as Partial<AiConnectionSettings> | null;
    if (!raw || typeof raw !== "object") return { ...DEFAULT_SETTINGS };
    const provider = AI_PROVIDERS.includes(raw.provider as AiProvider) ? raw.provider as AiProvider : "anthropic";
    const mode = (raw.mode === "subscription" && SUBSCRIPTION_AVAILABLE) || raw.mode === "api-key" ? raw.mode : "off";
    const claude = mode === "subscription" || provider === "anthropic";
    const model = typeof raw.model === "string" ? raw.model.trim() : "";
    return {
      mode,
      provider,
      model: claude
        ? (CLAUDE_MODELS.some((entry) => entry.id === model) ? model : DEFAULT_CLAUDE_MODEL)
        : (/^[\w.:/-]{1,80}$/.test(model) ? model : providerModels(provider)[0]!),
      effort: ["low", "medium", "high", "xhigh", "max"].includes(raw.effort ?? "") ? raw.effort! : "medium",
      claudePath: typeof raw.claudePath === "string" ? raw.claudePath : "",
      rememberKey: raw.rememberKey === true
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
