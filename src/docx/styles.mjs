// styles.xml from a profile.
//
// Pandoc names the styles it uses (Body Text, First Paragraph, Compact,
// Image Caption, Table Caption, Captioned Figure, Bibliography, Source
// Code, …); this module rewrites exactly those, plus the document defaults,
// so every paragraph pandoc emits lands on a style the profile describes.
// Two extra styles are added: Table Text (cell paragraphs) and Equation.

import { attr, children, clone, detach, firstChild } from "./xml.mjs";
import { SINGLE, borders, jc, rFonts, size, spacing, w } from "./build.mjs";

function findStyle(root, id) {
  for (const style of children(root, "style")) {
    if (attr(style, "w:styleId") === id) return style;
  }
  return null;
}

function replaceStyle(root, style) {
  const id = attr(style, "w:styleId");
  const existing = findStyle(root, id);
  if (existing) {
    const index = root.children.indexOf(existing);
    root.children.splice(index, 1, style);
  } else {
    root.children.push(style);
  }
  return style;
}

function styleHead(id, name, { type = "paragraph", based = null, next = null, custom = false, qFormat = true, uiPriority = null, semiHidden = false } = {}) {
  const style = w("style", { "w:type": type, ...(custom ? { "w:customStyle": "1" } : {}), "w:styleId": id });
  style.children.push(w("name", { "w:val": name }));
  if (based) style.children.push(w("basedOn", { "w:val": based }));
  if (next) style.children.push(w("next", { "w:val": next }));
  if (semiHidden) style.children.push(w("semiHidden"));
  if (uiPriority != null) style.children.push(w("uiPriority", { "w:val": uiPriority }));
  if (qFormat) style.children.push(w("qFormat"));
  return style;
}

function withProps(style, ppr, rpr) {
  if (ppr && ppr.length) {
    const el = w("pPr");
    el.children.push(...ppr.filter(Boolean));
    style.children.push(el);
  }
  if (rpr && rpr.length) {
    const el = w("rPr");
    el.children.push(...rpr.filter(Boolean));
    style.children.push(el);
  }
  return style;
}

const textRpr = (P, { halfPoints, bold, italic, color, allCaps } = {}) => [
  rFonts(P.fonts),
  ...(bold ? [w("b"), w("bCs")] : []),
  ...(italic ? [w("i"), w("iCs")] : []),
  ...(allCaps ? [w("caps"), w("smallCaps")] : []),
  ...(color ? [w("color", { "w:val": color })] : []),
  ...size(halfPoints ?? P.fonts.size),
];

function keep(heading) {
  return [...(heading.keepNext ? [w("keepNext")] : []), ...(heading.keepLines ? [w("keepLines")] : [])];
}

/**
 * Rewrite styles.xml in place. `P` is a compiled profile.
 * @returns {string[]} ids of the styles that were defined
 */
