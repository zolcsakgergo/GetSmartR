import { defineConfig, loadEnv } from "vite";

/**
 * The page's Content Security Policy is built here so that the one origin it may talk to besides itself, the
 * relay, is the same value the code connects to.
 */
export default defineConfig(({ mode }) => {
  const relay = loadEnv(mode, process.cwd(), "VITE_").VITE_RELAY_URL ?? "ws://localhost:8787";
  return {
    build: { target: "es2022", modulePreload: { polyfill: false } },
    plugins: [
      {
        name: "csp-relay-origin",
        transformIndexHtml: (html: string) => html.replace("%RELAY_ORIGIN%", relay),
      },
    ],
  };
});
