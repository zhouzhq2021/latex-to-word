// Profile schema: defaults, merging, validation and compilation to the
// numbers the OOXML layer needs.
//
// A profile describes one output style — a journal's manuscript format, a
// thesis template, a lab report. Every value the engine applies comes from
// here, so the same source can be exported for different targets without
// touching the converter. Profiles inherit (`inherits: default`) and every
// list or map is deep-merged over the parent; arrays replace.

import { toHalfPoints, toLineSpacing, toSpace, toTwips, resolvePage, textWidthTwips } from "./units.mjs";

export const HEADING_LEVELS = 6;

const headingDefault = (level) => ({
  size: level === 1 ? "14pt" : level === 2 ? "13pt" : "12pt",
  bold: true,
  italic: level >= 4,
  align: "left",
  before: level === 1 ? "12pt" : "10pt",
  after: "6pt",
  line: null,
  color: null,
  allCaps: false,
  pageBreakBefore: false,
  keepNext: true,
  keepLines: true,
});

export const DEFAULT_PROFILE = {
  name: "default",
  inherits: null,
  description: "Generic manuscript: Times New Roman 12 pt, double spaced, line numbers, page numbers.",
  page: {
    size: "letter",
    orientation: "portrait",
    margins: { top: "1in", bottom: "1in", left: "1in", right: "1in" },
    header: "0.5in",
    footer: "0.5in",
    gutter: "0in",
  },
  // "continuous" | "perPage" | "none" | { mode, countBy, start, restart, distance }
  lineNumbering: "continuous",
  pageNumbers: { enabled: true, position: "footer", align: "center", format: "decimal", start: 1, size: "10pt" },
  fonts: { latin: "Times New Roman", eastAsia: null, size: "12pt", math: "Cambria Math", code: "Consolas", language: "en-US" },
  paragraph: { line: 2.0, before: "0pt", after: "0pt", align: "left", firstLineIndent: "0pt" },
  headings: {
    numbered: false,
    blankBefore: [],
    1: headingDefault(1),
    2: headingDefault(2),
    3: headingDefault(3),
    4: headingDefault(4),
    5: headingDefault(5),
    6: headingDefault(6),
  },
  title: { size: "16pt", bold: true, align: "center", before: "0pt", after: "12pt" },
  // Everything between the title and the first heading. Sizes of null mean
  // the body size; line spacings of null the body spacing.
  titleBlock: {
    abstractTitle: "Abstract",
    // Paragraphs before the first heading matching these patterns are dropped
    // (running heads, "Short Title: …" boilerplate that follows \maketitle).
    drop: [],
    // Review manuscripts (NeurIPS, ACL ARR): omit the author and affiliation
    // paragraphs so the file is anonymous.
    anonymous: false,
    keywordsLabel: "Keywords:",
    author: { size: null, bold: false, align: "center", before: "0pt", after: "6pt", line: null },
    affiliation: { size: "10pt", align: "center", before: "0pt", after: "12pt", line: 1.0 },
    date: { size: null, align: "center", before: "0pt", after: "12pt" },
    abstract: { size: null, align: "justify", before: "0pt", after: "12pt", line: null },
    abstractHeading: { size: null, bold: true, align: "left", before: "12pt", after: "6pt" },
    keywords: { size: null, align: "left", before: "6pt", after: "12pt" },
  },
  toc: { depth: 3, title: null },
  captions: {
    size: "10pt",
    italic: false,
    bold: false,
    align: "left",
    before: "6pt",
    after: "12pt",
    line: null,
    figurePosition: "below",
    tablePosition: "above",
    patterns: {
      figure: "^(?:Supplementary\\s+)?(?:Fig\\.?|Figure|Scheme|Chart|Graph)\\s*S?\\d+[A-Za-z]?[.:]",
      table: "^(?:Supplementary\\s+)?Table\\s*S?\\d+[.:]",
    },
    // Paragraphs that continue a caption (table footnotes); sized like captions.
    notes: { patterns: [], size: null, before: "0pt", after: "6pt" },
  },
  figures: { maxWidth: "textWidth", align: "center", keepWithCaption: true, before: "6pt" },
  tables: {
    style: "three-line",
    size: "10pt",
    widths: "fit",
    repeatHeader: true,
    cantSplit: true,
    align: "center",
    headerAlign: "center",
    line: 1.0,
    cellMargins: { top: "2pt", bottom: "2pt", left: "3pt", right: "3pt" },
  },
  equations: { numbers: "eqarr", numberFormat: "({n})", align: "center" },
  math: { inline: "flatten", blackboard: "letter" },
  chemistry: { prose: "text" },
  citations: {
    superscript: false,
    pattern: "\\[(\\d+(?:[\\u2013-]\\d+)?(?:\\s*,\\s*\\d+(?:[\\u2013-]\\d+)?)*)\\]",
    max: 400,
  },
  callouts: [],
  references: {
    headingPattern: "^(References|REFERENCES|Bibliography|LITERATURE CITED|Literature Cited|BIBLIOGRAPHY)$",
    line: null,
    before: "0pt",
    after: "0pt",
    hangingIndent: "0pt",
    linkifyUrls: false,
  },
  typography: {
    nbsp: "keep",
    thinSpace: "keep",
    shortMinusInScripts: true,
    shortMinusBeforeDigits: false,
    degreeFromCircle: true,
  },
  links: { style: "hyperlink" },
  crossrefs: { mode: "static", figure: "Fig.", table: "Table", equation: "({n})", section: "Section {n}", page: "page {n}" },
  sections: { numbered: false, depth: 3 },
  footnotes: { size: "9pt", line: 1.0 },
  code: { size: "9pt" },
  lists: { line: null, before: "0pt", after: "0pt" },
  metadata: { title: null, author: null, subject: null, keywords: null, neutralAppProperties: true },
};

