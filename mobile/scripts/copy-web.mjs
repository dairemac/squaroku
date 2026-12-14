// Copies the website's game files into www/ and adds the app-only shim.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const mobile = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = join(mobile, "..");
const www = join(mobile, "www");

rmSync(www, { recursive: true, force: true });
mkdirSync(www);
for (const file of ["index.html", "privacy.html", "game.js", "puzzle.js", "style.css"]) {
  cpSync(join(site, file), join(www, file));
}
cpSync(join(mobile, "app-shim.js"), join(www, "app-shim.js"));

const indexPath = join(www, "index.html");
const html = readFileSync(indexPath, "utf8");
const marker = '<meta charset="UTF-8" />';
if (!html.includes(marker)) throw new Error("index.html changed: charset meta tag not found");
// Sign-in is website-only for now: the app needs native sign-in, so its script is left out.
const cloudScript = /\s*<script type="module" src="cloud\.js[^"]*"><\/script>/;
if (!cloudScript.test(html)) throw new Error("index.html changed: cloud.js script tag not found");
// The shim must run before game.js so the game sees the native vibrate/share.
writeFileSync(indexPath, html.replace(cloudScript, "").replace(marker, `${marker}\n  <script src="app-shim.js"></script>`));
console.log("Copied web game into", www);
