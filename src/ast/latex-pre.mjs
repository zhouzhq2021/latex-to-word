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
import { mergeAux, readAuxFile, readGroup } from "./latex-aux.mjs";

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
            i = end < 0 ? text.length : end + `\\end{${envName}}`.length;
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

/**
 * Evaluate `\IfFileExists{candidate}{then}{else}` conditionals relative to
 * `dir` so only the active branch is scanned for `\externaldocument`,
 * `\input`, `\figdir`, etc.
 */
export function resolveConditionals(text, dir) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const next = text.indexOf("\\IfFileExists", i);
    if (next < 0) {
      out += text.slice(i);
      break;
    }
    const afterCmd = next + "\\IfFileExists".length;
    if (/[a-zA-Z]/.test(text[afterCmd] ?? "")) {
      out += text.slice(i, afterCmd);
      i = afterCmd;
      continue;
    }
    const skipWs = (pos) => {
      while (pos < text.length && /\s/.test(text[pos])) pos += 1;
      return pos;
    };
    const p1 = skipWs(afterCmd);
    const g1 = readGroup(text, p1);
    const p2 = g1 ? skipWs(g1[1]) : -1;
    const g2 = g1 ? readGroup(text, p2) : null;
    const p3 = g2 ? skipWs(g2[1]) : -1;
    const g3 = g2 ? readGroup(text, p3) : null;
    if (!g1 || !g2 || !g3) {
      out += text.slice(i, afterCmd);
      i = afterCmd;
      continue;
    }
    out += text.slice(i, next);
    const candidate = g1[0].trim();
    const resolved = path.resolve(dir, candidate);
    const exists = fs.existsSync(resolved) || (!path.extname(candidate) && fs.existsSync(resolved + ".tex"));
    out += resolveConditionals(exists ? g2[0] : g3[0], dir);
    i = g3[1];
  }
  return out;
}

/**
 * Resolve \input{…} and \include{…} recursively.
 * `.aux` and `.bbl` files are not inlined: their content is macro soup for
 * pandoc. The .aux files are collected in `auxFiles` for the number
 * lookup; a .bbl is recorded as a note so the bibliography step finds it.
 */
export function expandInputs(text, dir, seen = new Set(), notes = [], auxFiles = []) {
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
    if (/\.(aux|bbl)$/i.test(target) && fs.existsSync(target)) {
      if (/\.aux$/i.test(target)) auxFiles.push(target);
      else notes.push({ code: "bbl-input", message: `\\${m[1]}{${m[2]}}: bibliography read from ${path.basename(target)}`, detail: target });
      i += m.index + m[0].length;
      continue;
    }
    if (seen.has(target) || !fs.existsSync(target)) {
      if (!fs.existsSync(target)) notes.push({ code: "input", message: `\\${m[1]}{${m[2]}}: file not found`, detail: target });
      i += m.index + m[0].length;
      continue;
    }
    seen.add(target);
    const body = resolveConditionals(stripComments(fs.readFileSync(target, "utf8")), dir);
    out += "\n" + expandInputs(body, dir, seen, notes, auxFiles) + "\n";
    i += m.index + m[0].length;
  }
  return out;
}