const ENUMS = {
  "page.orientation": ["portrait", "landscape"],
  "paragraph.align": ["left", "center", "right", "justify", "both"],
  "lineNumbering.mode": ["continuous", "perPage", "none", "newPage", "newSection"],
  "pageNumbers.position": ["header", "footer", "none"],
  "pageNumbers.align": ["left", "center", "right", "inside", "outside"],
  "pageNumbers.format": ["decimal", "upperRoman", "lowerRoman", "upperLetter", "lowerLetter"],
  "captions.figurePosition": ["below", "above"],
  "captions.tablePosition": ["above", "below"],
  "tables.style": ["three-line", "grid", "none"],
  "tables.widths": ["fit", "auto", "fixed"],
  "equations.numbers": ["eqarr", "table", "inline", "none"],
  "equations.align": ["center", "left", "right"],
  "math.inline": ["flatten", "omml"],
  "math.blackboard": ["letter", "unicode"],
  "chemistry.prose": ["text", "math"],
  "typography.nbsp": ["keep", "space"],
  "typography.thinSpace": ["keep", "space"],
  "links.style": ["hyperlink", "plain"],
  "crossrefs.mode": ["static", "fields"],
  "figures.align": ["left", "center"],
  "captions.align": ["left", "center", "justify"],
  "tables.headerAlign": ["left", "center", "right", "keep"],
  "headings.align": ["left", "center", "right"],
  "title.align": ["left", "center"],
};
for (const part of ["author", "affiliation", "date", "abstract", "abstractHeading", "keywords"]) ENUMS[`titleBlock.${part}.align`] = ["left", "center", "justify"];

export function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

/** Deep merge `override` onto `base` without mutating either. */
export function mergeProfiles(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return override === undefined ? base : override;
  }
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(base[key]) ? mergeProfiles(base[key], value) : value;
  }
  return out;
}

