// Reading .aux files: the numbers LaTeX actually assigned.
//
// \newlabel{key}{{number}{page}{title}{anchor}{}} comes from natbib/bibtex
// runs and from hyperref; biblatex writes \abx@aux@number{N}{key} for
// numeric styles and \abx@aux@cite{N}{key} for the order of first citation.
// Cleveref's "@cref" entries are skipped. Using these when the project was
// compiled keeps every \ref identical to the PDF; without them the
// pipeline counts figures, tables, equations and citations in source order.
//
// Caption titles end up inside \newlabel values, so the groups nest
// arbitrarily deep ($\lambda_{\mathrm{phys}}$ alone is three levels); they
// are read with a brace-balanced scan rather than a regex.

import fs from "node:fs";
import path from "node:path";

/**
 * Read the `{…}` group starting at `i`. Escaped braces (`\{`, `\}`) do not
 * count; `\\{` is a line break followed by a real group.
 * @returns {[string, number] | null} the content and the index after `}`.
 */
export function readGroup(text, i) {
  if (text[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const ch = text[j];
    if (ch === "\\") {
      const next = text[j + 1];
      if (next === "\\" || next === "{" || next === "}") j += 1;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}" && --depth === 0) return [text.slice(i + 1, j), j + 1];
  }
  return null;
}

export function readAux(text) {
  const labels = new Map();
  const cites = new Map();
  const citeOrder = [];
  const citeOrderSeen = new Set();
  let pos = 0;
  while ((pos = text.indexOf("\\newlabel", pos)) >= 0) {
    pos += "\\newlabel".length;
    if (text[pos] === "*") pos += 1;
    while (text[pos] === " ") pos += 1;
    const name = readGroup(text, pos);
    if (!name) continue;
    pos = name[1];
    while (text[pos] === " ") pos += 1;
    const value = readGroup(text, pos);
    if (!value) continue;
    pos = value[1];
    const key = name[0];
    // Cleveref writes "key@cref" duplicates that carry no number.
    if (key.includes("@")) continue;
    const number = /^\{([^{}]*)\}/.exec(value[0]);
    if (number) labels.set(key, number[1]);
  }
  pos = 0;
  while ((pos = text.indexOf("\\bibcite", pos)) >= 0) {
    const after = pos + "\\bibcite".length;
    if (/[a-zA-Z]/.test(text[after] ?? "")) {
      pos = after;
      continue;
    }
    pos = after;
    while (text[pos] === " ") pos += 1;
    const keyGroup = readGroup(text, pos);
    if (!keyGroup) continue;
    pos = keyGroup[1];
    while (text[pos] === " ") pos += 1;
    const valGroup = readGroup(text, pos);
    if (!valGroup) continue;
    pos = valGroup[1];
    const m = /^\{?(\d+)\}?/.exec(valGroup[0].trim());
    if (m) cites.set(keyGroup[0], Number(m[1]));
  }
  for (const m of text.matchAll(/\\abx@aux@number\{(\d+)\}\{([^}]+)\}/g)) cites.set(m[2], Number(m[1]));
  // In biblatex/biber .aux, the first argument to \abx@aux@cite is the
  // refsection id (typically 0), NOT the citation number. Track order only.
  for (const m of text.matchAll(/\\abx@aux@cite\{(\d+)\}\{([^}]+)\}/g)) {
    const key = m[2];
    if (!citeOrderSeen.has(key)) {
      citeOrderSeen.add(key);
      citeOrder.push(key);
    }
  }
  return { labels: Object.fromEntries(labels), cites: Object.fromEntries(cites), citeOrder };
}

/**
 * Read one .aux file and the files it pulls in with `\@input{part.aux}`
 * (what \include writes), relative to the .aux file's own directory.
 */
export function readAuxFile(file, seen = new Set()) {
  file = path.resolve(file);
  if (seen.has(file)) return { labels: {}, cites: {}, citeOrder: [] };
  seen.add(file);
  const text = fs.readFileSync(file, "latin1");
  const parts = [readAux(text)];
  for (const m of text.matchAll(/\\@input\{([^}]+)\}/g)) {
    let target = path.resolve(path.dirname(file), m[1]);
    if (!fs.existsSync(target) && fs.existsSync(target + ".aux")) target += ".aux";
    if (fs.existsSync(target)) parts.push(readAuxFile(target, seen));
  }
  return mergeAux(parts.map((part) => ["", part]));
}

/** Merge several .aux readings, optionally prefixing labels (xr-hyper's \externaldocument[SI-]{…}). */
export function mergeAux(parts) {
  const labels = {};
  const cites = {};
  const citeOrder = [];
  const citeOrderSeen = new Set();
  for (const [prefix, aux] of parts) {
    if (!aux) continue;
    for (const [key, value] of Object.entries(aux.labels ?? {})) {
      if (prefix === "") {
        if (!(key in labels)) labels[key] = value;
      } else {
        labels[prefix + key] = value;
      }
    }
    // xr-hyper only prefixes \newlabel, never citation keys.
    for (const [key, value] of Object.entries(aux.cites ?? {})) {
      if (prefix === "" || !(key in cites)) cites[key] = value;
    }
  }
  // Merge citeOrder with own document (prefix === "") first, then external.
  for (const pass of [0, 1]) {
    for (const [prefix, aux] of parts) {
      if (!aux) continue;
      if ((pass === 0) !== (prefix === "")) continue;
      for (const key of aux.citeOrder ?? []) {
        if (!citeOrderSeen.has(key)) {
          citeOrderSeen.add(key);
          citeOrder.push(key);
        }
      }
    }
  }
  return { labels, cites, citeOrder };
}
