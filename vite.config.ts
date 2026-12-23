import { defineConfig } from "vite";
import { claudeCodeBridge } from "./tools/claude-code-bridge";

// Dev only: forwards AI calls made with the person's own key (ChatGPT, DeepSeek,
// Gemini, Grok). The page calls its own origin, so providers that refuse direct
// browser calls still work. The key is passed through, never stored here.
const AI_PROVIDERS: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  xai: "https://api.x.ai/v1"
};
const aiProxy = Object.fromEntries(Object.entries(AI_PROVIDERS).map(([name, target]) => [
  `/__pmaker-ai/${name}`,
  {
    target,
    changeOrigin: true,
    rewrite: (path: string) => path.slice(`/__pmaker-ai/${name}`.length),
    configure: (proxy: { on(event: "proxyReq", listener: (request: { removeHeader(name: string): void }) => void): void }) => {
      proxy.on("proxyReq", (request) => {
        request.removeHeader("origin");
        request.removeHeader("referer");
      });
    }
  }
]));

// Relative asset paths allow the same build to be served from a domain root,
// a GitHub Pages project subpath, or a subdirectory on a homelab web server.
export default defineConfig({
  base: "./",
  // Dev only: lets PMaker use the Claude subscription signed in to Claude Code.
  plugins: [claudeCodeBridge()],
  server: {
    // Listen on the IPv4 loopback explicitly: on some Windows machines
    // "localhost" resolves to ::1 only, and the browser then gets
    // ERR_CONNECTION_REFUSED on http://localhost:5173. 127.0.0.1 is still a
    // secure context, so the file picker APIs keep working.
    host: "127.0.0.1",
    port: 5173,
    // Fail loudly instead of silently moving to 5174 when the port is taken.
    strictPort: true,
    proxy: aiProxy,
    // Open the right URL automatically when `npm run dev` starts.
    open: true
  },
  build: {
    outDir: "dist",
    emptyOutDir: true
  }
});
