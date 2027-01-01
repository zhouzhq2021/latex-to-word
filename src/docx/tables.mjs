// Tables: three-line (booktabs-like) or grid rules, content-aware column
// widths that fill the text width, repeating header rows, and a dedicated
// cell paragraph style.
//
// Pandoc gives every table equal-width fixed columns and whatever borders
// its default style has. The width algorithm below looks at the text in each
// column (longest header word, longest cell) and distributes the text width
// so that narrow columns get what they need and wide ones share the rest.

import { attr, children, detach, ensureChild, findAll, firstChild, hasChild, insertOrdered, localName, setAttr, setOrdered } from "./xml.mjs";
import { SINGLE, borders, jc, w } from "./build.mjs";
import { pStyleId } from "./paragraphs.mjs";

const HEADER_STYLE = new Set(["Compact", "BodyText", "FirstParagraph"]);

function cellText(cell) {
  let out = "";
  for (const p of children(cell, "p")) for (const t of children(p, "t")) out += t.children.map((c) => c.text ?? "").join("");
  return out.replace(/\s+/g, " ").trim();
}

/** Distribute `total` twips over columns weighted by `weights`, honoring minimums. */
export function distributeWidths(weights, mins, total) {
  const floor = mins.slice();
  const floorSum = floor.reduce((acc, v) => acc + v, 0);
  if (floorSum > total) {
    const scale = total / floorSum;
    for (let i = 0; i < floor.length; i++) floor[i] = Math.floor(floor[i] * scale);
  }
  const sum = weights.reduce((acc, v) => acc + v, 0) || 1;
  const widths = weights.map((v) => (v / sum) * total);
  for (let pass = 0; pass < 6; pass++) {
    const small = widths.map((v, index) => (v < floor[index] ? index : -1)).filter((index) => index >= 0);
    if (small.length === 0 || small.length === widths.length) break;
    const need = small.reduce((acc, index) => acc + (floor[index] - widths[index]), 0);
    for (const index of small) widths[index] = floor[index];
    const donors = widths.map((_, index) => index).filter((index) => !small.includes(index));
    const spare = donors.reduce((acc, index) => acc + Math.max(0, widths[index] - floor[index]), 0);
    if (spare <= 0) break;
    for (const index of donors) widths[index] -= (need * Math.max(0, widths[index] - floor[index])) / spare;
  }
  const rounded = widths.map((v) => Math.round(v));
  rounded[rounded.length - 1] += total - rounded.reduce((acc, v) => acc + v, 0);
  return rounded;
}

function tableRows(table) {
  const rows = [];
  const visit = (node) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (localName(child) === "tr") rows.push(child);
      else visit(child);
    }
  };
  visit(table);
  return rows;
}

/**
 * Rewrite every table in `doc` per the profile.
 * @returns {{tables: number, scaled: number, nonRectangular: number}}
 */
export function applyTables(doc, P) {
  const stats = { tables: 0, fitted: 0, nonRectangular: 0 };
  const body = firstChild(doc, "body");
  if (!body) return stats;
  for (const table of children(body, "tbl")) {
    stats.tables++;
    decorateTable(table, P, stats);
  }
  return stats;
}

