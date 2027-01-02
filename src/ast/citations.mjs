// Citations and the reference list.
//
// Two sources of truth for numeric citations:
//
//   natbib/bibtex .bbl  — `\bibitem[Label]{key} formatted text`: the text
//                         is exactly what LaTeX printed, so each entry is
//                         parsed by pandoc itself (one call for the whole
//                         list) and only the key is injected as a marker.
//   biblatex .bbl       — structured `\entry{key}{type}{} \field{…}`
//                         records; formatted here with a generic numeric
//                         style (authors, title, journal, year; volume:
//                         pages, doi). Use --bib file.bib --csl style.csl
//                         for a journal-exact style instead.
//
// Citation numbers come from the .aux when the project was compiled,
// otherwise from the order of first citation. Each Cite becomes bracketed
// numbers that link to the entry's bookmark.

import { Div, Emph, Header, Link, Para, Plain, Space, Str, Superscript, plainText } from "./nodes.mjs";
import fs from "node:fs";
import path from "node:path";
import { mapBlocks } from "./walk.mjs";
import { runPandoc } from "./pandoc.mjs";
import { readGroup } from "./latex-aux.mjs";

/** Split a .bbl into entries. */
export function parseBbl(text) {
  if (/\\entry\{/.test(text)) {
    return { type: "biblatex", entries: parseBiblatex(text) };
  }
  const start = text.indexOf("\\begin{thebibliography}");
  const body = start >= 0 ? text.slice(start) : text;
  const preamble = start >= 0 ? text.slice(0, start) : "";
  const items = [...body.matchAll(/\\bibitem(?:\[([^\]]*)\])?\{([^}]+)\}/g)];
  const entries = items.map((m, index) => {
    const end = items[index + 1]?.index ?? body.indexOf("\\end{thebibliography}");
    const optional = m[1] ?? "";
    // natbib: [{Jones et al.(2020)Jones, Smith}]{key}; numeric: [{(1)}]{key}
    const label = optional.replace(/^\{|\}$/g, "");
    const number = /^\((\d+)\)$/.exec(label)?.[1] ?? /^(\d+)$/.exec(label)?.[1] ?? null;
    const authorYear = /\((\d{4}[a-z]?)\)/.exec(label);
    const author = authorYear ? label.slice(0, authorYear.index).replace(/[,\s]+$/, "") : "";
    return {
      key: m[2],
      index,
      number,
      author,
      year: authorYear?.[1] ?? null,
      raw: body.slice(m.index + m[0].length, end < 0 ? undefined : end).trim(),
    };
  });
  return { type: "natbib", entries, preamble };
}

/** Parse structured biblatex .bbl records. */
export function parseBiblatex(text) {
  const entries = [];
  const re = /\\entry\{([^}]+)\}\{([^}]+)\}\{[^}]*\}/g;
  let m;
  while ((m = re.exec(text))) {
    const end = text.indexOf("\\endentry", m.index);
    const body = text.slice(m.index + m[0].length, end < 0 ? undefined : end);
    const fields = {};
    const names = {};
    for (const f of body.matchAll(/\\field\{([^}]+)\}(?:\{((?:[^{}]|\{[^{}]*\})*)\})?/g)) fields[f[1]] = f[2] ?? "";
    // Verbatim fields in biber .bbl: \verb{doi}\n  \verb 10.1038/...\n  \endverb
    for (const v of body.matchAll(/\\verb\{([^}]+)\}\s*\n([\s\S]*?)\\endverb/g)) {
      const value = v[2]
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*\\verb\s?/, "").trim())
        .filter(Boolean)
        .join("");
      if (value) fields[v[1]] = value;
    }
    // Parse \name{role}{count}{opts}{group} with balanced braces (biber 3.x nests 4+ levels).
    let pos = 0;
    while ((pos = body.indexOf("\\name", pos)) >= 0) {
      const after = pos + "\\name".length;
      if (/[a-zA-Z]/.test(body[after] ?? "")) {
        pos = after;
        continue;
      }
      pos = after;
      const role = readGroup(body, pos);
      if (!role) continue;
      pos = role[1];
      const count = readGroup(body, pos);
      if (!count) continue;
      pos = count[1];
      const opts = readGroup(body, pos);
      if (!opts) continue;
      pos = opts[1];
      const group = readGroup(body, pos);
      if (!group) continue;
      pos = group[1];
      names[role[0]] = parseNames(group[0]);
    }
    entries.push({ key: m[1], type: m[2], fields, names, labelnumber: fields.labelnumber ?? null });
  }
  return entries;
}

