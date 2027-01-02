// Distill a profile from an existing .docx (a journal's Word template):
// fonts, sizes, spacing, heading and caption styles, table look and page
// geometry. Used by `profile from-docx` and by `--reference-doc`, where the
// template wins wherever it says something the profile also describes.

import { attr, children, findAll, firstChild, hasChild, readPart } from "./xml.mjs";
import { OpcPackage } from "./package.mjs";
import { PAGE_SIZES } from "../profile/units.mjs";

const length = (twips) => {
  const n = Number(twips);
  if (!Number.isFinite(n)) return null;
  if (n === 0) return "0pt";
  if (n % 360 === 0) return `${n / 1440}in`;
  return `${Number((n / 20).toFixed(2))}pt`;
};

const pt = (halfPoints) => `${Number(halfPoints) / 2}pt`;

function matchPageSize(w, h) {
  for (const [name, [pw, ph]] of Object.entries(PAGE_SIZES)) {
    if ((Math.abs(w - pw) <= 15 && Math.abs(h - ph) <= 15) || (Math.abs(w - ph) <= 15 && Math.abs(h - pw) <= 15)) {
      return name;
    }
  }
  return `${length(w)} x ${length(h)}`;
}

function styleByName(root, ...names) {
  const lowered = names.map((n) => n.toLowerCase());
  for (const candidate of lowered) {
    for (const style of children(root, "style")) {
      const id = attr(style, "w:styleId");
      if (id && id.toLowerCase() === candidate) return style;
    }
    for (const style of children(root, "style")) {
      const name = firstChild(style, "name");
      if (name && attr(name, "w:val")?.toLowerCase() === candidate) return style;
    }
  }
  return null;
}

/** Return [baseMost, ..., style] by following `<w:basedOn>` with cycle guard. */
function styleChain(root, style) {
  const chain = [];
  const seen = new Set();
  let cur = style;
  while (cur) {
    const id = attr(cur, "w:styleId");
    if (!id || seen.has(id)) break;
    seen.add(id);
    chain.unshift(cur);
    const based = firstChild(cur, "basedOn");
    const parentId = based && attr(based, "w:val");
    cur = parentId ? styleByName(root, parentId) : null;
  }
  return chain;
}

function readSpacing(ppr) {
  if (!ppr) return {};
  const spacing = firstChild(ppr, "spacing");
  if (!spacing) return {};
  const out = {};
  const line = attr(spacing, "w:line");
  const rule = attr(spacing, "w:lineRule");
  const lineNum = line != null ? Number(line) : NaN;
  if (Number.isFinite(lineNum)) out.line = rule === "auto" || rule == null ? Number((lineNum / 240).toFixed(3)) : `${rule === "exact" ? "exact" : "atLeast"} ${length(line)}`;
  const before = attr(spacing, "w:before");
  const beforeLines = attr(spacing, "w:beforeLines");
  if (beforeLines != null) out.before = { line: Number(beforeLines) / 100, ...(before != null ? { length: length(before) } : {}) };
  else if (before != null) out.before = length(before);
  const after = attr(spacing, "w:after");
  const afterLines = attr(spacing, "w:afterLines");
  if (afterLines != null) out.after = { line: Number(afterLines) / 100, ...(after != null ? { length: length(after) } : {}) };
  else if (after != null) out.after = length(after);
  return out;
}

function flagVal(el) {
  if (!el) return undefined;
  const val = attr(el, "w:val");
  return val !== "0" && val !== "false";
}

function readRun(rpr) {
  if (!rpr) return {};
  const out = {};
  const fonts = firstChild(rpr, "rFonts");
  if (fonts) {
    out.latin = attr(fonts, "w:ascii") ?? attr(fonts, "w:asciiTheme") ?? null;
    out.eastAsia = attr(fonts, "w:eastAsia") ?? attr(fonts, "w:eastAsiaTheme") ?? null;
  }
  const szEl = firstChild(rpr, "sz");
  const sz = szEl && attr(szEl, "w:val");
  if (sz != null) out.size = pt(sz);
  const b = firstChild(rpr, "b");
  if (b) out.bold = flagVal(b);
  const i = firstChild(rpr, "i");
  if (i) out.italic = flagVal(i);
  const caps = firstChild(rpr, "caps") ?? firstChild(rpr, "smallCaps");
  if (caps) out.allCaps = flagVal(caps);
  const color = firstChild(rpr, "color");
  if (color && attr(color, "w:val") && !/auto|000000/i.test(attr(color, "w:val"))) out.color = attr(color, "w:val");
  return out;
}

const ALIGN = { left: "left", center: "center", right: "right", both: "justify", start: "left", end: "right", distribute: "justify" };

function readAlign(ppr) {
  const jc = ppr && firstChild(ppr, "jc");
  return jc ? ALIGN[attr(jc, "w:val")] ?? null : null;
}

