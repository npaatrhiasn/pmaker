/**
 * Cloudflare Pages Function: relays AI calls made with the person's own key
 * (ChatGPT, DeepSeek, Gemini, Grok) when PMaker is published on Cloudflare Pages.
 * Some providers refuse direct browser calls; the page calls its own origin and
 * this function forwards the request to the provider. Nothing is stored or
 * logged: the key only passes through, towards the chosen provider.
 *
 *   GET  /api/ai/health              -> { ok: true }
 *   ANY  /api/ai/<provider>/<path>   -> forwarded to the provider's API
 */
const PROVIDERS: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  xai: "https://api.x.ai/v1"
};

const ALLOWED_PATHS = /^\/(?:models|chat\/completions)$/;

export const onRequest = async ({ request, params }: { request: Request; params: { path?: string[] } }): Promise<Response> => {
  const [provider = "", ...rest] = params.path ?? [];
  if (provider === "health") return Response.json({ ok: true });
  const base = PROVIDERS[provider];
  const path = "/" + rest.join("/");
  if (!base || !ALLOWED_PATHS.test(path)) return Response.json({ error: "Unknown AI route." }, { status: 404 });
  if (request.method !== "GET" && request.method !== "POST") return new Response(null, { status: 405 });

  const headers = new Headers();
  for (const name of ["authorization", "content-type", "accept"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const upstream = await fetch(base + path, {
    method: request.method,
    headers,
    body: request.method === "POST" ? request.body : undefined
  });
  const out = new Headers();
  for (const name of ["content-type", "cache-control"]) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
};
