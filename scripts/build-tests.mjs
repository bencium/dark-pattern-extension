import { mkdir, rm } from "node:fs/promises";
import esbuild from "esbuild";

await rm(".tmp-tests", { recursive: true, force: true });
await mkdir(".tmp-tests", { recursive: true });

await esbuild.build({
  entryPoints: ["tests/analyzer.test.ts", "tests/highlighter.test.ts", "tests/presentation.test.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outdir: ".tmp-tests",
  sourcemap: true,
  logLevel: "info"
});