function readKeyValue(item, key) {
  const re = new RegExp(`(?:^|[,\\s{])${key}\\s*=\\s*\\{`);
  const m = re.exec(item);
  if (!m) return null;
  const braceAt = m.index + m[0].length - 1;
  const g = readGroup(item, braceAt);
  return g ? g[0] : null;
}

function parseNames(group) {
  // Supports both biber 3.x key={value} syntax ({{hash=...}{family={A}, given={B}}})
  // and older {family}{A},{given}{B.} syntax.
  const out = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < group.length; i++) {
    const ch = group[i];
    if (ch === "{") {
      depth++;
      if (depth === 1) start = i + 1;
    } else if (ch === "}") {
      depth--;
      if (depth === 0 && start >= 0) {
        const item = group.slice(start, i);
        const kvFamily = readKeyValue(item, "family");
        if (kvFamily != null) {
          const kvGiven = readKeyValue(item, "given") ?? "";
          const kvPrefix = readKeyValue(item, "prefix") ?? "";
          const kvSuffix = readKeyValue(item, "suffix") ?? "";
          out.push({ family: cleanTex(kvFamily), given: cleanTex(kvGiven), prefix: cleanTex(kvPrefix), suffix: cleanTex(kvSuffix) });
        } else if (/\{family\}/.test(item)) {
          const family = /\{family\}\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(item)?.[1] ?? "";
          const given = /\{given\}\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(item)?.[1] ?? "";
          const prefix = /\{prefix\}\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(item)?.[1] ?? "";
          const suffix = /\{suffix\}\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(item)?.[1] ?? "";
          out.push({ family: cleanTex(family), given: cleanTex(given), prefix: cleanTex(prefix), suffix: cleanTex(suffix) });
        }
        start = -1;
      }
    }
  }
  return out;
}

/** Minimal LaTeX → plain text for field values. */
export function cleanTex(text) {
  return text
    .replace(/\\bibrangedash\s*/g, "–")
    .replace(/\\bibinitperiod\b/g, ".")
    .replace(/\\bibinitdelim\b/g, " ")
    .replace(/\\bibnamedelim[a-z]\b/g, " ")
    .replace(/\\textendash\b/g, "–")
    .replace(/\\textemdash\b/g, "—")
    .replace(/\\textquotesingle\b/g, "'")
    .replace(/\\textquotedbl(?:left|right)?\b/g, '"')
    .replace(/\\textbackslash\b/g, "\\")
    .replace(/\\textasciitilde\b/g, "~")
    .replace(/\\textasciicircum\b/g, "^")
    .replace(/\\textunderscore\b/g, "_")
    .replace(/\\textperiodcentered\b/g, "·")
    .replace(/\\ss\b/g, "ß")
    .replace(/\\ae\b/g, "æ")
    .replace(/\\AA\b/g, "Å")
    .replace(/\\aa\b/g, "å")
    .replace(/\\o\b/g, "ø")
    .replace(/\\O\b/g, "Ø")
    .replace(/\\l\b/g, "ł")
    .replace(/\\L\b/g, "Ł")
    .replace(/\\&/g, "&")
    .replace(/\\%/g, "%")
    .replace(/\\\$/g, "$")
    .replace(/\\#/g, "#")
    .replace(/\\_/g, "_")
    .replace(/\\(?:emph|textit|textbf|textsc|textsl|textrm|textsf|mbox|text)\{([^{}]*)\}/g, "$1")
    .replace(/\\url\{([^}]*)\}/g, "$1")
    .replace(/\\href\{([^}]*)\}\{([^}]*)\}/g, "$2")
    .replace(/\\doi\{([^}]*)\}/g, "https://doi.org/$1")
    .replace(/\\[a-zA-Z]+\*?(?=\s|\b)/g, "")
    .replace(/[{}]/g, "")
    .replace(/~/g, "\u00a0")
    .replace(/\s+/g, " ")
    .trim();
}