function decorateTable(table, P, stats) {
  const rows = tableRows(table);
  const grid = firstChild(table, "tblGrid");
  const cols = grid ? children(grid, "gridCol").map((col) => Number(attr(col, "w:w"))) : [];
  const tblPr = ensureChild(table, "w:tblPr", "tblPr");

  // Header row: the first row pandoc flagged, else the first row.
  let headerIndex = rows.findIndex((row) => hasChild(ensureChild(row, "w:trPr", "trPr"), "tblHeader"));
  if (headerIndex < 0) headerIndex = 0;

  const cellsOf = (row) => children(row, "tc");
  const rectangular = rows.length > 0 && rows.every((row) => cellsOf(row).length === cols.length) && cols.length > 0;

  // Widths.
  let widths = cols;
  if (rectangular && P.tables.widths === "fit") {
    const weights = Array(cols.length).fill(4);
    const mins = Array(cols.length).fill(720);
    rows.forEach((row, rowIndex) => {
      cellsOf(row).forEach((cell, index) => {
        const text = cellText(cell);
        weights[index] = Math.max(weights[index], Math.min(42, Math.max(4, text.length)));
        if (rowIndex === headerIndex && text) {
          const longest = Math.max(...text.split(/\s+/).map((tok) => tok.length), 0);
          mins[index] = Math.max(mins[index], Math.ceil(longest * 125) + 220);
        }
      });
    });
    widths = distributeWidths(weights, mins, P.page.textWidth);
    stats.fitted++;
  } else if (cols.length > 0) {
    // Keep pandoc's proportions but stretch or shrink them to the text width.
    const total = cols.reduce((acc, v) => acc + v, 0);
    if (total > 0 && P.tables.widths !== "auto") {
      widths = cols.map((v) => Math.round((v / total) * P.page.textWidth));
      widths[widths.length - 1] += P.page.textWidth - widths.reduce((acc, v) => acc + v, 0);
    }
    if (!rectangular) stats.nonRectangular++;
  }

  if (P.tables.widths !== "auto" && widths.length === cols.length && grid) {
    children(grid, "gridCol").forEach((col, index) => setAttr(col, "w:w", widths[index]));
  }

  // Table properties: width, alignment, layout.
  if (P.tables.widths !== "auto") {
    setOrdered(tblPr, w("tblW", { "w:w": P.page.textWidth, "w:type": "dxa" }), "tblPr");
    setOrdered(tblPr, w("tblLayout", { "w:type": "fixed" }), "tblPr");
  } else {
    setOrdered(tblPr, w("tblW", { "w:w": 0, "w:type": "auto" }), "tblPr");
    setOrdered(tblPr, w("tblLayout", { "w:type": "autofit" }), "tblPr");
  }
  setOrdered(tblPr, jc(P.tables.align), "tblPr");

  rows.forEach((row, rowIndex) => {
    const isHeader = rowIndex === headerIndex;
    const trPr = ensureChild(row, "w:trPr", "trPr");
    if (P.tables.cantSplit && !hasChild(trPr, "cantSplit")) insertOrdered(trPr, w("cantSplit"), "trPr");
    if (isHeader && P.tables.repeatHeader && !hasChild(trPr, "tblHeader")) insertOrdered(trPr, w("tblHeader"), "trPr");
    cellsOf(row).forEach((cell, colIndex) => {
      const tcPr = ensureChild(cell, "w:tcPr", "tcPr");
      if (rectangular && P.tables.widths !== "auto") setOrdered(tcPr, w("tcW", { "w:w": widths[colIndex], "w:type": "dxa" }), "tcPr");
      if (P.tables.style === "three-line") {
        if (isHeader) setOrdered(tcPr, borders("tcBorders", { top: "nil", left: "nil", bottom: SINGLE(6), right: "nil" }), "tcPr");
        else if (hasChild(tcPr, "tcBorders")) detach(tcPr, firstChild(tcPr, "tcBorders"));
      }
      setOrdered(tcPr, w("vAlign", { "w:val": "center" }), "tcPr");
      for (const paragraph of children(cell, "p")) {
        const ppr = ensureChild(paragraph, "w:pPr", "pPr");
        const style = firstChild(ppr, "pStyle");
        if (style && HEADER_STYLE.has(attr(style, "w:val"))) setAttr(style, "w:val", "TableText");
        else if (!style) insertOrdered(ppr, w("pStyle", { "w:val": "TableText" }), "pPr");
        if (isHeader) {
          if (P.tables.headerAlign !== "keep") setOrdered(ppr, jc(P.tables.headerAlign), "pPr");
          for (const run of findAll(paragraph, "r")) {
            const rpr = ensureChild(run, "w:rPr", "rPr");
            if (!hasChild(rpr, "b")) insertOrdered(rpr, w("b"), "rPr");
            if (!hasChild(rpr, "bCs")) insertOrdered(rpr, w("bCs"), "rPr");
          }
        }
      }
    });
  });
}
