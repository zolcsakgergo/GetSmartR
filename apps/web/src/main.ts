import "./kit/kit.css";
import "./app/app.css";
import { startApp } from "./app/app.ts";

// The local test driver must be available to Playwright without shipping in builds for players.
if ((import.meta.env.DEV || import.meta.env.MODE === "e2e") && location.hostname === "localhost") {
  void import("./harness.ts");
}

const app = document.getElementById("app");
if (app) startApp(app);
