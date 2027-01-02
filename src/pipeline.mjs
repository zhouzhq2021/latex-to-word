// The export pipeline: preflight → AST stage → pandoc docx → OOXML stage → audit.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadProfile, detectProfile } from "./profile/loader.mjs";
import { readAst, writeDocx } from "./ast/pandoc.mjs";
import { createReport, transformAst } from "./ast/transform.mjs";
import { citationsFromAux, loadBibliography } from "./ast/citations.mjs";
import { resolveImages } from "./ast/images.mjs";
import { prepareLatexInput } from "./ast/latex-pre.mjs";
import { buildReferenceDocx } from "./docx/reference.mjs";
import { distillProfile } from "./docx/distill.mjs";
import { OpcPackage } from "./docx/package.mjs";
import { postProcess } from "./docx/postprocess.mjs";
import { auditPackage, summarize } from "./audit.mjs";
import { mergeProfiles, normalizeProfile, validateProfile, compileProfile } from "./profile/schema.mjs";

/**
 * What the source says about its journal: the LaTeX document class, or a
 * `journal:` key in Markdown front matter. Read with a scan, not a parse.
 */
export function sourceHints(source) {
  try {
    const text = fs.readFileSync(source.file, "utf8").slice(0, 200000);
    if (source.from === "latex") {
      const cls = /\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/.exec(text);
      return { documentclass: cls ? cls[1] : null };
    }
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    const journal = fm && /^journal:\s*["']?([^"'\n#]+)["']?\s*$/im.exec(fm[1]);
    return { journal: journal ? journal[1] : null };
  } catch {
    return {};
  }
}

/** Work out what the input is and where relative paths resolve from. */
export function resolveInput(input) {
  const file = path.resolve(input);
  if (!fs.existsSync(file)) throw new Error(`input not found: ${input}`);
  const stat = fs.statSync(file);
  let main = file;
  if (stat.isDirectory()) {
    const candidates = ["main.tex", "manuscript.tex", "paper.tex", "index.md", "README.md", "manuscript.md"]
      .map((name) => path.join(file, name))
      .filter((candidate) => fs.existsSync(candidate));
    if (!candidates.length) throw new Error(`no main.tex, manuscript.tex, paper.tex or index.md in ${input}`);
    main = candidates[0];
  }
  const ext = path.extname(main).toLowerCase();
  const from = [".tex", ".ltx"].includes(ext) ? "latex" : /\.md$/i.test(ext) || [".markdown", ".mdown", ".mkd"].includes(ext) ? "markdown" : null;
  if (!from) throw new Error(`unsupported input ${path.basename(main)}: expected .tex, .md or .markdown (pass --from to override)`);
  return { file: main, dir: path.dirname(main), from, format: from };
}

export function defaultOptions() {
  return {
    input: [],
    output: null,
    // "auto" picks a bundled profile from the LaTeX class or front matter.
    profile: "auto",
    set: [],
    resourcePath: [],
    referenceDoc: null,
    from: null,
    report: "text",
    reportFile: null,
    keepTemp: false,
    quiet: false,
    bib: [],
    csl: null,
    citations: null,
    dpi: 300,
    inspect: false,
    strict: false,
  };
}

/**
 * Run an export.
 * @returns {Promise<{ report: object, output: string|null, findings: object[] }>}
 */