/** Set a dotted path ("tables.style") on a copy of `target`. */
export function setPath(target, path, value) {
  const parts = path.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part));
  const out = Array.isArray(target) ? [...target] : { ...target };
  let cursor = out;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    const next = parts[i + 1];
    const existing = cursor[part];
    cursor[part] = isPlainObject(existing) || Array.isArray(existing) ? (Array.isArray(existing) ? [...existing] : { ...existing }) : typeof next === "number" ? [] : {};
    cursor = cursor[part];
  }
  cursor[parts[parts.length - 1]] = value;
  return out;
}

/** Normalize a merged profile: headings for all levels, lineHeight fallbacks. */
export function normalizeProfile(profile) {
  const headings = {};
  const common = { numbered: !!profile.headings?.numbered, blankBefore: profile.headings?.blankBefore ?? [] };
  for (let level = 1; level <= HEADING_LEVELS; level++) {
    headings[level] = { ...headingDefault(level), ...(isPlainObject(profile.headings?.[level]) ? profile.headings[level] : {}) };
  }
  let titleBlock = profile.titleBlock ? { ...profile.titleBlock } : DEFAULT_PROFILE.titleBlock;
  if (titleBlock.dropPatterns != null) {
    const alias = Array.isArray(titleBlock.dropPatterns) ? titleBlock.dropPatterns : [titleBlock.dropPatterns];
    const base = Array.isArray(titleBlock.drop) ? titleBlock.drop : [];
    titleBlock.drop = base.length ? [...base, ...alias] : alias;
    delete titleBlock.dropPatterns;
  }
  return { ...DEFAULT_PROFILE, ...profile, headings: { ...common, ...headings }, titleBlock };
}

function checkEnum(path, value, problems) {
  if (value == null) return;
  const allowed = ENUMS[path];
  if (allowed && !allowed.includes(value)) {
    problems.push({ level: "error", path, message: `"${value}" is not one of ${allowed.join(", ")}` });
  }
}