export function buildStyles(root, P) {
  const defined = [];
  const body = P.paragraph;
  const fonts = P.fonts;

  // Document defaults: fonts, size, language; no default paragraph spacing.
  const defaults = firstChild(root, "docDefaults");
  if (defaults) {
    const rprDefault = firstChild(defaults, "rPrDefault");
    if (rprDefault) {
      for (const child of [...rprDefault.children]) detach(rprDefault, child);
      const rpr = w("rPr");
      rpr.children.push(rFonts(fonts), ...size(fonts.size), w("lang", { "w:val": fonts.language ?? "en-US", "w:eastAsia": isCjkLanguage(fonts.language) ? fonts.language : "en-US", "w:bidi": "ar-SA" }));
      rprDefault.children.push(rpr);
    }
    for (const child of children(defaults, "pPrDefault")) detach(defaults, child);
    const pprDefault = w("pPrDefault");
    pprDefault.children.push(w("pPr", {}, w("spacing", { "w:after": 0 })));
    defaults.children.push(pprDefault);
  }

  // Theme fonts and theme colors anywhere else would resurface on styles we
  // do not rebuild (Title, Author, TOC…): swap them for the profile fonts.
  retheme(root, fonts);

  const Normal = styleHead("Normal", "Normal");
  Normal.attrs.unshift(["w:default", "1"]);
  replaceStyle(root, Normal);
  defined.push("Normal");

  replaceStyle(
    root,
    withProps(
      styleHead("BodyText", "Body Text", { based: "Normal", next: "BodyText" }),
      [spacing(body), jc(body.align), ...(body.firstLineIndent ? [w("ind", { "w:firstLine": body.firstLineIndent })] : []), w("widowControl")],
      textRpr(P),
    ),
  );
  defined.push("BodyText");

  replaceStyle(root, styleHead("FirstParagraph", "First Paragraph", { based: "BodyText", next: "BodyText", custom: true }));
  defined.push("FirstParagraph");

  replaceStyle(
    root,
    withProps(
      styleHead("Compact", "Compact", { based: "BodyText", custom: true }),
      [spacing(P.lists.spacing), jc("left")],
      [],
    ),
  );
  defined.push("Compact");

  for (let level = 1; level <= 6; level++) {
    const h = P.headings[level];
    replaceStyle(
      root,
      withProps(
        styleHead(`Heading${level}`, `heading ${level}`, { based: "Normal", next: "BodyText", uiPriority: 9 }),
        [
          ...keep(h),
          ...(h.pageBreakBefore ? [w("pageBreakBefore")] : []),
          spacing(h.spacing),
          jc(h.align),
          w("outlineLvl", { "w:val": level - 1 }),
        ],
        textRpr(P, { halfPoints: h.size, bold: h.bold, italic: h.italic, color: h.color, allCaps: h.allCaps }),
      ),
    );
    defined.push(`Heading${level}`);
  }

  const title = P.title;
  replaceStyle(
    root,
    withProps(styleHead("Title", "Title", { based: "Normal", next: "Author" }), [w("keepNext"), spacing(title.spacing), jc(title.align)], textRpr(P, { halfPoints: title.size, bold: title.bold })),
  );
  defined.push("Title");

  // Title block: authors, affiliations, date, abstract, keywords.
  const tb = P.titleBlock;
  const blockStyle = (id, name, s, { custom = false, next = "BodyText", keepNext = false } = {}) => {
    replaceStyle(
      root,
      withProps(
        styleHead(id, name, { based: "Normal", next, custom }),
        [...(keepNext ? [w("keepNext")] : []), spacing(s.spacing), jc(s.align)],
        textRpr(P, { halfPoints: s.size ?? fonts.size, bold: s.bold }),
      ),
    );
    defined.push(id);
  };
  blockStyle("Author", "Author", tb.author, { next: "Author" });
  blockStyle("Affiliation", "Affiliation", tb.affiliation, { custom: true, next: "Affiliation" });
  blockStyle("Date", "Date", tb.date);
  blockStyle("AbstractTitle", "Abstract Title", tb.abstractHeading, { keepNext: true, next: "Abstract" });
  blockStyle("Abstract", "Abstract", tb.abstract);
  blockStyle("Keywords", "Keywords", tb.keywords, { custom: true });

  const cap = P.captions;
  replaceStyle(
    root,
    withProps(
      styleHead("Caption", "Caption", { based: "Normal" }),
      [w("keepLines"), spacing(cap.spacing), jc(cap.align)],
      textRpr(P, { halfPoints: cap.size, italic: cap.italic, bold: cap.bold }),
    ),
  );
  replaceStyle(root, styleHead("ImageCaption", "Image Caption", { based: "Caption", custom: true }));
  replaceStyle(
    root,
    withProps(styleHead("TableCaption", "Table Caption", { based: "Caption", custom: true }), [w("keepNext")], []),
  );
  defined.push("Caption", "ImageCaption", "TableCaption");

  replaceStyle(
    root,
    withProps(styleHead("CaptionedFigure", "Captioned Figure", { based: "Figure", custom: true }), [
      ...(P.figures.keepWithCaption ? [w("keepNext")] : []),
      spacing({ ...body, before: P.figures.before, after: { twips: 0, lines: null } }),
      jc(P.figures.align),
    ], []),
  );
  defined.push("CaptionedFigure");

  replaceStyle(
    root,
    withProps(
      styleHead("TableText", "Table Text", { based: "BodyText", custom: true }),
      [spacing({ line: P.tables.line, before: { twips: 0, lines: null }, after: { twips: 0, lines: null } }), jc("left")],
      textRpr(P, { halfPoints: P.tables.size }),
    ),
  );
  defined.push("TableText");

  const references = P.references;
  replaceStyle(
    root,
    withProps(
      styleHead("Bibliography", "Bibliography", { based: "Normal", next: "Bibliography" }),
      [
        spacing(references.spacing),
        ...(references.hangingIndent ? [w("ind", { "w:left": references.hangingIndent, "w:hanging": references.hangingIndent })] : []),
      ],
      textRpr(P),
    ),
  );
  defined.push("Bibliography");

  replaceStyle(
    root,
    withProps(styleHead("FootnoteText", "Footnote Text", { based: "Normal", next: "FootnoteText", uiPriority: 9 }), [spacing({ line: P.footnotes.line, before: { twips: 0, lines: null }, after: { twips: 0, lines: null } })], textRpr(P, { halfPoints: P.footnotes.size })),
  );
  defined.push("FootnoteText");

  replaceStyle(root, withProps(styleHead("SourceCode", "Source Code", { based: "Normal", next: "BodyText", custom: true }), [spacing({ line: toSingleLine(), before: { twips: 0, lines: null }, after: { twips: 120, lines: null } })], [w("rFonts", { "w:ascii": fonts.code, "w:hAnsi": fonts.code, "w:cs": fonts.code, "w:eastAsia": fonts.eastAsia ?? fonts.latin }), ...size(P.code.size)]));
  replaceStyle(root, withProps(styleHead("VerbatimChar", "Verbatim Char", { type: "character", custom: true }), [], [w("rFonts", { "w:ascii": fonts.code, "w:hAnsi": fonts.code, "w:cs": fonts.code })]));
  defined.push("SourceCode", "VerbatimChar");

  if (P.links.style === "plain") {
    const hyperlink = findStyle(root, "Hyperlink");
    if (hyperlink) {
      for (const rpr of children(hyperlink, "rPr")) for (const color of children(rpr, "color")) detach(rpr, color);
    }
  }

  buildTableStyle(root, P);
  defined.push("Table");
  return defined;
}

