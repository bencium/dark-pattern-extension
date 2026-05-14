import { mkdir, cp, rm } from "node:fs/promises";
import esbuild from "esbuild";

const watch = process.argv.includes("--watch");

const entryPoints = {
  background: "src/background/background.ts",
  content: "src/content/content.ts",
  popup: "src/popup/popup.ts"
};

async function copyPublic() {
  await mkdir("dist", { recursive: true });
  await cp("public", "dist", { recursive: true });
}

async function build() {
  await rm("dist", { recursive: true, force: true });
  await copyPublic();

  const options = {
    entryPoints,
    bundle: true,
    format: "iife",
    target: "chrome116",
    outdir: "dist",
    sourcemap: true,
    logLevel: "info"
  };

  if (watch) {
    const context = await esbuild.context(options);
    await context.watch();
    console.log("Watching extension sources...");
    return;
  }

  await esbuild.build(options);
}

build().catch((error) => {
  console.error(error);
  process.exit(1);
});
