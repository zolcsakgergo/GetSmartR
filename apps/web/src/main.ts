import "./kit/kit.css";
import "./app/app.css";
import { startApp } from "./app/app.ts";

// Only a developer's own server gets the harness: children's devices neither run it nor download it in the first load.
if (location.hostname === "localhost") void import("./harness.ts");

const app = document.getElementById("app");
if (app) startApp(app);
