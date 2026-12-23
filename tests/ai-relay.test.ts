import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequest } from "../functions/api/ai/[[path]]";

afterEach(() => vi.unstubAllGlobals());

describe("Cloudflare AI relay", () => {
  it("forwards only known providers and routes, with the key", async () => {
    const fetchMock = vi.fn(async () => new Response("data: x\n\n", { status: 200, headers: { "content-type": "text/event-stream", "set-cookie": "a=b" } }));
    vi.stubGlobal("fetch", fetchMock);
    const request = new Request("https://site/api/ai/deepseek/chat/completions", { method: "POST", headers: { authorization: "Bearer k", origin: "https://site", "content-type": "application/json" }, body: "{}" });
    const response = await onRequest({ request, params: { path: ["deepseek", "chat", "completions"] } });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer k");
    expect(new Headers(init.headers).get("origin")).toBeNull();

    expect((await onRequest({ request, params: { path: ["evil", "models"] } })).status).toBe(404);
    expect((await onRequest({ request, params: { path: ["openai", "files"] } })).status).toBe(404);
    expect(await (await onRequest({ request, params: { path: ["health"] } })).json()).toEqual({ ok: true });
  });
});
