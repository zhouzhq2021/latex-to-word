// Distill a profile from an existing .docx (a journal's Word template):
// fonts, sizes, spacing, heading and caption styles, table look and page
// geometry. Used by `profile from-docx` and by `--reference-doc`, where the
// template wins wherever it says something the profile also describes.

import { attr, children, findAll, firstChild, hasChild, localName, readPart, textContent } from "./xml.mjs";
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
  Object.assign(out.fonts, pick(readRun(rprDefault), ["latin", "size"]));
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
  // Journals name the running text style differently (Springer Nature "Body Text",
  // MDPI "Main Text", Science Partner Journals "Paragraph", many others just
  // Normal); these are the ones seen in publisher templates.
  // Most specific first: "Paragraph"/"Main Text" are the running-text styles
  // of SPJ and MDPI templates, "Base_Text" is only their parent.
  const body = styleByName(styles, "BodyText", "Body Text", "MainText", "Main Text", "Main text", "Maintext0", "Paragraph", "ContinuedParagraph", "SX-Bodytext", "SX-Bodytextflush", "ParaText", "TextBody", "Text Body", "Bodytext", "BaseText", "Base_Text") ?? normal;
  if (body) {
    const props = readChainProps(styles, body);
    if (Object.keys(props.spacing).length) out.paragraph = { ...out.paragraph, ...props.spacing };
    if (props.align) out.paragraph.align = props.align;
    if (props.firstLineIndent) out.paragraph.firstLineIndent = props.firstLineIndent;
    else if (props.hangingIndent) out.paragraph.firstLineIndent = "0pt";
    if (props.run.size) out.fonts.size = props.run.size;
  }

  // Not "Head": in Science Partner Journals templates that is the first-level
  // section heading; the article title is "SX-Title".
  const titleStyle = styleByName(styles, "Title", "Title1", "Title2", "SX-Title", "SX-Articlehead", "ArticleTitle", "Article Title", "PaperTitle", "FrontTitle", "Front/Title", "Front Title", "Articlehead");
  let titleOwnsSize = false;
  if (titleStyle) {
    const props = readChainProps(styles, titleStyle);
    Object.assign(out.title, pick(props.run, ["size", "bold"]), pick(props.spacing, ["before", "after"]));
    if (props.align) out.title.align = props.align;
    // A title style that only inherits Normal's size (MDPI's "Title1") has not
    // really said anything: the title's run formatting may then fill in.
    titleOwnsSize = readChainProps(styles, { ...titleStyle, children: titleStyle.children.filter((c) => localName(c) !== "basedOn") }).run.size != null;
    if (!titleOwnsSize && titleStyleIds.has(attr(titleStyle, "w:styleId").toLowerCase())) delete out.title.size;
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

  // Figure legends and table titles: publishers use one style for both
  // ("Legend") or two ("TableTitle" + "Legend"); the first found sets the
  // size, the figure legend wins for alignment.
  const captionStyles = ["Legend", "FigureLegend", "Figure Legend", "FigLegend", "Fig. Legend", "FigCaption", "Fig. Caption", "ImageCaption", "Image Caption", "TableCaption", "Table Caption", "TableTitle", "TableLegend", "Caption", "SX-Legend", "SX-Tabletitle", "SX-Tablelegend"]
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

  const refsStyle = styleByName(styles, "Bibliography", "References", "Referencesandnotes", "References and notes", "Literature", "RefList", "Reference List", "References-References", "SX-References", "Citations", "WorksCited", "Works Cited");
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

  if (out.tables?.size == null) {
    const tableText = styleByName(styles, "TableBody", "Table Text", "Tabletext", "SX-Tabletext", "TableGrid", "Table Contents", "TableParagraph");
    if (tableText) {
      const run = readChainProps(styles, tableText).run;
      if (run.size) out.tables = { ...out.tables, size: run.size };
    }
  }

  // Title block: authors, affiliations, abstract and keywords as the template styles them.
  const titleBlock = {};
  const blockStyle = (names) => { const st = styleByName(styles, ...names); return st ? readChainProps(styles, st) : null; };
  const author = blockStyle(["Authors", "AuthorsFull", "Authors Full", "Authornames", "Author Names", "AuthorName", "Author", "SX-Authornames"]);
  if (author) {
    titleBlock.author = { ...pick(author.run, ["size", "bold", "italic"]), ...pick(author.spacing, ["before", "after", "line"]) };
    if (author.align) titleBlock.author.align = author.align;
  }
  const affiliation = blockStyle(["Affiliations", "Addresses", "Affiliation", "SX-Affiliation", "AuthorAddress", "Address"]);
  if (affiliation) {
    titleBlock.affiliation = { ...pick(affiliation.run, ["size"]), ...pick(affiliation.spacing, ["after", "line"]) };
    if (affiliation.align) titleBlock.affiliation.align = affiliation.align;
  }
  const abstractStyle = blockStyle(["Abstract", "AbstractSummary", "Abstract/Summary", "SX-Abstract"]);
  if (abstractStyle) {
    titleBlock.abstract = { ...pick(abstractStyle.run, ["size"]), ...pick(abstractStyle.spacing, ["before", "after", "line"]) };
    if (abstractStyle.align) titleBlock.abstract.align = abstractStyle.align;
  }
  const keywords = blockStyle(["Keywords", "Keyword", "KeyWords"]);
  if (keywords) {
    titleBlock.keywords = { ...pick(keywords.run, ["size", "bold", "italic"]), ...pick(keywords.spacing, ["before", "after", "line"]) };
    if (keywords.align) titleBlock.keywords.align = keywords.align;
  }
  if (Object.keys(titleBlock).length) out.titleBlock = titleBlock;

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
      // Later sections inherit the header/footer of earlier ones when they
      // declare none, so page numbers are looked up across every section.
      out.pageNumbers = pageNumbers(pkg, findAll(doc, "sectPr"));
    }
    sampleDirectFormatting(doc, out, styles);
  }

  // Percent line values and line-based spacing read fine; drop empty groups.
  return clean(out) ?? {};
}

