// Preparing a LaTeX project for pandoc.
//
// Pandoc's LaTeX reader is good at structure but drops what it does not
// know: \ce vanishes, \qty expands only partly, comments and \input need
// handling, and equation numbers are implicit in the environment names.
// This step produces one flattened .tex — \input resolved, comments
// removed, chemistry and units rewritten to plain TeX, numbered equation
// environments given labels — and scans the preamble for graphics paths,
// custom units and the bibliography.

import fs from "node:fs";
import path from "node:path";
import { ceToTex, puTokens, ChemError } from "./math/mhchem.mjs";
import { expandSiunitx, tokensToTex } from "./math/siunitx.mjs";
import os from "node:os";
import { mergeAux, readAux } from "./aux.mjs";

const NUMBERED_MATH = ["equation", "align", "gather", "multline", "eqnarray", "alignat", "flalign", "subequations"];
const VERBATIM = ["verbatim", "verbatim*", "Verbatim", "lstlisting", "minted", "comment", "filecontents", "filecontents*", "tikzpicture"];

export function stripComments(text) {
  let out = "";
  let i = 0;
  let env = null;
  const begin = /\\begin\{([a-zA-Z*]+)\}/g;
  while (i < text.length) {
    if (env) {
      const end = text.indexOf(`\\end{${env}}`, i);
      if (end < 0) {
        out += text.slice(i);
        break;
      }
      out += text.slice(i, end);
      i = end;
      env = null;
      continue;
    }
    const ch = text[i];
    if (ch === "\\") {
      // Escape sequence: copy the macro name or escaped char verbatim.
      const m = /^\\([a-zA-Z]+\*?|.)/s.exec(text.slice(i));
      if (m && m[1] === "begin") {
        begin.lastIndex = i;
        const b = begin.exec(text);
        const name = b && /^\\begin\{([a-zA-Z*]+)\}/.exec(text.slice(i, i + 60));
        const envName = name?.[1];
        out += m[0];
        i += m[0].length;
        if (envName && VERBATIM.includes(envName)) {
          env = envName;
          if (envName === "comment") {
            // Drop the whole comment environment.
            const end = text.indexOf(`\\end{${envName}}`, i);
            i = end < 0 ? text.length : end;
            out = out.slice(0, out.length - m[0].length);
            env = null;
          }
        }
        continue;
      }
      out += m ? m[0] : ch;
      i += m ? m[0].length : 1;
      continue;
    }
    if (ch === "%") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/** Resolve \input{…} and \include{…} recursively. */
export function expandInputs(text, dir, seen = new Set(), notes = []) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const m = /^\\(input|include)\{([^}]+)\}/.exec(text.slice(i));
    if (!m) {
      const next = text.indexOf("\\input", i + 1);
      const nextInclude = text.indexOf("\\include", i + 1);
      const stop = [next, nextInclude].filter((n) => n >= 0).sort((a, b) => a - b)[0] ?? text.length;
      out += text.slice(i, stop);
      i = stop;
      continue;
    }
    out += text.slice(i, i + m.index);
    let target = path.resolve(dir, m[2]);
    if (!fs.existsSync(target) && fs.existsSync(target + ".tex")) target += ".tex";
    if (seen.has(target) || !fs.existsSync(target)) {
      if (!fs.existsSync(target)) notes.push({ code: "input", message: `\\${m[1]}{${m[2]}}: file not found`, detail: target });
      i += m.index + m[0].length;
      continue;
    }
    seen.add(target);
    const body = stripComments(fs.readFileSync(target, "utf8"));
    out += "\n" + expandInputs(body, dir, seen, notes) + "\n";
    i += m.index + m[0].length;
  }
  return out;
}

