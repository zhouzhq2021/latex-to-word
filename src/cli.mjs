// Command line interface.
//
//   latex-to-word export <input> [options]      convert to .docx
//   latex-to-word inspect <input>               what the input contains, no output written
//   latex-to-word audit <file.docx>             structural checks on a document
//   latex-to-word profiles [name]               list or print bundled profiles
//   latex-to-word profile from-docx <file.docx> distill a profile from a Word template
//   latex-to-word doctor                        toolchain check

import fs from "node:fs";
import path from "node:path";
import { exportDocx, defaultOptions } from "./pipeline.mjs";
import { formatReport } from "./report.mjs";
import { auditPackage, summarize } from "./audit.mjs";
import { OpcPackage } from "./docx/package.mjs";
import { describeBundledProfiles, bundledProfilePath, listBundledProfiles } from "./profile/loader.mjs";
import { distillProfile } from "./docx/distill.mjs";
import { stringifyYaml } from "./profile/yaml.mjs";
import { findPandoc, pandocVersion, versionSupported, which } from "./ast/pandoc.mjs";

// Read from package.json so `latex-to-word version` never lags a release.
export const VERSION = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const BUNDLED = listBundledProfiles().join(", ");

const HELP = `latex-to-word ${VERSION} — LaTeX / Markdown → submission-ready Word (.docx)

Usage:
  latex-to-word export <input.md | main.tex> [-o out.docx] [options]   # journal detected automatically
  latex-to-word inspect <input>            describe the input; writes nothing
  latex-to-word audit <file.docx> [--json] structural checks on a document
  latex-to-word profiles [name]            list bundled profiles, or print one as YAML
  latex-to-word profile from-docx <template.docx> [-o profile.yaml]
  latex-to-word doctor                     check node, pandoc and optional tools
  latex-to-word help | version

Options for export / inspect:
  -o, --output <file>        output path (default: input name with .docx)
  -p, --profile <name|file>  bundled profile (${BUNDLED}) or a .yaml/.json file;
                             default: auto — detected from the LaTeX class (elsarticle, sn-jnl, …)
                             or front matter "journal:", else "default"
  -s, --set <key=value>      override a profile value; repeatable (tables.style=grid)
      --reference-doc <file> use a journal's Word template; the template wins where it says something
      --resource-path <a:b>  where images are looked up (default: the input's directory)
      --from <markdown|latex> force the input format
      --bib <file.bib|file.bbl>  bibliography (.bbl from LaTeX, or .bib for citeproc; repeatable)
      --csl <style.csl>       CSL style for --bib
      --report <text|md|json> report format (default text)
      --report-file <file>    also write the report here
      --strict                exit 1 on audit warnings too
      --keep-temp             keep temporary files
  -q, --quiet                only print errors
  -v, --version              print the version
  -h, --help                 this text

Needs Node ≥ 18 and pandoc ≥ 3.0. Optional: pdftoppm or gs (PDF/EPS figures), soffice (EMF figures).
`;

export function parseArgs(argv) {
  const args = { _: [], ...defaultOptions() };
  const takeValue = (name, value) => {
    if (value != null) return value;
    const next = argv.shift();
    if (next == null) throw new Error(`option ${name} needs a value`);
    return next;
  };
  const list = [...argv];
  while (list.length) {
    const arg = list.shift();
    if (arg === "-o" || arg === "--output") args.output = takeValue(arg, list.shift());
    else if (arg === "-p" || arg === "--profile" || arg === "-j" || arg === "--journal") args.profile = takeValue(arg, list.shift());
    else if (arg === "-s" || arg === "--set") args.set.push(takeValue(arg, list.shift()));
    else if (arg === "--reference-doc") args.referenceDoc = takeValue(arg, list.shift());
    else if (arg === "--resource-path") args.resourcePath.push(...takeValue(arg, list.shift()).split(path.delimiter));
    else if (arg === "--from") args.from = takeValue(arg, list.shift());
    else if (arg === "--bib") args.bib.push(takeValue(arg, list.shift()));
    else if (arg === "--csl") args.csl = takeValue(arg, list.shift());
    else if (arg === "--report") args.report = takeValue(arg, list.shift());
    else if (arg === "--report-file") args.reportFile = takeValue(arg, list.shift());
    else if (arg === "--strict") args.strict = true;
    else if (arg === "--keep-temp") args.keepTemp = true;
    else if (arg === "-q" || arg === "--quiet") args.quiet = true;
    else if (arg === "-v" || arg === "--version") args.version = true;
    else if (arg === "-h" || arg === "--help") args.help = true;
    else if (arg.startsWith("-") && arg !== "-") throw new Error(`unknown option ${arg}`);
    else args._.push(arg);
  }
  return args;
}