/** Validate lengths, sizes and enumerations; returns a list of problems. */
export function validateProfile(profile) {
  const problems = [];
  const numeric = (path, fn) => {
    const value = getPath(profile, path);
    if (value == null) return;
    try {
      fn(value);
    } catch (error) {
      problems.push({ level: "error", path, message: error.message });
    }
  };
  for (const side of ["top", "bottom", "left", "right"]) numeric(`page.margins.${side}`, (v) => toTwips(v));
  numeric("page.header", (v) => toTwips(v));
  numeric("page.footer", (v) => toTwips(v));
  if (profile.page?.size != null) {
    try {
      resolvePage({ size: profile.page.size, orientation: profile.page?.orientation, margins: {} });
    } catch (error) {
      problems.push({ level: "error", path: "page.size", message: error.message });
    }
  }
  numeric("fonts.size", (v) => toHalfPoints(v));
  numeric("paragraph.line", (v) => toLineSpacing(v));
  numeric("paragraph.before", (v) => toSpace(v));
  numeric("paragraph.after", (v) => toSpace(v));
  for (let level = 1; level <= HEADING_LEVELS; level++) {
    numeric(`headings.${level}.size`, (v) => toHalfPoints(v));
    numeric(`headings.${level}.before`, (v) => toSpace(v));
    numeric(`headings.${level}.after`, (v) => toSpace(v));
    checkEnum(`headings.${level}.align`, profile.headings?.[level]?.align, problems);
  }
  numeric("captions.size", (v) => toHalfPoints(v));
  numeric("captions.before", (v) => toSpace(v));
  numeric("captions.after", (v) => toSpace(v));
  numeric("tables.size", (v) => toHalfPoints(v));
  numeric("tables.line", (v) => toLineSpacing(v));
  numeric("footnotes.size", (v) => toHalfPoints(v));
  numeric("references.hangingIndent", (v) => toTwips(v));
  numeric("references.line", (v) => toLineSpacing(v));
  numeric("title.size", (v) => toHalfPoints(v));
  numeric("title.before", (v) => toSpace(v));
  numeric("title.after", (v) => toSpace(v));
  checkEnum("title.align", profile.title?.align, problems);
  for (const part of ["author", "affiliation", "date", "abstract", "abstractHeading", "keywords"]) {
    const block = profile.titleBlock?.[part] ?? {};
    for (const key of ["size", "before", "after", "line"]) numeric(`titleBlock.${part}.${key}`, (v) => (key === "size" ? toHalfPoints(v) : key === "line" ? toLineSpacing(v) : toSpace(v)));
    checkEnum(`titleBlock.${part}.align`, block.align, problems);
  }
  for (const [index, pattern] of (profile.titleBlock?.drop ?? []).entries()) {
    try {
      new RegExp(pattern);
    } catch (error) {
      problems.push({ level: "error", path: `titleBlock.drop.${index}`, message: `invalid regular expression: ${error.message}` });
    }
  }
  numeric("toc.depth", (v) => {
    if (!(Number.isInteger(v) && v >= 1 && v <= 9)) throw new Error(`${v} is not an integer from 1 to 9`);
  });
  checkEnum("page.orientation", profile.page?.orientation, problems);
  checkEnum("paragraph.align", profile.paragraph?.align, problems);
  checkEnum("pageNumbers.position", profile.pageNumbers?.position, problems);
  checkEnum("pageNumbers.align", profile.pageNumbers?.align, problems);
  checkEnum("pageNumbers.format", profile.pageNumbers?.format, problems);
  checkEnum("tables.style", profile.tables?.style, problems);
  checkEnum("tables.widths", profile.tables?.widths, problems);
  checkEnum("equations.numbers", profile.equations?.numbers, problems);
  checkEnum("math.inline", profile.math?.inline, problems);
  checkEnum("typography.nbsp", profile.typography?.nbsp, problems);
  checkEnum("links.style", profile.links?.style, problems);
  checkEnum("crossrefs.mode", profile.crossrefs?.mode, problems);
  const ln = profile.lineNumbering;
  if (ln != null) {
    const mode = typeof ln === "string" ? ln : ln.mode;
    if (!["continuous", "perPage", "none", "newPage", "newSection"].includes(mode)) {
      problems.push({ level: "error", path: "lineNumbering", message: `"${mode}" is not a line-numbering mode` });
    }
  }
  const patterns = profile.captions?.patterns ?? {};
  for (const [kind, pattern] of Object.entries(patterns)) {
    if (pattern == null) continue;
    try {
      new RegExp(pattern);
    } catch (error) {
      problems.push({ level: "error", path: `captions.patterns.${kind}`, message: `invalid regular expression: ${error.message}` });
    }
  }
  for (const [index, rule] of (profile.callouts ?? []).entries()) {
    if (!rule?.pattern) {
      problems.push({ level: "error", path: `callouts.${index}`, message: "callout rules need a pattern" });
      continue;
    }
    try {
      new RegExp(rule.pattern);
    } catch (error) {
      problems.push({ level: "error", path: `callouts.${index}.pattern`, message: `invalid regular expression: ${error.message}` });
    }
    if (rule.style && !["bold", "italic", "bold-italic"].includes(rule.style)) {
      problems.push({ level: "error", path: `callouts.${index}.style`, message: `"${rule.style}" is not bold, italic or bold-italic` });
    }
  }
  if (profile.figures?.maxWidth != null && profile.figures.maxWidth !== "textWidth") {
    try {
      toTwips(profile.figures.maxWidth, "figures.maxWidth");
    } catch (error) {
      problems.push({ level: "error", path: "figures.maxWidth", message: error.message });
    }
  }
  return problems;
}

export function getPath(target, path) {
  let cursor = target;
  for (const part of path.split(".")) {
    if (cursor == null) return undefined;
    cursor = cursor[part];
  }
  return cursor;
}