function readBraced(text, i) {
  if (text[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    if (text[j] === "{") depth += 1;
    else if (text[j] === "}" && --depth === 0) return [text.slice(i + 1, j), j + 1];
  }
  return null;
}

/** Scan the preamble for things the pipeline needs. */
export function scanPreamble(preamble) {
  const info = { graphicspath: [], figdir: null, units: {}, bibliography: [], documentclass: null, packages: [], figurename: null, tablename: null, biblatex: false, externaldocuments: [] };
  for (const m of preamble.matchAll(/\\graphicspath\s*((?:\{[^{}]*\}\s*)+)/g)) {
    for (const g of m[1].matchAll(/\{([^{}]*)\}/g)) info.graphicspath.push(g[1]);
  }
  const figdir = /\\(?:re)?newcommand\{\\figdir\}\{([^}]*)\}/.exec(preamble);
  if (figdir) info.figdir = figdir[1];
  for (const m of preamble.matchAll(/\\(?:DeclareSIUnit|DeclareRobustCommand\\)(?:\[^[{]*\])?\s*\\([a-zA-Z]+)\s*\{([^}]*)\}/g)) info.units[m[1]] = m[2];
  for (const m of preamble.matchAll(/\\DeclareSIUnit\s*\\([a-zA-Z]+)\s*\{([^}]*)\}/g)) info.units[m[1]] = m[2];
  for (const m of preamble.matchAll(/\\bibliography\{([^}]+)\}/g)) info.bibliography.push(...m[1].split(",").map((s) => s.trim() + ".bib"));
  for (const m of preamble.matchAll(/\\addbibresource(?:\[[^\]]*\])?\{([^}]+)\}/g)) {
    info.bibliography.push(m[1]);
    info.biblatex = true;
  }
  // xr-hyper: \externaldocument[SI-]{build/supporting_information}
  for (const m of preamble.matchAll(/\\externaldocument(?:\[([^\]]*)\])?\{([^}]+)\}/g)) info.externaldocuments.push([m[1] ?? "", m[2]]);
  const cls = /\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/.exec(preamble);
  if (cls) info.documentclass = cls[1];
  for (const m of preamble.matchAll(/\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/g)) info.packages.push(...m[1].split(",").map((s) => s.trim()));
  const figname = /\\renewcommand\*?\{\\figurename\}\{([^}]*)\}/.exec(preamble);
  if (figname) info.figurename = figname[1].replace(/\\texorpdfstring\{([^}]*)\}\{[^}]*\}/, "$1");
  const tabname = /\\renewcommand\*?\{\\tablename\}\{([^}]*)\}/.exec(preamble);
  if (tabname) info.tablename = tabname[1];
  return info;
}