/** Scan the preamble for things the pipeline needs. */
export function scanPreamble(preamble) {
  const info = { graphicspath: [], figdir: null, units: {}, bibliography: [], documentclass: null, packages: [], figurename: null, tablename: null, biblatex: false, externaldocuments: [] };
  for (const m of preamble.matchAll(/\\graphicspath\s*\{((?:\{[^{}]*\}\s*)*)\}/g)) {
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
      out += `$${tokensToTex(si.tokens, { upright: true })}$`;
      i = si.end;
      continue;
    }
    const m = /^\\(ce|pu)\{/.exec(text.slice(i));
    if (m) {
      const end = readGroup(text, i + m[0].length - 1);
      if (end) {
        const body = end[0];
        try {
          out += `$${m[1] === "ce" ? ceToTex(body, { upright: true }) : tokensToTex(puTokens(body), { upright: true })}$`;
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
    text = text.replace(begin, (match, at) => {
      const end = text.indexOf(`\\end{${env}}`, at + match.length);
      if (text.slice(at + match.length, end < 0 ? undefined : end).includes("\\label{")) return match;
      return `${match}\\label{eq:auto-${++counter}}`;
    });
  }
  return text;
}

const KEYWORD_ENVS = ["keywords", "IEEEkeywords", "KEYWORDS", "keyword"];

/**
 * Pull the title matter out of a LaTeX project: \title, \author[marks]{},
 * \affil[marks]{}, \date, the abstract and keyword environments, and
 * \maketitle / \tableofcontents. Pandoc's reader keeps the title, authors
 * and abstract as metadata but drops the affiliation marks and \affil
 * altogether, so they are collected here and rebuilt by the AST stage.
 * @returns {{ text: string, titleBlock: object, toc: boolean }}
 */
export function extractTitleBlock(text) {
  const tb = { title: null, authors: [], affiliations: [], date: null, abstract: null, keywords: null };
  let toc = false;
  const drop = (start, end) => text.slice(0, start) + text.slice(end);
  const optional = (i) => {
    // [marks] before a brace group; \author[1,2,$\dag$]{…}
    if (text[i] !== "[") return [null, i];
    let j = i + 1;
    let depth = 0;
    for (; j < text.length; j++) {
      const ch = text[j];
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      else if (ch === "]" && depth === 0) break;
      else if (ch === "\\") j += 1;
    }
    return depth === 0 && j < text.length ? [text.slice(i + 1, j), j + 1] : [null, i];
  };
  const command = (name, at) => {
    const m = new RegExp(`\\\\${name}\\*?(?![a-zA-Z])`).exec(text.slice(at));
    if (!m || m.index !== 0) return null;
    const [marks, afterMarks] = optional(at + m[0].length);
    if (text[afterMarks] !== "{") return null;
    const group = readGroup(text, afterMarks);
    if (!group) return null;
    return { marks, body: group[0], start: at, end: group[1] };
  };
  const environment = (name, at) => {
    const begin = `\\begin{${name}}`;
    if (!text.startsWith(begin, at)) return null;
    const end = text.indexOf(`\\end{${name}}`, at + begin.length);
    if (end < 0) return null;
    return { body: text.slice(at + begin.length, end), start: at, end: end + `\\end{${name}}`.length };
  };

  let i = 0;
  // Every removal restarts the scan at the removal point so offsets stay valid.
  for (let next = text.indexOf("\\"); next >= 0; next = text.indexOf("\\", i)) {
    i = next + 1;
    let hit = null;
    let kind = null;
    if (text.startsWith("\\maketitle", next) && !/[a-zA-Z]/.test(text[next + 10] ?? "")) {
      text = drop(next, next + "\\maketitle".length);
      i = next;
      continue;
    }
    const word = /^\\[a-zA-Z]+/.exec(text.slice(next))?.[0];
    if (word === "\\tableofcontents" || word === "\\listoffigures" || word === "\\listoftables") {
      if (word === "\\tableofcontents") toc = true;
      text = drop(next, next + word.length);
      i = next;
      continue;
    }
    for (const name of ["title", "author", "affil", "affiliation", "date", "keywords", "keyword"]) {
      hit = command(name, next);
      if (hit) {
        kind = name === "keyword" ? "keywords" : name;
        break;
      }
    }
    if (!hit) {
      for (const name of ["abstract", ...KEYWORD_ENVS, "affiliations", "affiliation"]) {
        hit = environment(name, next);
        if (hit) {
          kind = name === "abstract" ? "abstract" : KEYWORD_ENVS.includes(name) ? "keywords" : "affiliation-env";
          break;
        }
      }
    }
    if (!hit) continue;
    text = drop(hit.start, hit.end);
    i = hit.start;
    if (kind === "title") tb.title = hit.body;
    else if (kind === "date") tb.date = hit.body.trim() || null;
    else if (kind === "abstract") tb.abstract = hit.body.trim();
    else if (kind === "keywords") tb.keywords = hit.body.trim();
    else if (kind === "author") {
      // \author{A \and B} is several authors.
      for (const part of splitAnd(hit.body)) tb.authors.push({ marks: hit.marks, name: part.trim() });
    } else if (kind === "affiliation-env") {
      // One affiliation per \\ (with optional *[len]), blank line, or \par; marks come as $^{1}$ / \textsuperscript{1} inside the text.
      for (const piece of hit.body.split(/\\\\\*?(?:\s*\[[^\]]*\])?|\n\s*\n|\\par\b/)) {
        const cleaned = piece.trim().replace(/^\\item\s*/, "").trim();
        if (cleaned) tb.affiliations.push({ marks: null, body: cleaned });
      }
    } else tb.affiliations.push({ marks: hit.marks, body: hit.body.trim() });
  }
  return { text, titleBlock: tb, toc };
}

/** Split on top-level `\and` (authblk's author separator). */
function splitAnd(body) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "\\") {
      if (body.startsWith("\\and", i) && depth === 0 && !/[a-zA-Z]/.test(body[i + 4] ?? "")) {
        parts.push(body.slice(start, i));
        start = i + 4;
      }
      i += 1;
    } else if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
  }
  parts.push(body.slice(start));
  return parts;
}

/**
 * Prepare a LaTeX project.
 * @returns {{ file: string, cwd: string, resourcePath: string[], notes: object[], context: object }}
 */
