/**
 * Cloudflare Worker for the published PMaker: serves the built app (dist/) as
 * static assets and relays AI calls under /api/ai/ (see ai-relay.ts).
 */
import { relayAi } from "./ai-relay";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/ai/")) {
      return relayAi(request, pathname.slice("/api/ai/".length).split("/").filter(Boolean));
    }
    return env.ASSETS.fetch(request);
  }
};
