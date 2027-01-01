// Talking to pandoc: locating it, checking the version, running the two
// passes the pipeline needs (source → JSON AST, JSON AST → docx).

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const MIN_VERSION = [3, 0, 0];

const CANDIDATES = [
  process.env.L2W_PANDOC,
  process.env.PANDOC,
  "/usr/local/bin/pandoc",
  "/opt/homebrew/bin/pandoc",
  "/usr/bin/pandoc",
  path.join(process.env.HOME ?? "", ".local/bin/pandoc"),
  path.join(process.env.HOME ?? "", "miniforge3/bin/pandoc"),
  path.join(process.env.HOME ?? "", "miniconda3/bin/pandoc"),
  path.join(process.env.HOME ?? "", "anaconda3/bin/pandoc"),
  "C:\\Program Files\\Pandoc\\pandoc.exe",
].filter(Boolean);

/** Find an executable on PATH; returns the first hit or null. */
export function which(name) {
  const exe = process.platform === "win32" ? ".exe" : "";
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, `${name}${exe}`);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // not here
    }
  }
  return null;
}

export function findPandoc() {
  const onPath = which("pandoc");
  if (onPath) return onPath;
  for (const candidate of CANDIDATES) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // not here
    }
  }
  return null;
}

export function pandocVersion(pandoc = findPandoc()) {
  if (!pandoc) return null;
  const run = spawnSync(pandoc, ["--version"], { encoding: "utf8" });
  const match = /pandoc(?:\.exe)?\s+(\d+)\.(\d+)(?:\.(\d+))?/.exec(run.stdout ?? "");
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3] ?? 0),
    raw: `${match[1]}.${match[2]}.${match[3] ?? 0}`,
    features: /Features:\s*(.*)/.exec(run.stdout ?? "")?.[1]?.trim() ?? "",
    lua: /lua/i.test(run.stdout ?? ""),
  };
}

export function versionSupported(version) {
  if (!version) return false;
  const [major, minor, patch] = MIN_VERSION;
  if (version.major !== major) return version.major > major;
  if (version.minor !== minor) return version.minor > minor;
  return version.patch >= patch;
}

/** Run pandoc; throws with the captured stderr when it fails. */
export function runPandoc(args, { input, cwd, env, maxBuffer = 1024 * 1024 * 1024, allowFailure = false } = {}) {
  const pandoc = findPandoc();
  if (!pandoc) throw new Error("pandoc was not found. Install it (https://pandoc.org/installing.html) or set L2W_PANDOC=/path/to/pandoc.");
  const run = spawnSync(pandoc, args, {
    input: input == null ? undefined : Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8"),
    cwd,
    env: env ? { ...process.env, ...env } : process.env,
    maxBuffer,
  });
  const stderr = run.stderr?.toString("utf8") ?? "";
  if (run.error) throw run.error;
  if (run.status !== 0 && !allowFailure) {
    throw new Error(`pandoc ${args.join(" ")} failed (exit ${run.status}):\n${stderr.trim()}`);
  }
  return { status: run.status, stdout: run.stdout ?? Buffer.alloc(0), stderr };
}

/** Pass 1: read a source file into the JSON AST. Returns { ast, warnings }. */
export function readAst(file, { from, cwd, resourcePath = [], extensions, luaFilters = [], metadata = {} } = {}) {
  const args = [file, "-f", from + (extensions ? extensions : ""), "-t", "json"];
  for (const dir of resourcePath) args.push("--resource-path", dir);
  for (const filter of luaFilters) args.push("--lua-filter", filter);
  for (const [key, value] of Object.entries(metadata)) args.push("-M", `${key}=${value}`);
  const run = runPandoc(args, { cwd });
  let ast;
  try {
    ast = JSON.parse(run.stdout.toString("utf8"));
  } catch (error) {
    throw new Error(`pandoc did not return JSON: ${error.message}\n${run.stderr}`);
  }
  return { ast, warnings: parseWarnings(run.stderr) };
}

/** Pass 2: write the JSON AST to docx. Returns the package bytes. */
export function writeDocx(ast, { cwd, referenceDoc, resourcePath = [], citeproc = null, luaFilters = [], toc = false } = {}) {
  // "-o -" forces stdout: on Windows pandoc otherwise refuses binary output there.
  const args = ["-f", "json", "-t", "docx", "-o", "-"];
  if (referenceDoc) args.push(`--reference-doc=${referenceDoc}`);
  for (const dir of resourcePath) args.push("--resource-path", dir);
  for (const filter of luaFilters) args.push("--lua-filter", filter);
  if (toc) {
    // A Word TOC field over the headings; the reader refreshes page numbers
    // on opening (settings.updateFields is set by the OOXML stage).
    args.push("--toc", `--toc-depth=${toc.depth ?? 3}`);
    if (toc.title) args.push(`--metadata=toc-title:${toc.title}`);
  }
  if (citeproc?.enabled !== false && citeproc && (citeproc.bibliography || citeproc.biblatex)) {
    args.push("--citeproc");
    for (const bib of citeproc.bibliography ?? []) args.push(`--bibliography=${bib}`);
    if (citeproc.csl) args.push(`--csl=${citeproc.csl}`);
    if (citeproc.lang) args.push(`--metadata=lang=${citeproc.lang}`);
  }
  const run = runPandoc(args, { input: Buffer.from(JSON.stringify(ast), "utf8"), cwd });
  return { bytes: run.stdout, warnings: parseWarnings(run.stderr) };
}

/** Pandoc's default reference.docx, straight from the binary. */
export function defaultReferenceDocx() {
  const run = runPandoc(["--print-default-data-file", "reference.docx"]);
  return run.stdout;
}

/** Split pandoc's stderr into warning lines. */
export function parseWarnings(stderr) {
  return String(stderr)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^\[WARNING\]|^\[ERROR\]|^pandoc:/.test(line));
}