/** Merge run & paragraph properties across a style's inheritance chain. */
function readChainProps(root, style) {
  const run = {};
  const spacing = {};
  let align = null;
  let keepNext = undefined;
  let pageBreakBefore = undefined;
  let firstLineIndent = null;
  let hangingIndent = null;
  for (const s of styleChain(root, style)) {
    const r = readRun(firstChild(s, "rPr"));
    for (const [k, v] of Object.entries(r)) if (v !== undefined && v !== null) run[k] = v;
    const ppr = firstChild(s, "pPr");
    if (!ppr) continue;
    Object.assign(spacing, readSpacing(ppr));
    const a = readAlign(ppr);
    if (a) align = a;
    if (hasChild(ppr, "keepNext")) keepNext = flagVal(firstChild(ppr, "keepNext"));
    if (hasChild(ppr, "pageBreakBefore")) pageBreakBefore = flagVal(firstChild(ppr, "pageBreakBefore"));
    const ind = firstChild(ppr, "ind");
    if (ind) {
      if (attr(ind, "w:firstLine") != null && attr(ind, "w:firstLine") !== "0") firstLineIndent = length(attr(ind, "w:firstLine"));
      if (attr(ind, "w:hanging") != null && attr(ind, "w:hanging") !== "0") hangingIndent = length(attr(ind, "w:hanging"));
    }
  }
  return { run, spacing, align, keepNext, pageBreakBefore, firstLineIndent, hangingIndent };
}

const HEADING_EXCLUDE = new Set(["title", "subtitle", "abstracthead", "legend", "tabletitle", "tocheading"]);

function findHeadingStyle(root, level) {
  const candidates = [
    `Heading${level}`,
    `heading ${level}`,
    `Head${level}`,
    `Head ${level}`,
    `Level${level}Head`,
    `Level ${level} Head`,
    ...(level === 1 ? ["Head"] : []),
    ...(level === 2 ? ["Subhead"] : []),
  ];
  const direct = styleByName(root, ...candidates);
  if (direct) return direct;
  // Fallback: paragraph style whose pPr (directly) specifies outlineLvl = level - 1.
  for (const style of children(root, "style")) {
    if (attr(style, "w:type") !== "paragraph") continue;
    const id = attr(style, "w:styleId") ?? "";
    if (HEADING_EXCLUDE.has(id.toLowerCase())) continue;
    const ppr = firstChild(style, "pPr");
    const outline = ppr && firstChild(ppr, "outlineLvl");
    if (outline && attr(outline, "w:val") === String(level - 1)) return style;
  }
  return null;
}

function clean(value) {
  if (Array.isArray(value)) return value.map(clean).filter((item) => item !== undefined);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      const cleaned = clean(item);
      if (cleaned === undefined || cleaned === null) continue;
      out[key] = cleaned;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return value === null || value === "" ? undefined : value;
}

/**
 * @param {Buffer} bytes a .docx
 * @returns {object} a partial profile (only what the template says)
 */