export async function exportDocx(options, log = () => {}) {
  const opts = { ...defaultOptions(), ...options };
  if (!opts.input.length) throw new Error("no input given");
  const source = resolveInput(opts.input[0]);
  if (opts.from) source.from = opts.from === "latex" || opts.from === "tex" ? "latex" : "markdown";

  // Profile: explicit name/file, else detected from the source.
  let profileName = opts.profile;
  if (profileName === "auto") {
    const detected = detectProfile(sourceHints(source));
    profileName = detected;
    log(`profile: ${detected}${detected === "default" ? " (no journal detected; pass --profile)" : " (detected)"}`);
  }
  const P = loadProfile(profileName, { set: opts.set });

  // With a journal template, the template wins wherever it says something.
  let profile = P;
  if (opts.referenceDoc) {
    const distilled = distillProfile(fs.readFileSync(opts.referenceDoc));
    const merged = normalizeProfile(mergeProfiles(P.raw, distilled));
    const problems = validateProfile(merged).filter((problem) => problem.level === "error");
    if (problems.length) throw new Error(`template ${opts.referenceDoc} produced an invalid profile: ${problems.map((p) => p.message).join("; ")}`);
    profile = compileProfile(merged);
    profile.problems = P.problems;
    log(`template ${path.basename(opts.referenceDoc)}: ${Object.keys(distilled).join(", ")} taken from the template`);
  }

  const report = createReport();
  const ctx = { units: {}, source, options: opts, labels: [], equations: [] };
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "latex-to-word-"));
  try {
    // 1. Preflight: LaTeX projects are flattened and their macros expanded
    //    before pandoc reads them; Markdown goes straight in.
    let file = source.file;
    let cwd = source.dir;
    let resourcePath = [...opts.resourcePath];
    let bblFromInput = [];
    if (source.from === "latex") {
      const prepared = prepareLatexInput(source.file, { resourcePath });
      file = prepared.file;
      cwd = prepared.cwd;
      resourcePath = [...prepared.resourcePath, ...resourcePath];
      Object.assign(ctx, prepared.context);
      for (const note of prepared.notes) report.note(note.code, note.message, note.detail);
      bblFromInput = prepared.notes.filter((note) => note.code === "bbl-input").map((note) => note.detail);
    }

    // Bibliography: .bbl files are handled here, .bib files go to pandoc's citeproc.
    const nonEmptyFile = (candidate) => {
      try {
        return fs.existsSync(candidate) && fs.statSync(candidate).size > 0;
      } catch {
        return false;
      }
    };
    const bbls = opts.bib.filter((b) => /\.bbl$/i.test(b));
    const bibs = opts.bib.filter((b) => !/\.bbl$/i.test(b));
    if (!bbls.length && !bibs.length && ctx.latex && opts.citations !== "none") {
      const ownCandidates = [...bblFromInput, source.file.replace(/\.tex$/i, ".bbl"), path.join(source.dir, "build", path.basename(source.file).replace(/\.tex$/i, ".bbl"))];
      let mainBbl = ownCandidates.find(nonEmptyFile) ?? null;
      if (!mainBbl && ctx.latex.bibliography?.length > 0) {
        const externalCandidates = (ctx.latex.externaldocuments ?? []).flatMap(([, target]) => [
          path.resolve(source.dir, `${target}.bbl`),
          path.resolve(source.dir, "build", `${path.basename(target)}.bbl`),
        ]);
        mainBbl = externalCandidates.find(nonEmptyFile) ?? null;
      }
      if (mainBbl) bbls.push(mainBbl);
    }
    if (bbls.length) ctx.citations = loadBibliography(bbls, ctx, report);
    else if (!bibs.length && ctx.latex && opts.citations !== "none") {
      const fromAux = citationsFromAux(ctx.latex.aux, report);
      if (fromAux) ctx.citations = fromAux;
      else if (ctx.latex.bibliography?.length > 0) {
        report.note("bibliography", "no .bbl found; citations stay unresolved unless --bib is given (a .bib file with --csl for a numeric style, or the .bbl from a LaTeX run)");
      }
    }

    // 2. AST stage.
    const pass1 = readAst(file, { from: source.from, cwd, resourcePath });
    report.pandocWarnings = pass1.warnings;
    transformAst(pass1.ast, profile, ctx, report);
    // Triage stops here: everything below only matters for the written file.
    if (opts.inspect) {
      const located = resolveImages(pass1.ast, { cwd, resourcePath, rasterize: false });
      report.counts.imagesMissing = located.missing.length;
      for (const missing of located.missing) report.note("image", `image not found: ${missing}`);
      return { report, output: null, findings: [] };
    }
    const images = resolveImages(pass1.ast, { cwd, resourcePath, dpi: opts.dpi ?? 300, log });
    report.counts.imagesResolved = images.resolved;
    report.counts.imagesConverted = images.converted;
    for (const missing of images.missing) report.note("image", `image not found: ${missing}`);

    // 3. Reference document for pandoc.
    const referencePath = path.join(tmpDir, "reference.docx");
    fs.writeFileSync(referencePath, buildReferenceDocx(profile, { template: opts.referenceDoc }));

    // 4. pandoc writes the package.
    const citeproc = bibs.length ? { enabled: true, bibliography: bibs, csl: opts.csl } : null;
    const pass2 = writeDocx(pass1.ast, { cwd, referenceDoc: referencePath, resourcePath, citeproc, toc: ctx.toc ? { depth: profile.toc.depth, title: profile.toc.title } : false });
    report.pandocWarnings.push(...pass2.warnings);
    if (ctx.toc) report.counts.toc = true;

    // 5. OOXML stage.
    const pkg = new OpcPackage(pass2.bytes);
    const { notes, stats } = postProcess(pkg, profile, { equations: ctx.equations, updateFields: Boolean(ctx.updateFields || ctx.toc) });
    report.notes = notes;
    report.counts = { ...report.counts, ...stats };

    // 6. Write and audit.
    const output = path.resolve(opts.output ?? source.file.replace(/\.(md|markdown|tex|ltx)$/i, "") + ".docx");
    fs.mkdirSync(path.dirname(output), { recursive: true });
    const bytes = pkg.toBuffer();
    fs.writeFileSync(output, bytes);
    const findings = auditPackage(new OpcPackage(bytes), profile);
    const summary = summarize(findings);
    report.counts.bytes = bytes.length;
    report.output = output;
    log(`wrote ${output} (${(bytes.length / 1024 / 1024).toFixed(1)} MB)`);
    if (opts.strict && (summary.errors || summary.warnings)) process.exitCode = 1;
    else if (summary.errors) process.exitCode = 1;
    return { report, output, findings, summary };
  } finally {
    if (!opts.keepTemp) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