export function prepareLatexInput(mainFile, { resourcePath = [] } = {}) {
  const dir = path.dirname(mainFile);
  const notes = [];
  const raw = resolveConditionals(stripComments(fs.readFileSync(mainFile, "utf8")), dir);
  const preambleEnd = raw.indexOf("\\begin{document}");
  const preamble = preambleEnd >= 0 ? raw.slice(0, preambleEnd) : "";
  const info = scanPreamble(preamble);
  const sources = new Set([path.resolve(mainFile)]);
  const auxInputs = [];
  let text = expandInputs(raw, dir, sources, notes, auxInputs);
  // Title, authors, affiliations, abstract and keywords are rebuilt by the
  // AST stage; \maketitle and \tableofcontents have no pandoc equivalent.
  const extracted = extractTitleBlock(text);
  text = extracted.text;

  // Pandoc keeps macro definitions from the preamble; everything else
  // (packages, layout) it does not need.
  const definitions = preamble.match(MACRO_DEFINITIONS) ?? [];
  const bodyStart = text.indexOf("\\begin{document}");
  const endDoc = text.lastIndexOf("\\end{document}");
  let body = bodyStart >= 0 ? text.slice(bodyStart + "\\begin{document}".length, endDoc >= 0 ? endDoc : undefined) : text;
  body = expandProseMacros(labelEquations(body), info.units, notes);
  const expand = (fragment) => (fragment == null ? null : expandProseMacros(fragment, info.units, notes));
  const matter = extracted.titleBlock;
  const titleBlock = matter.title != null || matter.authors.length ? {
    title: expand(matter.title),
    authors: matter.authors.map((a) => ({ marks: expand(a.marks), name: expand(a.name) })),
    affiliations: matter.affiliations.map((a) => ({ marks: expand(a.marks), body: expand(a.body) })),
    date: expand(matter.date),
    abstract: expand(matter.abstract),
    keywords: expand(matter.keywords),
  } : null;

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-tex-"));
  const file = path.join(outDir, `${path.basename(mainFile, path.extname(mainFile))}-flat.tex`);
  fs.writeFileSync(file, `${definitions.join("\n")}\n\\begin{document}\n${body}\n\\end{document}\n`, "utf8");

  // Numbers from the last LaTeX run, when there was one. LaTeX builds often
  // keep their .aux files in build/, so that directory is searched too.
  const ownAux = auxCandidates(path.dirname(mainFile), path.basename(mainFile).replace(/\.tex$/i, "")).find((candidate) => fs.existsSync(candidate)) ?? null;
  const auxParts = [["", ownAux ? readAuxFile(ownAux) : noAux(mainFile, notes)]];
  for (const auxFile of auxInputs) auxParts.push(["", readAuxFile(auxFile)]);
  const seenExternal = new Set();
  for (const [prefix, target] of info.externaldocuments) {
    const auxFile = auxCandidates(dir, target).find((candidate) => fs.existsSync(candidate));
    if (!auxFile) {
      notes.push({ code: "externaldocument", level: "warning", message: `\\externaldocument target ${target}.aux not found; cross-document references to "${prefix}" labels are unresolved` });
      continue;
    }
    if (seenExternal.has(`${prefix}\0${auxFile}`)) continue;
    seenExternal.add(`${prefix}\0${auxFile}`);
    auxParts.push([prefix, readAuxFile(auxFile)]);
    noteStaleAux(auxFile, [auxFile.replace(/\.aux$/i, ".tex")], notes);
  }
  if (ownAux) noteStaleAux(ownAux, sources, notes);
  const aux = mergeAux(auxParts);

  const paths = [dir, ...info.graphicspath.map((p) => path.resolve(dir, p))];
  if (info.figurename) notes.push({ code: "figurename", level: "info", message: `\\figurename is "${info.figurename}"; cross-references read ${info.figurename} n` });
  return {
    file,
    cwd: dir,
    resourcePath: [...paths, ...resourcePath],
    notes,
    context: {
      units: info.units,
      latex: { ...info, aux, dir, mainFile },
      resourceDirs: paths,
      titleBlock,
      toc: extracted.toc,
    },
  };
}

function auxCandidates(dir, stem) {
  return [path.resolve(dir, `${stem}.aux`), path.resolve(dir, "build", `${path.basename(stem)}.aux`)].filter((candidate, index, all) => all.indexOf(candidate) === index);
}

function noAux(mainFile, notes) {
  notes.push({ code: "aux", level: "info", message: `no .aux for ${path.basename(mainFile)} (looked next to it and in build/): equation and citation numbers are counted from the source; compile once with LaTeX for exact numbers` });
  return null;
}

/** An .aux older than the sources it was compiled from may carry outdated numbers. */
function noteStaleAux(auxFile, sources, notes) {
  let auxTime;
  try {
    auxTime = fs.statSync(auxFile).mtimeMs;
  } catch {
    return;
  }
  let newest = null;
  for (const source of sources) {
    let time;
    try {
      time = fs.statSync(source).mtimeMs;
    } catch {
      continue;
    }
    if (time > auxTime && (!newest || time > newest.time)) newest = { file: source, time };
  }
  if (newest) {
    notes.push({ code: "aux", level: "warning", message: `${path.relative(path.dirname(auxFile), newest.file)} is newer than ${path.basename(auxFile)}; numbers come from the last LaTeX run and may be out of date — recompile for exact numbers`, detail: auxFile });
  }
}

const MACRO_DEFINITIONS = /\\(?:re)?newcommand\*?\{\\[a-zA-Z]+\}(?:\[[^\]]*\])*\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|\\DeclareMathOperator\*?\{\\[a-zA-Z]+\}\{[^{}]*\}|\\def\\[a-zA-Z]+ ?#?\d?\{(?:[^{}]|\{[^{}]*\})*\}/g;
