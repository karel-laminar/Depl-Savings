#!/usr/bin/env node
// Prints the files for publishing the app as a multi-file claude.ai Artifact: app/index.html as the page, with
// styles.css, js/*.js and the parts of the shared core it uses (shared/…, from the Depl-Apps submodule: the modules
// reached by following imports from js/, plus the stylesheets) at the paths the page loads them from. Output: [{ "as": served path, "path": absolute path }]. Run node tools/build.mjs first (js/data.js).
//   node tools/publish-files.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "app");
const SHARED = path.join(APP, "..", "vendor", "depl-apps", "apps", "shared");
if (!fs.existsSync(path.join(SHARED, "jira.js"))) { console.error("vendor/depl-apps is empty: run git submodule update --init"); process.exit(2); }
const out = [{ as: "index.html", path: path.join(APP, "index.html") }, { as: "styles.css", path: path.join(APP, "styles.css") }];
const walk = (dir, rel) => {
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) { if (f !== "tests") walk(p, `${rel}${f}/`); }
    else if (/\.(js|css)$/.test(f)) out.push({ as: `${rel}${f}`, path: p });
  }
};
walk(path.join(APP, "js"), "js/");
// The shared modules the app's code imports, followed through their own imports, and the shared stylesheets.
const IMPORT = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
const seen = new Set();
const follow = (file) => {
  for (const [, spec] of fs.readFileSync(file, "utf8").matchAll(IMPORT)) {
    if (!spec.startsWith(".")) continue;
    const target = path.resolve(path.dirname(file), spec);
    const real = target.startsWith(path.join(APP, "shared") + path.sep) ? path.join(SHARED, path.relative(path.join(APP, "shared"), target)) : target;
    if (!real.startsWith(SHARED + path.sep) || seen.has(real)) continue;
    seen.add(real);
    follow(real);
  }
};
out.filter((f) => f.as.startsWith("js/")).forEach((f) => follow(f.path));
const css = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith(".css")).map((f) => path.join(dir, f));
for (const p of css(path.join(SHARED, "styles"))) seen.add(p);
for (const p of [...seen].sort()) out.push({ as: `shared/${path.relative(SHARED, p).split(path.sep).join("/")}`, path: p });
console.log(JSON.stringify(out, null, 1));
console.error(`${out.length} files`);