function initials(given) {
  return given
    .split(/[\s.]+/)
    .filter(Boolean)
    .map((part) => (/-/.test(part) ? part.split("-").map((p) => p[0]).join("-") : part[0]))
    .join(". ")
    .replace(/([A-Z])\.?$/g, "$1.");
}

function initialsSpaced(given) {
  const parts = given.split(/\s+/).filter(Boolean);
  return parts.map((p) => `${p[0]}.`).join(" ");
}

/** Format a biblatex record in a generic numeric style (Vancouver-like). */
export function formatBiblatexEntry(entry, style = "vancouver") {
  const f = entry.fields;
  const authors = (entry.names.author ?? entry.names.editor ?? []).map((n) => {
    if (style === "apa") return `${n.family}, ${initials(n.given)}`;
    return `${n.family} ${initialsSpaced(n.given)}`.trim();
  });
  const authorText = authors.length > 6 ? `${authors.slice(0, 6).join(", ")}, et al.` : authors.join(", ");
  const parts = [];
  if (authorText) parts.push(authorText.endsWith(".") ? authorText : authorText + ".");
  const title = cleanTex(f.title ?? "");
  const journal = cleanTex(f.journaltitle ?? f.booktitle ?? "");
  const year = f.year ?? f.date?.slice(0, 4) ?? "";
  const hasLocus = Boolean(f.volume || f.number || f.pages);
  if (entry.type === "book" || entry.type === "thesis" || entry.type === "phdthesis" || entry.type === "mastersthesis") {
    if (title) parts.push(title + ".");
    const pub = [cleanTex(f.publisher ?? ""), cleanTex(f.address ?? ""), cleanTex(f.location ?? ""), year, cleanTex(f.edition ? `${f.edition} ed` : "")].filter(Boolean).join(": ");
    if (pub) parts.push(pub);
  } else {
    if (title) parts.push(title + ".");
    if (journal) parts.push({ text: journal, italic: true });
    if (year) parts.push(hasLocus ? year + ";" : year + ".");
    if (f.volume) parts.push({ text: f.volume, italic: style !== "vancouver" });
    if (f.number) parts.push(`(${cleanTex(f.number)})`);
    if (f.pages) parts.push(`:${cleanTex(f.pages).replace("--", "–")}`);
    if (hasLocus) parts.push(".");
  }
  if (f.doi) parts.push(`https://doi.org/${cleanTex(f.doi)}`);
  if (f.url && !f.doi) parts.push(cleanTex(f.url));
  // Join with spaces; punctuation pieces attach without a leading space.
  const inlines = [];
  let first = true;
  for (const part of parts) {
    const text = typeof part === "string" ? part : part.text;
    const italic = typeof part === "object" && part.italic;
    if (!/^[;:,.)]/.test(text) && !first) inlines.push(Space());
    inlines.push(...(italic ? [Emph([Str(text)])] : [Str(text)]));
    first = false;
  }
  return inlines;
}

/**
 * Convert natbib entries to inlines through pandoc's LaTeX reader.
 * Keys are injected as `\paragraph{L2WKEY:<key>}` headings so the result
 * can be mapped back; the heading markers are dropped again.
 */
export function natbibEntriesToBlocks(entries, preamble) {
  const doc = `${preamble}\n\\begin{document}\n${entries.map((e) => `\\paragraph{L2WKEY:${e.key}}\n${e.raw.replace(/\\newblock/g, " ").replace(/\\bibAnnote(?:File)?\{[^}]*\}/g, "").replace(/\\doi\{([^}]*)\}/g, "\\\\href{https://doi.org/$1}{https://doi.org/$1}").replace(/\\enquote\{([^{}]*)\}/g, '"$1"')}`).join("\n\n")}\n\\end{document}\n`;
  const run = runPandoc(["-f", "latex", "-t", "json"], { input: doc });
  const ast = JSON.parse(run.stdout.toString("utf8"));
  const blocks = ast.blocks;
  const out = [];
  let current = null;
  for (const block of blocks) {
    if (block.t === "Header" && /^L2WKEY:/.test(plainText(block.c[2]))) {
      const key = plainText(block.c[2]).slice("L2WKEY:".length);
      current = { key, blocks: [] };
      out.push(current);
    } else if (current) current.blocks.push(block);
  }
  return out;
}