export function distillProfile(bytes) {
  const pkg = new OpcPackage(bytes);
  const styles = readPart(pkg.getText("word/styles.xml") ?? '<w:styles xmlns:w="w"/>');
  const out = { fonts: {}, paragraph: {}, title: {}, headings: {}, captions: {}, tables: {}, references: {}, footnotes: {}, page: {} };

  const defaults = firstChild(styles, "docDefaults");
  const rprDefault = defaults && firstChild(firstChild(defaults, "rPrDefault") ?? defaults, "rPr");
  Object.assign(out.fonts, pick(readRun(rprDefault), ["latin", "eastAsia", "size"]));
  const pprDefault = defaults && firstChild(defaults, "pPrDefault");
  const defaultSpacing = readSpacing(pprDefault && firstChild(pprDefault, "pPr"));
  if (defaultSpacing.after != null) out.paragraph.after = defaultSpacing.after;

  const normal = styleByName(styles, "Normal");
  if (normal) {
    const props = readChainProps(styles, normal);
    Object.assign(out.fonts, pick(props.run, ["latin", "eastAsia", "size"]));
    Object.assign(out.paragraph, props.spacing);
    if (props.align) out.paragraph.align = props.align;
  }
  const body = styleByName(styles, "BodyText", "Body Text", "MainText", "Main Text", "Main text", "BaseText", "Base_Text") ?? normal;
  if (body) {
    const props = readChainProps(styles, body);
    if (Object.keys(props.spacing).length) out.paragraph = { ...out.paragraph, ...props.spacing };
    if (props.align) out.paragraph.align = props.align;
    if (props.firstLineIndent) out.paragraph.firstLineIndent = props.firstLineIndent;
    if (props.run.size) out.fonts.size = props.run.size;
  }

  const titleStyle = styleByName(styles, "Title", "Title1", "Title2", "SX-Title");
  if (titleStyle) {
    const props = readChainProps(styles, titleStyle);
    Object.assign(out.title, pick(props.run, ["size", "bold"]), pick(props.spacing, ["before", "after"]));
    if (props.align) out.title.align = props.align;
  }

  for (let level = 1; level <= 6; level++) {
    const style = findHeadingStyle(styles, level);
    if (!style) continue;
    const props = readChainProps(styles, style);
    const heading = {};
    Object.assign(heading, pick(props.spacing, ["line", "before", "after"]));
    if (props.align) heading.align = props.align;
    Object.assign(heading, pick(props.run, ["size", "bold", "italic", "color", "allCaps"]));
    if (props.keepNext !== undefined) heading.keepNext = props.keepNext;
    if (props.pageBreakBefore !== undefined) heading.pageBreakBefore = props.pageBreakBefore;
    if (Object.keys(heading).length) out.headings[level] = heading;
  }

  const captionStyles = ["TableLegend", "TableTitle", "Legend", "TableCaption", "Table Caption", "Caption", "ImageCaption", "Image Caption"]
    .map((name) => styleByName(styles, name))
    .filter(Boolean);
  const seenCap = new Set();
  for (const style of captionStyles) {
    const id = attr(style, "w:styleId");
    if (seenCap.has(id)) continue;
    seenCap.add(id);
    const props = readChainProps(styles, style);
    Object.assign(out.captions, pick(props.run, ["size", "italic", "bold"]), pick(props.spacing, ["line", "before", "after"]));
    if (props.align) out.captions.align = props.align;
  }

  const refsStyle = styleByName(styles, "Bibliography", "References", "Literature", "Referencesandnotes", "References and notes");
  if (refsStyle) {
    const props = readChainProps(styles, refsStyle);
    Object.assign(out.references, pick(props.spacing, ["line", "before", "after"]));
    if (props.hangingIndent) out.references.hangingIndent = props.hangingIndent;
  }

  const table = styleByName(styles, "Table", "Normal Table");
  if (table) {
    const run = readRun(firstChild(table, "rPr"));
    if (run.size) out.tables.size = run.size;
    const tblPr = firstChild(table, "tblPr");
    const borders = tblPr && firstChild(tblPr, "tblBorders");
    if (borders) {
      const val = (side) => attr(children(borders, side)[0] ?? { attrs: [] }, "w:val");
      const top = val("top");
      const inside = val("insideH");
      if (top === "single" && (inside === "nil" || inside === "none" || inside === undefined)) out.tables.style = "three-line";
      else if (top === "single") out.tables.style = "grid";
      else if (top === "nil" || top === "none") out.tables.style = "none";
    }
    const cellMar = tblPr && firstChild(tblPr, "tblCellMar");
    if (cellMar) {
      const margins = {};
      for (const side of ["top", "left", "bottom", "right"]) {
        const el = firstChild(cellMar, side);
        if (el && attr(el, "w:w") != null) margins[side] = length(attr(el, "w:w"));
      }
      if (Object.keys(margins).length) out.tables.cellMargins = margins;
    }
  }

  const footnote = styleByName(styles, "FootnoteText", "Footnote Text", "footnote text");
  if (footnote) {
    const props = readChainProps(styles, footnote);
    if (props.run.size) out.footnotes.size = props.run.size;
    if (props.spacing.line != null) out.footnotes.line = props.spacing.line;
  }

  const documentXml = pkg.getText("word/document.xml");
  if (documentXml) {
    const doc = readPart(documentXml);
    const sect = findAll(doc, "sectPr").pop();
    if (sect) {
      const pgSz = firstChild(sect, "pgSz");
      if (pgSz && attr(pgSz, "w:w") && attr(pgSz, "w:h")) {
        out.page.size = matchPageSize(Number(attr(pgSz, "w:w")), Number(attr(pgSz, "w:h")));
        if (attr(pgSz, "w:orient") === "landscape") out.page.orientation = "landscape";
      }
      const pgMar = firstChild(sect, "pgMar");
      if (pgMar) {
        out.page.margins = {};
        for (const side of ["top", "bottom", "left", "right"]) if (attr(pgMar, `w:${side}`) != null) out.page.margins[side] = length(attr(pgMar, `w:${side}`));
        if (attr(pgMar, "w:header") != null) out.page.header = length(attr(pgMar, "w:header"));
        if (attr(pgMar, "w:footer") != null) out.page.footer = length(attr(pgMar, "w:footer"));
      }
      const ln = firstChild(sect, "lnNumType");
      if (ln && attr(ln, "w:countBy") !== "0") out.lineNumbering = { mode: attr(ln, "w:restart") === "newPage" ? "newPage" : "continuous", countBy: Number(attr(ln, "w:countBy") ?? 1) };
      else if (!hasChild(sect, "lnNumType")) out.lineNumbering = "none";
      out.pageNumbers = { enabled: hasChild(sect, "footerReference") || hasChild(sect, "headerReference"), position: hasChild(sect, "footerReference") ? "footer" : "header" };
    }
  }

  // Percent line values and line-based spacing read fine; drop empty groups.
  return clean(out) ?? {};
}

function pick(object, keys) {
  const out = {};
  for (const key of keys) if (object[key] !== undefined && object[key] !== null) out[key] = object[key];
  return out;
}