/** Rewrite chemistry and units outside math into inline math pandoc understands. */
export function expandProseMacros(text, units, notes) {
  let out = "";
  let i = 0;
  let math = null;
  while (i < text.length) {
    if (math) {
      const end = text.indexOf(math, i);
      if (end < 0) {
        out += text.slice(i);
        break;
      }
      // Inside math only siunitx needs help; \ce there is handled by the AST stage.
      out += text.slice(i, end + math.length);
      i = end + math.length;
      math = null;
      continue;
    }
    const ch = text[i];
    if ((ch === "$" && text[i + 1] !== "$") || (ch === "$" && text[i + 1] === "$")) {
      const marker = ch === "$" && text[i + 1] === "$" ? "$$" : "$";
      math = marker;
      out += marker;
      i += marker.length;
      continue;
    }
    if (text.startsWith("\\[", i)) {
      math = "\\]";
      out += "\\[";
      i += 2;
      continue;
    }
    if (text.startsWith("\\(", i)) {
      math = "\\)";
      out += "\\(";
      i += 2;
      continue;
    }
    if (ch !== "\\") {
      out += ch;
      i += 1;
      continue;
    }
    const si = expandSiunitx(text, i, units);
    if (si) {
      out += `$${tokensToTex(si.tokens)}$`;
      i = si.end;
      continue;
    }
    const m = /^\\(ce|pu)\{/.exec(text.slice(i));
    if (m) {
      const end = readBraced(text, i + m[0].length - 1);
      if (end) {
        const body = end[0];
        try {
          out += `$${m[1] === "ce" ? ceToTex(body) : tokensToTex(puTokens(body))}$`;
        } catch (error) {
          if (!(error instanceof ChemError)) throw error;
          notes.push({ code: "ce", message: error.message, detail: body.slice(0, 60) });
          out += text.slice(i, end[1]);
        }
        i = end[1];
        continue;
      }
    }
    const macro = /^\\[a-zA-Z]+\*?|^\\./.exec(text.slice(i));
    out += macro[0];
    i += macro[0].length;
  }
  return out;
}

/**
 * Give every numbered (unstarred) equation environment a label so the AST
 * stage numbers it in order, the way LaTeX numbers equation/align/gather.
 * Environments that already carry a \label are left alone; starred
 * environments are not in the list and stay unnumbered.
 */
export function labelEquations(text) {
  let counter = 0;
  for (const env of NUMBERED_MATH) {
    const begin = new RegExp(`\\\\begin\\{${env}\\}`, "g");
    text = text.replace(begin, (match) => `${match}\\label{eq:auto-${++counter}}`);
  }
  return text;
}

/**
 * Prepare a LaTeX project.
 * @returns {{ file: string, cwd: string, resourcePath: string[], notes: object[], context: object }}
 */
export function prepareLatexInput(mainFile, { resourcePath = [] } = {}) {
  const dir = path.dirname(mainFile);
  const notes = [];
  const raw = stripComments(fs.readFileSync(mainFile, "utf8"));
  const preambleEnd = raw.indexOf("\\begin{document}");
  const preamble = preambleEnd >= 0 ? raw.slice(0, preambleEnd) : "";
  const info = scanPreamble(preamble);
  let text = expandInputs(raw, dir, new Set([mainFile]), notes);

  // Pandoc keeps macro definitions from the preamble; everything else
  // (packages, layout) it does not need.
  const definitions = preamble.match(MACRO_DEFINITIONS) ?? [];
  const bodyStart = text.indexOf("\\begin{document}");
  const endDoc = text.lastIndexOf("\\end{document}");
  let body = bodyStart >= 0 ? text.slice(bodyStart + "\\begin{document}".length, endDoc >= 0 ? endDoc : undefined) : text;
  body = expandProseMacros(labelEquations(body), info.units, notes);

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-tex-"));
  const file = path.join(outDir, `${path.basename(mainFile, path.extname(mainFile))}-flat.tex`);
  fs.writeFileSync(file, `${definitions.join("\n")}\n\\begin{document}\n${body}\n\\end{document}\n`, "utf8");

  // Numbers from the last LaTeX run, when there was one.
  const auxParts = [[ "", readAuxNextTo(mainFile, notes) ]];
  for (const [prefix, target] of info.externaldocuments) {
    const auxFile = path.resolve(dir, `${target}.aux`);
    if (fs.existsSync(auxFile)) auxParts.push([prefix, readAux(fs.readFileSync(auxFile, "latin1"))]);
    else notes.push({ code: "externaldocument", message: `\\externaldocument target ${target}.aux not found; cross-document references keep question marks` });
  }
  const aux = mergeAux(auxParts);

  const paths = [dir, ...info.graphicspath.map((p) => path.resolve(dir, p))];
  if (info.figurename) notes.push({ code: "figurename", message: `\\figurename is "${info.figurename}"` });
  return {
    file,
    cwd: dir,
    resourcePath: [...paths, ...resourcePath],
    notes,
    context: {
      units: info.units,
      latex: { ...info, aux, dir, mainFile },
      resourceDirs: paths,
    },
  };
}

function readAuxNextTo(mainFile, notes) {
  const auxFile = mainFile.replace(/\.tex$/i, ".aux");
  if (!fs.existsSync(auxFile)) {
    notes.push({ code: "aux", message: `no .aux next to ${path.basename(mainFile)}: equation and citation numbers are counted from the source; compile once with LaTeX for exact numbers` });
    return null;
  }
  return readAux(fs.readFileSync(auxFile, "latin1"));
}

const MACRO_DEFINITIONS = /\\(?:re)?newcommand\*?\{\\[a-zA-Z]+\}(?:\[[^\]]*\])*\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|\\DeclareMathOperator\*?\{\\[a-zA-Z]+\}\{[^{}]*\}|\\def\\[a-zA-Z]+ ?#?\d?\{(?:[^{}]|\{[^{}]*\})*\}/g;
