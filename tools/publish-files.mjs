#!/usr/bin/env node
// Prints the files for publishing the app as a multi-file claude.ai Artifact: app/index.html as the page, with
// styles.css, js/*.js and the shared core (shared/…, from the Depl-Apps submodule) at the paths the page loads them
// from. Output: [{ "as": served path, "path": absolute path }]. Run node tools/build.mjs first (js/data.js).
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
walk(SHARED, "shared/");
console.log(JSON.stringify(out, null, 1));
console.error(`${out.length} files`);
