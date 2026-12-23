import type { AiGenerationOptions, AiGenerationRequest, AiGenerator } from "../../core/ports/ai-generator";

/** AI services reached through their OpenAI-compatible chat API, with the person's own key. */
export type CompatibleProvider = "openai" | "deepseek" | "gemini" | "xai";

export interface CompatibleProviderInfo {
  label: string;
  /** API root (the one that holds /chat/completions and /models). */
  baseUrl: string;
  keyPlaceholder: string;
  /** Suggested models, best first; the person may type another one. */
  models: string[];
  /** Where to get a key, and what it costs (shown under the key field). */
  keyHint: string;
}

// Checked in each provider's documentation in December 2026. Model names change
// often: the model field accepts any name the provider offers.
export const COMPATIBLE_PROVIDERS: Record<CompatibleProvider, CompatibleProviderInfo> = {
  openai: {
    label: "ChatGPT (OpenAI)",
    baseUrl: "https://api.openai.com/v1",
    keyPlaceholder: "sk-…",
    models: ["gpt-6.2-sol", "gpt-6.3-astra", "gpt-6-luna"],
    keyHint: "Key from platform.openai.com, paid per use (separate from a ChatGPT subscription)."
  },
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    keyPlaceholder: "sk-…",
    models: ["deepseek-v4-pro", "deepseek-flash"],
    keyHint: "Key from platform.deepseek.com, paid per use (low prices)."
  },
  gemini: {
    label: "Gemini (Google)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    keyPlaceholder: "AIza…",
    models: ["gemini-3.8-flash"],
    keyHint: "Key from aistudio.google.com. Google offers a free tier with daily limits."
  },
  xai: {
    label: "Grok (xAI)",
    baseUrl: "https://api.x.ai/v1",
    keyPlaceholder: "xai-…",
    models: ["grok-4.6"],
    keyHint: "Key from console.x.ai, paid per use."
  }
};

/** An HTTP error from the provider, with its status for the messages shown to the person. */
export class ProviderHttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "ProviderHttpError";
  }
}

/**
 * Calls an OpenAI-compatible chat API from the browser with the person's key.
 * When a relay is available (the Vite server under `npm run dev`, or the
 * Cloudflare Pages Function in functions/api/ai), the call goes to the page's
 * own origin, which forwards it: some providers refuse direct browser calls.
 * The key is sent only to the provider; it is never written in a .pmaker file.
 */
export class OpenAiCompatibleGenerator implements AiGenerator {
  constructor(private readonly settings: { provider: CompatibleProvider; apiKey: string; model: string; viaRelay: boolean }) {}

  private url(path: string): string {
    const { provider, viaRelay } = this.settings;
    return (viaRelay ? `api/ai/${provider}` : COMPATIBLE_PROVIDERS[provider].baseUrl) + path;
  }

  private headers(): Record<string, string> {
    return { "Content-Type": "application/json", Authorization: `Bearer ${this.settings.apiKey}` };
  }

  /** Checks the key (and the model when the provider lists its models). */
  async check(): Promise<void> {
    const response = await fetch(this.url("/models"), { headers: this.headers() });
    if (!response.ok) throw new ProviderHttpError(response.status, await errorText(response));
    const body = await response.json().catch(() => undefined) as { data?: Array<{ id?: string }> } | undefined;
    const ids = (body?.data ?? []).map((model) => (model.id ?? "").replace(/^models\//, ""));
    if (ids.length && !ids.includes(this.settings.model)) throw new ProviderHttpError(404, "model not found");
  }

  async generate(request: AiGenerationRequest, options: AiGenerationOptions): Promise<string> {
    const response = await fetch(this.url("/chat/completions"), {
      method: "POST",
      headers: this.headers(),
      signal: options.signal,
      body: JSON.stringify({
        model: this.settings.model,
        stream: true,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user }
        ]
      })
    });
    if (!response.ok || !response.body) throw new ProviderHttpError(response.status, await errorText(response));

    let text = "";
    let finish = "";
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const data = line.trim().replace(/^data:\s*/, "");
        if (!line.trim().startsWith("data:") || data === "[DONE]") continue;
        try {
          const chunk = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }> };
          const choice = chunk.choices?.[0];
          const piece = choice?.delta?.content ?? "";
          if (piece) {
            text += piece;
            options.onText?.(piece);
          }
          if (choice?.finish_reason) finish = choice.finish_reason;
        } catch {
          // Keep-alive or partial line: ignored.
        }
      }
    }
    if (finish === "length") throw new ProviderHttpError(413, "max_tokens");
    if (finish === "content_filter") throw new ProviderHttpError(451, "refusal");
    return text;
  }
}

async function errorText(response: Response): Promise<string> {
  try {
    const body = await response.json() as { error?: { message?: string } | string } | Array<{ error?: { message?: string } }>;
    const error = Array.isArray(body) ? body[0]?.error : body.error;
    return (typeof error === "string" ? error : error?.message) || `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

let relayProbe: Promise<boolean> | undefined;

/** True when the page's own server relays AI calls (dev server or Cloudflare Pages Function). */
export function relayAvailable(): Promise<boolean> {
  if (import.meta.env.DEV) return Promise.resolve(true);
  relayProbe ??= fetch("api/ai/health")
    .then(async (response) => response.ok && (await response.json() as { ok?: boolean }).ok === true)
    .catch(() => false);
  return relayProbe;
}