/**
 * Journal templates are submission skeletons: the styles name each
 * paragraph's role, but the format is often applied directly, and the
 * template's own instruction paragraphs can contradict the style (MDPI's
 * "Main Text" style says double, its sample paragraphs say 1.5). Direct
 * formatting therefore only fills gaps — it never overrides what a style
 * says — and whatever contradicts a style is reported in `out.warnings` so
 * the user decides, instead of the distiller guessing.
 */
function sampleDirectFormatting(doc, out, styles) {
  const bodyStyle = styleByName(styles, "BodyText", "Body Text", "MainText", "Main Text", "Maintext0", "Paragraph", "ContinuedParagraph", "SX-Bodytext", "ParaText", "TextBody", "Text Body", "BaseText", "Base_Text");
  const bodyIds = new Set([bodyStyle && attr(bodyStyle, "w:styleId"), ...(bodyStyle ? descendants(styles, attr(bodyStyle, "w:styleId")) : [])].filter(Boolean));
  if (!bodyIds.size) bodyIds.add("Normal");
  const mode = (values) => {
    const counts = new Map();
    for (const v of values) if (v != null) counts.set(typeof v === "string" ? v : JSON.stringify(v), { v: (counts.get(typeof v === "string" ? v : JSON.stringify(v))?.v ?? v), n: (counts.get(typeof v === "string" ? v : JSON.stringify(v))?.n ?? 0) + 1 });
    return [...counts.values()].sort((a, b) => b.n - a.n)[0]?.v;
  };
  const lines = [];
  const headingSizes = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  const titleSizes = [];
  for (const p of findAll(doc, "p")) {
    const ppr = firstChild(p, "pPr");
    const styleEl = ppr && firstChild(ppr, "pStyle");
    const id = styleEl && attr(styleEl, "w:val");
    const text = textOf(p);
    if (text.length < 12) continue;
    const spacingEl = ppr && firstChild(ppr, "spacing");
    const sizes = findAll(p, "r").map((r) => { const sz = firstChild(r, "sz") ?? (firstChild(r, "rPr") && firstChild(firstChild(r, "rPr"), "sz")); return sz && attr(sz, "w:val"); }).filter(Boolean);
    const level = id ? headingLevelOf(styles, id) : 0;
    if (level) {
      if (sizes.length) headingSizes[level].push(mode(sizes));
      continue;
    }
    if (titleStyleIds.has((id ?? "").toLowerCase()) && sizes.length) {
      titleSizes.push(mode(sizes));
      continue;
    }
    if (!bodyIds.has(id ?? "Normal") || text.length < 120 || !spacingEl) continue;
    const sp = readSpacing(ppr);
    if (sp.line != null) lines.push(sp.line);
  }
  const warn = (message) => (out.warnings ??= []).push(message);
  const line = mode(lines);
  if (line != null) {
    if (out.paragraph?.line == null) out.paragraph = { ...out.paragraph, line };
    else if (String(out.paragraph.line) !== String(line)) warn(`body style says line spacing ${out.paragraph.line}, the template's own body paragraphs use ${line} — confirm against the journal's guide`);
  }
  for (const [level, sizes] of Object.entries(headingSizes)) {
    const size = mode(sizes);
    if (size && out.headings?.[level]?.size == null) out.headings = { ...out.headings, [level]: { ...(out.headings?.[level] ?? {}), size: pt(size) } };
  }
  const titleSize = mode(titleSizes);
  if (titleSize && out.title?.size == null) out.title = { ...out.title, size: pt(titleSize) };
}