function toSingleLine() {
  return { line: 240, lineRule: "auto" };
}

function isCjkLanguage(language) {
  return /^(zh|ja|ko)(-|$)/i.test(language ?? "");
}

/** Replace theme fonts/colors with explicit ones in every remaining style. */
function retheme(root, fonts) {
  for (const style of children(root, "style")) {
    for (const rpr of children(style, "rPr")) {
      for (const rfonts of children(rpr, "rFonts")) {
        if (rfonts.attrs.some(([key]) => /Theme$/.test(key))) {
          const index = rpr.children.indexOf(rfonts);
          rpr.children.splice(index, 1, rFonts(fonts, null));
        }
      }
      for (const color of children(rpr, "color")) {
        if (color.attrs.some(([key]) => key.startsWith("w:theme"))) {
          const index = rpr.children.indexOf(color);
          rpr.children.splice(index, 1, w("color", { "w:val": "auto" }));
        }
      }
    }
  }
}

function buildTableStyle(root, P) {
  const existing = findStyle(root, "Table") ?? styleHead("Table", "Table", { type: "table", based: "TableNormal" });
  existing.attrs = [
    ["w:type", "table"],
    ...(attr(existing, "w:default") === "1" ? [["w:default", "1"]] : []),
    ["w:styleId", "Table"],
  ];
  for (const tag of ["tblPr", "tblStylePr"]) for (const el of children(existing, tag)) detach(existing, el);

  const style = P.tables.style;
  const rule = style === "three-line" ? { top: SINGLE(12), left: "nil", bottom: SINGLE(12), right: "nil", insideH: "nil", insideV: "nil" }
    : style === "grid" ? { top: SINGLE(4), left: SINGLE(4), bottom: SINGLE(4), right: SINGLE(4), insideH: SINGLE(4), insideV: SINGLE(4) }
    : { top: "nil", left: "nil", bottom: "nil", right: "nil", insideH: "nil", insideV: "nil" };
  const margins = P.tables.cellMargins;
  const tblPr = w(
    "tblPr",
    {},
    w("tblInd", { "w:w": 0, "w:type": "dxa" }),
    borders("tblBorders", rule),
    w(
      "tblCellMar",
      {},
      w("top", { "w:w": margins.top, "w:type": "dxa" }),
      w("left", { "w:w": margins.left, "w:type": "dxa" }),
      w("bottom", { "w:w": margins.bottom, "w:type": "dxa" }),
      w("right", { "w:w": margins.right, "w:type": "dxa" }),
    ),
  );
  // Conditional formatting for the header row: the rule under it and, for
  // three-line tables, nothing else.
  const firstRow = w(
    "tblStylePr",
    { "w:type": "firstRow" },
    w("tcPr", {}, w("tcBorders", {}, w("bottom", { "w:val": "single", "w:sz": style === "none" ? 0 : 6, "w:space": 0, "w:color": "auto" })), w("vAlign", { "w:val": "center" })),
  );
  existing.children.push(tblPr, w("rPr", {}, rFonts(P.fonts), ...size(P.tables.size)), firstRow);
  replaceStyle(root, existing);
}

/** Style ids pandoc's docx writer relies on; missing ones are copied from its default reference.docx. */
export const REQUIRED_PANDOC_STYLES = [
  "Normal", "BodyText", "FirstParagraph", "Compact", "Title", "Subtitle", "Author", "Date", "Abstract", "AbstractTitle",
  "Bibliography", "Heading1", "Heading2", "Heading3", "Heading4", "Heading5", "Heading6", "Heading7", "Heading8", "Heading9",
  "BlockText", "FootnoteText", "DefinitionTerm", "Definition", "Caption", "ImageCaption", "TableCaption", "Figure",
  "CaptionedFigure", "TOCHeading", "SourceCode", "VerbatimChar", "FootnoteReference", "Hyperlink", "Table",
];

/** Copy styles missing in `root` from pandoc's default `defaults`. Returns the ids copied. */
export function addMissingStyles(root, defaults) {
  const copied = [];
  for (const id of REQUIRED_PANDOC_STYLES) {
    if (findStyle(root, id)) continue;
    const source = findStyle(defaults, id);
    if (!source) continue;
    root.children.push(clone(source));
    copied.push(id);
  }
  return copied;
}
