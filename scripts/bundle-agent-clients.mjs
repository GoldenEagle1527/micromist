/**
 * Pack the split agent-client sources into the standalone downloads
 * `public/agent-clients/server.mjs` and `server.py`.
 */
import * as esbuild from "esbuild";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["agent-clients/node/main.mjs"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: "public/agent-clients/server.mjs",
  banner: {
    js: "#!/usr/bin/env node\n// Generated from agent-clients/node. Edit those files, then npm run build:agent-clients.\n",
  },
  logLevel: "warning",
  minify: false,
  legalComments: "inline",
});

const pyDir = path.join(root, "agent-clients/python");
const names = (await readdir(pyDir)).filter((name) => name.endsWith(".py")).sort();
const parts = [];
for (const name of names) {
  const chunk = await readFile(path.join(pyDir, name), "utf8");
  parts.push(chunk.replace(/\s+$/, "") + "\n");
}
const pyOut = path.join(root, "public/agent-clients/server.py");
await writeFile(pyOut, parts.join("\n"));
console.log(`wrote public/agent-clients/server.mjs and server.py (${names.join(", ")})`);
