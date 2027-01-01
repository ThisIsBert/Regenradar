import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { bbox } from "./grid.mjs";

// Publish just the PWA. Keep the GitHub Pages version independent of the Worker.
await mkdir("dist", { recursive: true });
for (const path of ["index.html", "app.css", "forecast-model.js", "icons", "manifest.webmanifest", "sw.js"]) {
  await cp(path, "dist/" + path, { recursive: true });
}
const client = await readFile("app.js", "utf8");
await writeFile("dist/app.js", "window.RADAR_CACHE_BBOX = " + JSON.stringify(bbox) + ";\n" + client);