export async function run(argv = process.argv.slice(2), io = { out: console.log, err: console.error }) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    io.err(error.message);
    return 2;
  }
  if (args.version) {
    io.out(VERSION);
    return 0;
  }
  const [command, ...rest] = args._;
  if (command === "version") {
    io.out(VERSION);
    return 0;
  }
  if (!command || command === "help" || args.help) {
    io.out(HELP);
    return command ? 0 : 2;
  }
  try {
    switch (command) {
      case "export":
      case "inspect": {
        if (!rest.length) throw new Error(`${command} needs an input file`);
        const options = { ...args, input: rest, inspect: command === "inspect" };
        const log = args.quiet ? () => {} : (line) => io.err(line);
        const result = await exportDocx(options, log);
        const text = formatReport(result, args.report);
        io.out(text);
        if (args.reportFile) fs.writeFileSync(args.reportFile, formatReport(result, path.extname(args.reportFile) === ".json" ? "json" : path.extname(args.reportFile) === ".md" ? "markdown" : "text"));
        return result.summary?.errors ? 1 : 0;
      }
      case "audit": {
        if (!rest.length) throw new Error("audit needs a .docx file");
        const pkg = new OpcPackage(fs.readFileSync(rest[0]));
        const findings = auditPackage(pkg);
        const summary = summarize(findings);
        if (rest.includes("--json")) io.out(JSON.stringify({ file: rest[0], findings, summary }, null, 2));
        else {
          io.out(`${rest[0]}: ${summary.errors} errors, ${summary.warnings} warnings`);
          for (const finding of findings) io.out(`  ${finding.level}: ${finding.message}`);
        }
        return summary.errors ? 1 : 0;
      }
      case "profiles": {
        if (rest[0]) {
          io.out(fs.readFileSync(bundledProfilePath(rest[0]), "utf8"));
          return 0;
        }
        for (const profile of describeBundledProfiles()) io.out(`${profile.name.padEnd(12)} ${profile.description}${profile.inherits ? `  (inherits ${profile.inherits})` : ""}`);
        return 0;
      }
      case "profile": {
        if (rest[0] !== "from-docx" || !rest[1]) throw new Error("usage: latex-to-word profile from-docx <template.docx> [-o profile.yaml]");
        const partial = distillProfile(fs.readFileSync(rest[1]));
        const yaml = `# Distilled from ${path.basename(rest[1])} by latex-to-word ${VERSION}.\n# Only what the template says is listed; everything else comes from the\n# profile it inherits. Review before use.\nname: ${path.basename(rest[1], path.extname(rest[1])).toLowerCase().replace(/[^a-z0-9-]+/g, "-")}\ninherits: default\n${stringifyYaml(partial)}`;
        if (args.output) fs.writeFileSync(args.output, yaml);
        else io.out(yaml);
        return 0;
      }
      case "doctor":
        return doctor(io);
      default:
        throw new Error(`unknown command "${command}" (see latex-to-word help)`);
    }
  } catch (error) {
    io.err(`latex-to-word: ${error.message}`);
    if (process.env.L2W_DEBUG) io.err(error.stack);
    return 1;
  }
}

export function doctor(io = { out: console.log, err: console.error }) {
  const rows = [];
  const check = (label, ok, detail, hint) => {
    rows.push({ label, ok, detail: detail ?? "", hint: hint ?? "" });
    return ok;
  };
  check("node", Number(process.versions.node.split(".")[0]) >= 18, process.versions.node, "Node 18 or newer is required");
  const pandoc = findPandoc();
  const version = pandocVersion(pandoc);
  check("pandoc", !!version && versionSupported(version), pandoc ? `${version?.raw ?? "?"} (${pandoc})` : "not found", version && !versionSupported(version) ? "pandoc 3.0 or newer is required" : "install from https://pandoc.org/installing.html or set L2W_PANDOC");
  for (const [tool, purpose] of [["pdftoppm", "PDF figures → PNG"], ["gs", "EPS figures → PNG"], ["soffice", "vector figures → EMF"], ["rsvg-convert", "SVG fallback PNGs"], ["libreoffice", "render docx → PDF for visual checks"]]) {
    const found = which(tool);
    check(tool, !!found, found ?? "", purpose);
  }
  for (const row of rows) io.out(`${row.ok ? "✔" : row.ok === false ? "✘" : "·"} ${row.label.padEnd(14)} ${row.detail}${!row.ok && row.hint ? `  — ${row.hint}` : ""}`);
  const required = rows.filter((row) => ["node", "pandoc"].includes(row.label));
  if (required.every((row) => row.ok)) io.out("\nReady: node and pandoc are enough to convert. The other tools are optional.");
  else {
    io.err("\nNot ready: fix the items marked ✘ above.");
    return 1;
  }
  return 0;
}
