// Distill a profile from an existing .docx (a journal's Word template):
// fonts, sizes, spacing, heading and caption styles, table look and page
// geometry. Used by `profile from-docx` and by `--reference-doc`, where the
// template wins wherever it says something the profile also describes.

import { attr, children, firstChild, hasChild } from "./xml.mjs";
import { readPart } from "./xml.mjs";
import { OpcPackage } from "./package.mjs";

const length = (twips) => {
  const n = Number(twips);
  if (!Number.isFinite(n)) return null;
  if (n === 0) return "0pt";
  if (n % 1440 === 0) return `${n / 1440}in`;
  return `${Number((n / 20).toFixed(2))}pt`;
};

const pt = (halfPoints) => `${Number(halfPoints) / 2}pt`;

function styleByName(root, id, ...names) {
  for (const style of children(root, "style")) {
    if (attr(style, "w:styleId") === id) return style;
    const name = firstChild(style, "name");
    if (name && names.some((candidate) => attr(name, "w:val")?.toLowerCase() === candidate.toLowerCase())) return style;
  }
  return null;
}

function readSpacing(ppr) {
  if (!ppr) return {};
  const spacing = firstChild(ppr, "spacing");
  if (!spacing) return {};
  const out = {};
  const line = attr(spacing, "w:line");
  const rule = attr(spacing, "w:lineRule");
  if (line != null) out.line = rule === "auto" || rule == null ? Number((Number(line) / 240).toFixed(3)) : `${rule === "exact" ? "exact" : "atLeast"} ${length(line)}`;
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

function readRun(rpr) {
  if (!rpr) return {};
  const out = {};
  const fonts = firstChild(rpr, "rFonts");
  if (fonts) {
    out.latin = attr(fonts, "w:ascii") ?? attr(fonts, "w:asciiTheme") ?? null;
    out.eastAsia = attr(fonts, "w:eastAsia") ?? attr(fonts, "w:eastAsiaTheme") ?? null;
  }
  const sz = attr(rpr, "w:sz");
  if (sz != null) out.size = pt(sz);
  if (hasChild(rpr, "b") && attr(firstChild(rpr, "b"), "w:val") !== "0" && attr(firstChild(rpr, "b"), "w:val") !== "false") out.bold = true;
  if (hasChild(rpr, "b") && ["0", "false"].includes(attr(firstChild(rpr, "b"), "w:val"))) out.bold = false;
  if (hasChild(rpr, "i") && !["0", "false"].includes(attr(firstChild(rpr, "i"), "w:val"))) out.italic = true;
  const color = firstChild(rpr, "color");
  if (color && attr(color, "w:val") && !/auto|000000/i.test(attr(color, "w:val"))) out.color = attr(color, "w:val");
  return out;
}

const ALIGN = { left: "left", center: "center", right: "right", both: "justify", start: "left", end: "right", distribute: "justify" };

function readAlign(ppr) {
  const jc = ppr && firstChild(ppr, "jc");
  return jc ? ALIGN[attr(jc, "w:val")] ?? null : null;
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
  const out = { fonts: {}, paragraph: {}, headings: {}, captions: {}, tables: {}, footnotes: {}, page: {} };

  const defaults = firstChild(styles, "docDefaults");
  const rprDefault = defaults && firstChild(firstChild(defaults, "rPrDefault") ?? defaults, "rPr");
  Object.assign(out.fonts, pick(readRun(rprDefault), ["latin", "eastAsia", "size"]));
  const pprDefault = defaults && firstChild(defaults, "pPrDefault");
  const defaultSpacing = readSpacing(pprDefault && firstChild(pprDefault, "pPr"));
  if (defaultSpacing.after != null) out.paragraph.after = defaultSpacing.after;

  const normal = styleByName(styles, "Normal", "Normal");
  if (normal) {
    Object.assign(out.fonts, pick(readRun(firstChild(normal, "rPr")), ["latin", "eastAsia", "size"]));
    Object.assign(out.paragraph, readSpacing(firstChild(normal, "pPr")));
  }
  const body = styleByName(styles, "BodyText", "Body Text", "BodyText") ?? normal;
  if (body) {
    const ppr = firstChild(body, "pPr");
    const spacing = readSpacing(ppr);
    if (Object.keys(spacing).length) out.paragraph = { ...out.paragraph, ...spacing };
    const align = readAlign(ppr);
    if (align) out.paragraph.align = align;
    const ind = ppr && firstChild(ppr, "ind");
    if (ind && attr(ind, "w:firstLine") && attr(ind, "w:firstLine") !== "0") out.paragraph.firstLineIndent = length(attr(ind, "w:firstLine"));
    const run = readRun(firstChild(body, "rPr"));
    if (run.size) out.fonts.size = run.size;
  }

  for (let level = 1; level <= 6; level++) {
    const style = styleByName(styles, `Heading${level}`, `heading ${level}`, `Heading${level}`);
    if (!style) continue;
    const ppr = firstChild(style, "pPr");
    const heading = {};
    Object.assign(heading, pick(readSpacing(ppr), ["line", "before", "after"]));
    const align = readAlign(ppr);
    if (align) heading.align = align;
    const run = readRun(firstChild(style, "rPr"));
    Object.assign(heading, pick(run, ["size", "bold", "italic", "color"]));
    if (hasChild(style, "keepNext")) heading.keepNext = true;
    if (Object.keys(heading).length) out.headings[level] = heading;
  }

  const caption = styleByName(styles, "Caption", "Caption");
  const imageCaption = styleByName(styles, "ImageCaption", "Image Caption", "Image Caption");
  for (const style of [imageCaption, caption]) {
    if (!style) continue;
    const ppr = firstChild(style, "pPr");
    const run = readRun(firstChild(style, "rPr"));
    Object.assign(out.captions, pick(run, ["size", "italic", "bold"]), pick(readSpacing(ppr), ["line", "before", "after"]));
    const align = readAlign(ppr);
    if (align) out.captions.align = align;
  }

  const table = styleByName(styles, "Table", "Table", "Normal Table");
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
    const run = readRun(firstChild(footnote, "rPr"));
    if (run.size) out.footnotes.size = run.size;
    const spacing = readSpacing(firstChild(footnote, "pPr"));
    if (spacing.line != null) out.footnotes.line = spacing.line;
  }

  const documentXml = pkg.getText("word/document.xml");
  if (documentXml) {
    const doc = readPart(documentXml);
    const sect = children(doc, "sectPr").pop();
    if (sect) {
      const pgSz = firstChild(sect, "pgSz");
      if (pgSz && attr(pgSz, "w:w") && attr(pgSz, "w:h")) {
        out.page.size = `${length(attr(pgSz, "w:w"))} x ${length(attr(pgSz, "w:h"))}`;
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
