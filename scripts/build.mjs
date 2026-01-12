import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(".");

execSync("npx vite build", { stdio: "inherit" });

const uiPath = resolve(root, "dist/ui/index.html");
const html = readFileSync(uiPath, "utf-8");
const inlineModule = `export const uiHtml = ${JSON.stringify(html)};\n`;
writeFileSync(resolve(root, "src/ui-inline.ts"), inlineModule, "utf-8");

execSync(
  "npx esbuild src/code.ts --bundle --outfile=dist/code.js --platform=browser --target=es2017 --external:figma",
  { stdio: "inherit" }
);
