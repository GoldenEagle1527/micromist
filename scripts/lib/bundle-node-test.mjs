/**
 * Bundle a Node test that imports Vite-style `?raw` CSS and side-effect CSS.
 * Usage: node scripts/lib/bundle-node-test.mjs <entry.ts> <outfile.mjs>
 */
import * as esbuild from "esbuild";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const entry = process.argv[2];
const outfile = process.argv[3];
if (!entry || !outfile) {
  console.error("usage: bundle-node-test.mjs <entry> <outfile>");
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

await esbuild.build({
  absWorkingDir: root,
  entryPoints: [entry],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile,
  logLevel: "warning",
  plugins: [
    {
      name: "css-raw-and-empty",
      setup(build) {
        build.onResolve({ filter: /\?raw$/ }, (args) => ({
          path: path.resolve(args.resolveDir, args.path.replace(/\?raw$/, "")),
          namespace: "raw-file",
        }));
        build.onLoad({ filter: /.*/, namespace: "raw-file" }, async (args) => ({
          contents: await readFile(args.path, "utf8"),
          loader: "text",
        }));
        build.onResolve({ filter: /\?worker$/ }, (args) => ({
          path: args.path,
          namespace: "vite-worker-stub",
        }));
        build.onLoad({ filter: /.*/, namespace: "vite-worker-stub" }, () => ({
          contents:
            "export default class FakeWorker { constructor() {} postMessage() {} terminate() {} addEventListener() {} removeEventListener() {} }",
          loader: "js",
        }));
        build.onLoad({ filter: /\.css$/ }, () => ({
          contents: "",
          loader: "js",
        }));
      },
    },
  ],
});
