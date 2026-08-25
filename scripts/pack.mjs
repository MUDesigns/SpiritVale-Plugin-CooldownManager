import { createWriteStream } from "node:fs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import archiver from "archiver";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const catalogId = "spiritvale-plugin-cooldownmanager";
const distDir = path.join(root, "dist");
const outDir = path.join(root, "dist-release");
const outZip = path.join(outDir, `${catalogId}.zip`);

const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const version = pkg.version;

const manifestPath = path.join(distDir, "manifest.json");
try {
  await access(manifestPath);
} catch {
  throw new Error(`Missing ${manifestPath}. Run npm run build first.`);
}

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
manifest.version = version;
manifest.catalogId = catalogId;
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

await mkdir(outDir, { recursive: true });

await new Promise((resolve, reject) => {
  const output = createWriteStream(outZip);
  const archive = archiver("zip", { zlib: { level: 9 } });
  output.on("close", resolve);
  archive.on("error", reject);
  archive.pipe(output);
  archive.directory(distDir, catalogId);
  void archive.finalize();
});

console.log(`Packed ${version} -> ${outZip}`);
