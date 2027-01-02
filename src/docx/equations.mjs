// Display equations: alignment and numbering.
//
// texmath drops \tag and \label, so the AST pass records every display
// equation in order (number, label) and this module matches that list
// against the m:oMathPara elements pandoc wrote. Word's own way of writing
// an equation with a number is an equation array (m:eqArr) with maxDist:
// the equation sits centered and the number flush with the right margin.

import { element, ensureChild, findEntries, firstChild, localName, replaceWith, setAttr } from "./xml.mjs";
import { jc, m, w } from "./build.mjs";
import { fieldBookmark } from "../ast/crossref.mjs";

/**
 * @param {object} doc parsed document.xml
 * @param {object} P compiled profile
 * @param {{ equations?: Array<{number: string|null, label: string|null}> }} ctx
 */
export function applyEquations(doc, P, ctx) {
  const stats = { display: 0, numbered: 0, skipped: [] };
  const entries = findEntries(doc, "oMathPara").filter((entry) => entry.parent && localName(entry.parent) === "p");
  stats.display = entries.length;
  const mode = P.equations.numbers;
  const numbers = ctx.equations ?? [];
  let nextId = 50000;
  const allocId = () => String(++nextId);
  if (mode === "none" || numbers.length === 0) {
    for (const { el, parent } of entries) {
      alignParagraph(el, P);
      labelParagraph(parent, el, numbers[entries.findIndex((e) => e.el === el)], allocId);
    }
    return stats;
  }
  if (numbers.length !== entries.length) {
    stats.skipped.push(`expected ${numbers.length} display equations, found ${entries.length}; numbering left out`);
    for (const { el, parent } of entries) {
      alignParagraph(el, P);
      labelParagraph(parent, el, numbers[entries.findIndex((e) => e.el === el)], allocId);
    }
    return stats;
  }
  entries.forEach(({ el, parent }, index) => {
    const info = numbers[index];
    alignParagraph(el, P);
    if (mode !== "table") labelParagraph(parent, el, info, allocId);
    if (!info?.number) return;
    const formatted = P.equations.numberFormat.replace("{n}", info.number);
    if (mode === "eqarr") {
      const omath = firstChild(el, "oMath");
      if (!omath) return;
      const body = m("e", {}, ...omath.children);
      const numberRow = m("e", {}, m("r", {}, m("t", {}, formatted)));
      omath.children = [m("eqArr", {}, m("eqArrPr", {}, m("maxDist", { "m:val": "1" })), body, numberRow)];
      stats.numbered++;
    } else if (mode === "inline") {
      const omath = firstChild(el, "oMath");
      if (!omath) return;
      omath.children.push(m("r", {}, m("rPr", {}, m("sty", { "m:val": "p" })), m("t", { "xml:space": "preserve" }, `    ${formatted}`)));
      stats.numbered++;
    } else if (mode === "table") {
      const table = equationTable(el, formatted, info, P, allocId);  // bookmarks sit inside the equation cell
      replaceWith(parent, el, table);
      stats.numbered++;
    }
  });
  return stats;
}

/** Bookmark a labelled equation's paragraph so \ref links have a target. Ids stay well above pandoc's. */
function labelParagraph(parent, el, info, allocId) {
  const names = [...new Set([...(info?.labels ?? []), ...(info?.label ? [info.label] : [])])];
  names.forEach((name) => {
    if (!name || !parent || parent.children.indexOf(el) < 0) return;
    const id = allocId();
    const at = parent.children.indexOf(el);
    parent.children.splice(at, 0, w("bookmarkStart", { "w:id": id, "w:name": name }));
    parent.children.splice(at + 2, 0, w("bookmarkEnd", { "w:id": id }));
  });
}

function alignParagraph(omathPara, P) {
  const pr = ensureChild(omathPara, "m:oMathParaPr", "oMathParaPr");
  const jcEl = ensureChild(pr, "m:jc", "oMathParaPr");
  setAttr(jcEl, "m:val", P.equations.align);
}

/** A borderless three-column table: [ ] [ equation ] [ (n) ]. */
function equationTable(omathPara, formatted, info, P, allocId) {
  const width = P.page.textWidth;
  const side = Math.round(width * 0.1);
  const middle = width - 2 * side;
  const omath = firstChild(omathPara, "oMath");
  const empty = w("p", {}, w("pPr", {}, w("spacing", { "w:before": 0, "w:after": 0 })));
  const names = [...new Set([...(info.labels ?? []), ...(info.label ? [info.label] : [])])].filter(Boolean);
  const eqIds = names.map(() => allocId());
  const marks = names.map((name, i) => w("bookmarkStart", { "w:id": eqIds[i], "w:name": name }));
  const ends = names.map((_, i) => w("bookmarkEnd", { "w:id": eqIds[i] }));
  const equation = w("p", {}, w("pPr", {}, w("spacing", { "w:before": 0, "w:after": 0 }), jc("center")), ...marks, omath ?? "", ...ends);
  // In fields mode, wrap just the bare equation number with Word-safe l2w_num_* bookmarks.
  let numChildren = [w("r", {}, w("t", {}, formatted))];
  if (info.number && names.length && P.crossrefs?.mode === "fields") {
    const idx = formatted.indexOf(info.number);
    const numIds = names.map(() => allocId());
    const numStarts = names.map((name, i) => w("bookmarkStart", { "w:id": numIds[i], "w:name": fieldBookmark("l2w_num", name) }));
    const numEnds = names.map((_, i) => w("bookmarkEnd", { "w:id": numIds[i] }));
    if (idx >= 0) {
      const pre = formatted.slice(0, idx);
      const post = formatted.slice(idx + info.number.length);
      numChildren = [
        ...(pre ? [w("r", {}, w("t", {}, pre))] : []),
        ...numStarts,
        w("r", {}, w("t", {}, info.number)),
        ...numEnds,
        ...(post ? [w("r", {}, w("t", {}, post))] : []),
      ];
    }
  }
  const number = w("p", {}, w("pPr", {}, w("spacing", { "w:before": 0, "w:after": 0 }), jc("right")), ...numChildren);
  const cell = (widthTwips, ...paragraphs) =>
    w("tc", {}, w("tcPr", {}, w("tcW", { "w:w": widthTwips, "w:type": "dxa" }), w("vAlign", { "w:val": "center" })), ...paragraphs);
  const row = w("tr", {}, w("trPr", {}, w("cantSplit")), cell(side, empty), cell(middle, equation), cell(side, number));
  return w(
    "tbl",
    {},
    w(
      "tblPr",
      {},
      w("tblW", { "w:w": width, "w:type": "dxa" }),
      element("w:jc", { "w:val": "center" }),
      w("tblBorders", {}, w("top", { "w:val": "nil" }), w("left", { "w:val": "nil" }), w("bottom", { "w:val": "nil" }), w("right", { "w:val": "nil" }), w("insideH", { "w:val": "nil" }), w("insideV", { "w:val": "nil" })),
      w("tblLayout", { "w:type": "fixed" }),
      w("tblCellMar", {}, w("top", { "w:w": 0, "w:type": "dxa" }), w("left", { "w:w": 0, "w:type": "dxa" }), w("bottom", { "w:w": 0, "w:type": "dxa" }), w("right", { "w:w": 0, "w:type": "dxa" })),
    ),
    w("tblGrid", {}, w("gridCol", { "w:w": side }), w("gridCol", { "w:w": middle }), w("gridCol", { "w:w": side })),
    row,
  );
}