function spacing(line, before, after, inherited) {
  const resolvedLine = toLineSpacing(line) ?? inherited.line ?? null;
  const resolvedBefore = before == null ? inherited.before : toSpace(before);
  const resolvedAfter = after == null ? inherited.after : toSpace(after);
  return {
    line: resolvedLine?.line ?? null,
    lineRule: resolvedLine?.lineRule ?? "auto",
    before: resolvedBefore?.twips ?? null,
    beforeLines: resolvedBefore?.lines ?? null,
    after: resolvedAfter?.twips ?? null,
    afterLines: resolvedAfter?.lines ?? null,
  };
}

/**
 * Resolve a validated profile into plain numbers: twips, half-points,
 * spacing records and compiled patterns. Everything downstream reads this.
 */
export function compileProfile(profile) {
  const page = resolvePage({
    ...profile.page,
    margins: Object.fromEntries(Object.entries(profile.page.margins).map(([side, value]) => [side, toTwips(value)])),
  });
  page.textWidth = textWidthTwips(page);
  const body = {
    line: toLineSpacing(profile.paragraph.line),
    before: toSpace(profile.paragraph.before),
    after: toSpace(profile.paragraph.after),
  };
  const headings = {};
  for (let level = 1; level <= HEADING_LEVELS; level++) {
    const h = profile.headings[level];
    headings[level] = {
      size: toHalfPoints(h.size),
      bold: !!h.bold,
      italic: !!h.italic,
      align: h.align,
      color: h.color,
      allCaps: !!h.allCaps,
      pageBreakBefore: !!h.pageBreakBefore,
      keepNext: h.keepNext !== false,
      keepLines: h.keepLines !== false,
      spacing: spacing(h.line, h.before, h.after, body),
    };
  }
  const equations = profile.equations ?? {};
  const equationNumbers = typeof equations.numbers === "string" ? equations.numbers : equations.numbers?.mode ?? "eqarr";
  return {
    name: profile.name,
    raw: profile,
    page,
    lineNumbering:
      typeof profile.lineNumbering === "string"
        ? { mode: profile.lineNumbering === "perPage" ? "newPage" : profile.lineNumbering, countBy: 1, start: 1, distance: null }
        : { mode: profile.lineNumbering?.mode ?? "continuous", countBy: profile.lineNumbering?.countBy ?? 1, start: profile.lineNumbering?.start ?? 1, distance: profile.lineNumbering?.distance ?? null },
    pageNumbers: {
      enabled: profile.pageNumbers.enabled !== false && profile.pageNumbers.position !== "none",
      position: profile.pageNumbers.position ?? "footer",
      align: profile.pageNumbers.align ?? "center",
      format: profile.pageNumbers.format ?? "decimal",
      start: profile.pageNumbers.start ?? 1,
      size: toHalfPoints(profile.pageNumbers.size ?? "10pt"),
    },
    fonts: {
      latin: profile.fonts.latin,
      eastAsia: profile.fonts.eastAsia,
      size: toHalfPoints(profile.fonts.size),
      math: profile.fonts.math,
      code: profile.fonts.code,
      language: profile.fonts.language,
    },
    paragraph: { ...body, align: profile.paragraph.align, firstLineIndent: toTwips(profile.paragraph.firstLineIndent ?? 0) },
    headings,
    numberedHeadings: !!profile.headings.numbered,
    blankBefore: new Set(profile.headings.blankBefore ?? []),
    title: {
      size: toHalfPoints(profile.title.size),
      bold: !!profile.title.bold,
      align: profile.title.align,
      spacing: spacing(null, profile.title.before, profile.title.after, body),
    },
    titleBlock: compileTitleBlock(profile.titleBlock, body),
    toc: { depth: profile.toc?.depth ?? 3, title: profile.toc?.title ?? null },
    captions: {
      size: toHalfPoints(profile.captions.size),
      italic: !!profile.captions.italic,
      bold: !!profile.captions.bold,
      align: profile.captions.align,
      spacing: spacing(profile.captions.line, profile.captions.before, profile.captions.after, { ...body, line: toLineSpacing(1.0) }),
      figurePosition: profile.captions.figurePosition,
      tablePosition: profile.captions.tablePosition,
      patterns: {
        figure: compilePattern(profile.captions.patterns?.figure),
        table: compilePattern(profile.captions.patterns?.table),
      },
      notes: {
        patterns: (profile.captions.notes?.patterns ?? []).map((pattern) => ({ pattern, re: compilePattern(pattern) })),
        size: toHalfPoints(profile.captions.notes?.size ?? profile.captions.size),
        spacing: spacing(profile.captions.line, profile.captions.notes?.before ?? profile.captions.before, profile.captions.notes?.after ?? profile.captions.after, { ...body, line: toLineSpacing(1.0) }),
      },
    },
    figures: {
      maxWidth: profile.figures.maxWidth === "textWidth" ? page.textWidth : toTwips(profile.figures.maxWidth),
      align: profile.figures.align,
      keepWithCaption: profile.figures.keepWithCaption !== false,
      before: toSpace(profile.figures.before),
    },
    tables: {
      style: profile.tables.style,
      size: toHalfPoints(profile.tables.size),
      widths: profile.tables.widths,
      repeatHeader: profile.tables.repeatHeader !== false,
      cantSplit: profile.tables.cantSplit !== false,
      align: profile.tables.align,
      headerAlign: profile.tables.headerAlign,
      line: toLineSpacing(profile.tables.line),
      cellMargins: Object.fromEntries(Object.entries(profile.tables.cellMargins).map(([side, value]) => [side, toTwips(value)])),
    },
    equations: { numbers: equationNumbers, numberFormat: equations.numberFormat ?? "({n})", align: equations.align ?? "center" },
    math: { ...profile.math },
    chemistry: { ...profile.chemistry },
    citations: {
      superscript: !!profile.citations.superscript,
      re: compilePattern(profile.citations.pattern, true),
      max: profile.citations.max ?? 400,
    },
    callouts: (profile.callouts ?? []).map((rule) => ({
      pattern: rule.pattern,
      re: compilePattern(rule.pattern, true),
      style: rule.style ?? "bold",
      scope: rule.scope ?? "body",
      skipStyled: rule.skipStyled !== false,
    })),
    references: {
      heading: compilePattern(profile.references.headingPattern),
      spacing: spacing(profile.references.line, profile.references.before, profile.references.after, body),
      hangingIndent: toTwips(profile.references.hangingIndent ?? 0),
      linkifyUrls: !!profile.references.linkifyUrls,
    },
    typography: { ...profile.typography },
    links: { ...profile.links },
    crossrefs: { ...profile.crossrefs },
    sections: { ...profile.sections },
    footnotes: { size: toHalfPoints(profile.footnotes.size), line: toLineSpacing(profile.footnotes.line) },
    code: { size: toHalfPoints(profile.code.size) },
    lists: { spacing: spacing(profile.lists.line, profile.lists.before, profile.lists.after, body) },
    metadata: { ...profile.metadata },
  };
}

function compilePattern(pattern, global = false) {
  if (!pattern) return null;
  try {
    return new RegExp(pattern, global ? "g" : "");
  } catch {
    return null;
  }
}

const TITLE_BLOCK_PARTS = ["author", "affiliation", "date", "abstract", "abstractHeading", "keywords"];

function compileTitleBlock(tb, body) {
  // `abstractTitle` is the heading text; `abstractHeading` its paragraph style.
  const out = {
    abstractTitle: tb?.abstractTitle ?? null,
    keywordsLabel: tb?.keywordsLabel ?? "Keywords:",
    drop: (tb?.drop ?? []).map((pattern) => ({ pattern, re: compilePattern(pattern) })),
    anonymous: !!tb?.anonymous,
  };
  for (const part of TITLE_BLOCK_PARTS) {
    const s = tb?.[part] ?? {};
    out[part] = {
      size: s.size == null ? null : toHalfPoints(s.size),
      bold: !!s.bold,
      align: s.align ?? "left",
      spacing: spacing(s.line, s.before, s.after, body),
    };
  }
  return out;
}