/** Sort numbers and fold runs: [1, 2, 3, 5] → "1–3, 5". */
export function formatCitationNumbers(numbers, dash = "\u2013") {
  const sorted = [...new Set(numbers.map(Number))].sort((a, b) => a - b);
  const parts = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    if (j >= i + 2) parts.push(`${sorted[i]}${dash}${sorted[j]}`);
    else parts.push(...sorted.slice(i, j + 1).map(String));
    i = j + 1;
  }
  return parts;
}

/**
 * Rewrite Cite inlines and place the reference list.
 * ctx.citations: { type, entries, numbers: Map(key → number), authorLabels, emitList? }
 */
export function applyCitations(ast, P, ctx, report) {
  const cites = ctx.citations;
  if (!cites) return;
  let resolved = 0;
  let unresolved = 0;
  const hasList = cites.emitList !== false && cites.entries.length > 0;
  const wrap = (inlines) => (P.citations.superscript ? [Superscript(inlines)] : inlines);

  mapBlocks(ast.blocks, {}, {
    inline: (node) => {
      if (node.t !== "Cite") return node;
      const [citations] = node.c;
      const out = [];
      const resolvedPairs = [];
      const numbers = [];
      let allResolved = true;
      for (const citation of citations) {
        const number = cites.numbers.get(citation.citationId);
        if (number == null) {
          unresolved++;
          allResolved = false;
          report.note("cite", `citation "${citation.citationId}" is not in the bibliography`);
          numbers.push(`${citation.citationId}?`);
        } else {
          resolvedPairs.push({ id: citation.citationId, num: Number(number) });
          numbers.push(String(number));
          resolved++;
        }
      }
      const first = citations[0];
      const last = citations[citations.length - 1];
      const prefix = plainText(first.citationPrefix ?? []).trim();
      const suffix = plainText(last.citationSuffix ?? []).trim();
      const hasInnerNote = citations.some((c, idx) => (idx > 0 && plainText(c.citationPrefix ?? []).trim()) || (idx < citations.length - 1 && plainText(c.citationSuffix ?? []).trim()));
      const authorText = first.citationMode?.t === "AuthorInText" ? cites.authorLabels.get(first.citationId) : null;
      if (authorText) out.push(...authorText, Space());
      const inside = [];
      if (prefix) inside.push(Str(`${prefix} `));
      if (allResolved && !hasInnerNote && resolvedPairs.length > 0) {
        const numToId = new Map();
        for (const pair of resolvedPairs) if (!numToId.has(pair.num)) numToId.set(pair.num, pair.id);
        const tokens = formatCitationNumbers(resolvedPairs.map((p) => p.num));
        tokens.forEach((tok, index) => {
          if (index > 0) inside.push(Str(", "));
          if (hasList) {
            const firstNum = Number(tok.split("\u2013")[0]);
            const id = numToId.get(firstNum);
            inside.push(id ? Link(["", [], []], [Str(tok)], ["#ref-" + id, ""]) : Str(tok));
          } else {
            inside.push(Str(tok));
          }
        });
      } else {
        numbers.forEach((n, index) => {
          if (index > 0) inside.push(Str(", "));
          const id = citations[index].citationId;
          inside.push(hasList && cites.numbers.has(id) ? Link(["", [], []], [Str(n)], ["#ref-" + id, ""]) : Str(n));
        });
      }
      if (suffix) inside.push(Str(`, ${suffix}`));
      out.push(...wrap([Str("["), ...inside, Str("]")]));
      return out;
    },
  });

  // Reference list: replace pandoc's thebibliography division, else append (when emitting a list).
  if (hasList) {
    const list = buildReferenceBlocks(cites);
    let replaced = false;
    ast.blocks = ast.blocks.flatMap((block) => {
      if (block.t === "Div" && (block.c[0][1].includes("thebibliography") || block.c[0][0] === "refs")) {
        replaced = true;
        return [list];
      }
      return [block];
    });
    if (!replaced) ast.blocks.push(Header(1, ["references", [], [["unnumbered", ""]]], [Str(ctx.referenceHeading ?? "References")]), list);
  }
  report.counts.citationsResolved = resolved;
  report.counts.citationsUnresolved = unresolved;
  report.counts.references = cites.entries.length;
}

