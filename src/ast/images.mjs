// Figures: find them, and turn PDF/EPS into PNG for Word.
//
// LaTeX projects reference figures as `\includegraphics{figs/Fig1}` — no
// extension, relative to the main file, \graphicspath or a \figdir macro —
// and often as PDF or EPS, which the docx writer cannot embed. This pass
// resolves every image to an existing file (trying the usual extensions in
// every resource directory) and converts vector formats with pdftoppm or
// ghostscript when one is installed. Conversions are cached by content
// hash, so repeated exports do not re-rasterize.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { mapBlocks } from "./walk.mjs";
import { which } from "./pandoc.mjs";

const EXTENSIONS = [".png", ".jpg", ".jpeg", ".tif", ".tiff", ".gif", ".bmp", ".pdf", ".eps", ".svg", ".PNG", ".JPG", ".PNG"];
const RASTER = new Set([".png", ".jpg", ".jpeg", ".gif", ".bmp", ".tif", ".tiff"]);
const DPI = { default: 300, ".pdf": 400, ".eps": 400 };

/**
 * Resolve and convert images in the AST.
 * With `rasterize: false` (triage) nothing is converted; the file is only located.
 * @returns {{ resolved: number, converted: number, missing: string[] }}
 */
export function resolveImages(ast, { cwd, resourcePath = [], dpi = 300, log = () => {}, rasterize = true } = {}) {
  const dirs = [cwd, ...resourcePath];
  const cacheDir = path.join(os.tmpdir(), "latex-to-word-cache");
  const stats = { resolved: 0, converted: 0, missing: [] };
  const cache = new Map();

  const locate = (target) => {
    if (path.isAbsolute(target)) return fs.existsSync(target) ? target : null;
    for (const dir of dirs) {
      const direct = path.resolve(dir, target);
      if (fs.existsSync(direct)) return direct;
      const withExt = EXTENSIONS.map((ext) => direct + ext).find((candidate) => fs.existsSync(candidate));
      if (withExt) return withExt;
    }
    return null;
  };

  const convert = (file) => {
    const ext = path.extname(file).toLowerCase();
    if (RASTER.has(ext) || ext === ".svg") return file;
    if (!rasterize) return file;
    if (cache.has(file)) return cache.get(file);
    const hash = crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 16);
    fs.mkdirSync(cacheDir, { recursive: true });
    const out = path.join(cacheDir, `${path.basename(file, ext)}-${hash}.png`);
    if (!fs.existsSync(out)) {
      const tool = ext === ".pdf" ? which("pdftoppm") : which("gs");
      if (!tool) {
        log(`cannot convert ${path.basename(file)}: ${ext === ".pdf" ? "pdftoppm" : "ghostscript"} is not installed`);
        return null;
      }
      const run = ext === ".pdf"
        ? spawnSync(tool, ["-png", "-r", String(dpi), "-singlefile", file, out.replace(/\.png$/, "")], { encoding: "utf8" })
        : spawnSync(tool, ["-q", "-dNOPAUSE", "-dBATCH", "-sDEVICE=png16m", `-r${dpi}`, `-o${out}`, file], { encoding: "utf8" });
      if (run.status !== 0 || !fs.existsSync(out)) {
        log(`conversion failed for ${path.basename(file)}: ${(run.stderr ?? "").trim().slice(0, 200)}`);
        return null;
      }
      stats.converted++;
    }
    cache.set(file, out);
    return out;
  };

  mapBlocks(ast.blocks, {}, {
    inline: (node) => {
      if (node.t !== "Image") return node;
      const target = node.c[2][0];
      if (/^(https?:|data:)/.test(target)) return node;
      const found = locate(target);
      if (!found) {
        stats.missing.push(target);
        return node;
      }
      const usable = convert(found);
      if (!usable) return node;
      node.c[2][0] = usable;
      stats.resolved++;
      return node;
    },
  });
  return stats;
}