/** Style ids that derive from `id` through basedOn. */
function descendants(styles, id) {
  const out = [];
  let grew = true;
  const known = new Set([id]);
  while (grew) {
    grew = false;
    for (const style of children(styles, "style")) {
      const sid = attr(style, "w:styleId");
      if (known.has(sid)) continue;
      const based = firstChild(style, "basedOn");
      if (based && known.has(attr(based, "w:val"))) {
        known.add(sid);
        out.push(sid);
        grew = true;
      }
    }
  }
  return out;
}

const titleStyleIds = new Set(["title", "title1", "title2", "sx-title", "sx-articlehead", "articletitle", "papertitle", "fronttitle", "front/title", "front title", "articlehead"]);

/** Heading level (1-6) of a paragraph style id, following basedOn; 0 if none. */
function headingLevelOf(styles, id) {
  const style = styleByName(styles, id);
  if (!style) return 0;
  const ppr = firstChild(style, "pPr");
  const outline = ppr && firstChild(ppr, "outlineLvl");
  if (outline) {
    const n = Number(attr(outline, "w:val"));
    if (n >= 0 && n < 6) return n + 1;
  }
  const m = /^(?:heading|head|level\s*)?(\d)$/i.exec(id) ?? /^head[ _-]?(\d)$/i.exec(attr(firstChild(style, "name") ?? { attrs: [] }, "w:val") ?? "");
  return m ? Number(m[1]) : 0;
}

/** Page numbers exist when a header or footer part carries a PAGE field. */
function pageNumbers(pkg, sections) {
  // Default-page references decide; a "first" header/footer of a journal
  // template often carries the citation line instead.
  const refs = sections.flatMap((sect) => [...children(sect, "headerReference"), ...children(sect, "footerReference")]).sort((a, b) => (attr(a, "w:type") === "default" ? -1 : 1) - (attr(b, "w:type") === "default" ? -1 : 1));
  const where = (ref) => (localName(ref) === "footerReference" ? "footer" : "header");
  for (const ref of refs) {
    const part = partByRelationship(pkg, attr(ref, "r:id"));
    if (part && hasField(part, "PAGE")) return { enabled: true, position: where(ref) };
  }
  // References exist but none carries a PAGE field: a running head only.
  const first = refs[0];
  return { enabled: false, position: first ? where(first) : "footer" };
}

function partByRelationship(pkg, rid) {
  const rels = pkg.getText("word/_rels/document.xml.rels");
  if (!rels) return null;
  const root = readPart(rels);
  for (const rel of findAll(root, "Relationship")) {
    if (attr(rel, "Id") === rid) {
      const target = attr(rel, "Target") ?? "";
      const name = target.startsWith("/") ? target.slice(1) : `word/${target}`;
      return pkg.getText(name) ?? null;
    }
  }
  return null;
}

function hasField(xml, code) {
  // Complex fields: <w:instrText> PAGE </w:instrText>; simple: <w:fldSimple w:instr="PAGE …">.
  const instr = [...xml.matchAll(/<(?:\w+:)?instrText[^>]*>([^<]*)</g)].map((m) => m[1]);
  const simple = [...xml.matchAll(/<(?:\w+:)?fldSimple[^>]*w:instr="([^"]*)"/g)].map((m) => m[1]);
  return [...instr, ...simple].some((text) => new RegExp(`^\\s*${code}\\b`).test(text));
}

/** Text of a paragraph element. */
const textOf = (p) => textContent(p);

function pick(object, keys) {
  const out = {};
  for (const key of keys) if (object[key] !== undefined && object[key] !== null) out[key] = object[key];
  return out;
}