/** One bookmarked division per entry so citation links have a target. */
export function buildReferenceBlocks(cites) {
  return Div(
    ["refs", ["references"], []],
    cites.entries.map((entry) => {
      const number = cites.numbers.get(entry.key) ?? entry.index + 1;
      const label = Str(`[${number}]\t`);
      const id = ["ref-" + entry.key, ["l2w-ref"], []];
      if (!entry.blocks) return Div(id, [Para([label, ...formatBiblatexEntry(entry)])]);
      const [first, ...rest] = entry.blocks.length ? entry.blocks : [Plain([])];
      const head = first.t === "Para" || first.t === "Plain" ? Para([label, ...first.c]) : Plain([label]);
      return Div(id, [head, ...rest]);
    }),
  );
}

/** "Jones et al." / "Jones and Smith" for author-in-text citations. */
function authorLabel(entry) {
  const names = entry.names.author ?? entry.names.editor ?? [];
  if (!names.length) return null;
  if (names.length === 1) return [Str(names[0].family)];
  if (names.length === 2) return [Str(`${names[0].family} and ${names[1].family}`)];
  return [Str(`${names[0].family} et al.`)];
}

/**
 * Build citation numbers from .aux only (e.g. an SI document sharing the main
 * manuscript's reference list via \input{main_bibcites.aux}). No reference
 * list is emitted and numbers are plain text (no dangling #ref- hyperlinks).
 */
export function citationsFromAux(aux, report) {
  const numbers = new Map();
  for (const [key, value] of Object.entries(aux?.cites ?? {})) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) numbers.set(key, n);
  }
  if (!numbers.size && aux?.citeOrder?.length) {
    aux.citeOrder.forEach((key, index) => numbers.set(key, index + 1));
  }
  if (!numbers.size) return null;
  report.note("bibliography", `${numbers.size} citation numbers from .aux (shared reference list)`);
  return { type: "aux", entries: [], numbers, authorLabels: new Map(), emitList: false };
}

/**
 * Load .bbl files into ctx.citations. Numbers come from the .aux when it
 * covers the keys, else from the order LaTeX printed the entries (numeric
 * styles print them in citation order).
 */
export function loadBibliography(files, ctx, report) {
  const parsed = files.map((file) => parseBbl(fs.readFileSync(file, "utf8")));
  const type = parsed[0].type;
  let entries = [];
  if (type === "natbib") {
    for (const p of parsed) entries.push(...natbibEntriesToBlocks(p.entries, p.preamble));
  } else {
    entries = parsed.flatMap((p) => p.entries);
  }
  const auxCites = ctx.latex?.aux?.cites ?? {};
  const numbers = new Map();
  entries.forEach((entry, index) => {
    const fromAux = auxCites[entry.key];
    const printed = entry.number != null ? Number(entry.number) : entry.labelnumber != null ? Number(entry.labelnumber) : index + 1;
    numbers.set(entry.key, fromAux != null ? Number(fromAux) : printed);
  });
  const authorLabels = new Map();
  for (const entry of entries) {
    if (type === "natbib" && entry.author) authorLabels.set(entry.key, [Str(entry.author)]);
    else if (type === "biblatex") {
      const label = authorLabel(entry);
      if (label) authorLabels.set(entry.key, label);
    }
  }
  report.counts.bibliographyEntries = entries.length;
  report.note("bibliography", `${entries.length} references from ${files.map((f) => path.basename(f)).join(", ")} (${type})`);
  return { type, entries, numbers, authorLabels, emitList: true };
}
