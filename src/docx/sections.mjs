// Page setup: paper size and margins, line numbers, and the header or
// footer that carries the page number.
//
// Pandoc leaves sectPr nearly empty, so everything comes from the profile.
// The page-number field lives in its own part (footer1.xml / header1.xml),
// wired up through document.xml.rels and [Content_Types].xml.

import { attr, children, element, findEntries, insertOrdered, readPart, replaceChild, serialize, setAttr, writePart } from "./xml.mjs";
import { field, jc, rPr, w, R, W } from "./build.mjs";

export const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PAGE_NUMBER_FORMAT = { decimal: "decimal", upperRoman: "upperRoman", lowerRoman: "lowerRoman", upperLetter: "upperLetter", lowerLetter: "lowerLetter" };
const ALIGN = { left: "left", center: "center", right: "right", inside: "inside", outside: "outside" };

function removeChildren(parent, name) {
  for (const existing of children(parent, name)) parent.children.splice(parent.children.indexOf(existing), 1);
}

/**
 * Apply page setup. `doc` is the parsed document.xml (modified in place);
 * the page-number part is written to the package. Returns notes.
 */
export function applySections(pkg, doc, P) {
  const notes = [];
  // The body-level sectPr is the last one; section breaks inside keep theirs.
  const sects = findEntries(doc, "sectPr").map((entry) => entry.el);
  const sect = sects[sects.length - 1];
  if (!sect) return notes;

  replaceChild(sect, "w:pgSz", "sectPr").attrs.push(
    ["w:w", P.page.w],
    ["w:h", P.page.h],
    ...(P.raw.page?.orientation === "landscape" ? [["w:orient", "landscape"]] : []),
  );
  replaceChild(sect, "w:pgMar", "sectPr").attrs.push(
    ["w:top", P.page.margins.top],
    ["w:right", P.page.margins.right],
    ["w:bottom", P.page.margins.bottom],
    ["w:left", P.page.margins.left],
    ["w:header", P.page.header],
    ["w:footer", P.page.footer],
    ["w:gutter", P.page.gutter],
  );
  notes.push(`${P.raw.page.size} page`);

  removeChildren(sect, "lnNumType");
  const ln = P.lineNumbering;
  if (ln.mode !== "none") {
    insertOrdered(
      sect,
      w("lnNumType", { "w:countBy": ln.countBy ?? 1, "w:start": ln.start ?? 1, "w:restart": ln.mode === "newPage" ? "newPage" : "continuous", ...(ln.distance ? { "w:distance": ln.distance } : {}) }),
      "sectPr",
    );
    notes.push(`line numbers (${ln.mode === "newPage" ? "per page" : "continuous"})`);
  }

  removeChildren(sect, "headerReference");
  removeChildren(sect, "footerReference");
  removeChildren(sect, "pgNumType");
  removeChildren(sect, "titlePg");
  removeChildren(sect, "cols");
  const numbers = P.pageNumbers;
  if (numbers.enabled) {
    const part = numbers.position === "header" ? "header" : "footer";
    const relId = addPageNumberPart(pkg, part, P);
    // header/footer references lead the section properties.
    sect.children.unshift(w(`${part}Reference`, { "w:type": "default", "r:id": relId }));
    const pgNumType = replaceChild(sect, "w:pgNumType", "sectPr");
    setAttr(pgNumType, "w:fmt", PAGE_NUMBER_FORMAT[numbers.format] ?? "decimal");
    if (numbers.start != null && numbers.start !== 1) setAttr(pgNumType, "w:start", numbers.start);
    notes.push(`page numbers (${part}, ${numbers.align})`);
  }

  return notes;
}

/** Write footer1.xml/header1.xml and register it; returns the relationship id. */
function addPageNumberPart(pkg, part, P) {
  const partName = `word/${part}1.xml`;
  const relsName = "word/_rels/document.xml.rels";
  const ctName = "[Content_Types].xml";
  if (!pkg.has(relsName) || !pkg.has(ctName)) throw new Error("docx is missing relationships or content types");

  const numbers = P.pageNumbers;
  const properties = rPr(P.fonts, { halfPoints: numbers.size });
  const paragraph = w("p", {}, w("pPr", {}, jc(ALIGN[numbers.align] ?? "center"), properties), ...field("PAGE", "1", properties));
  pkg.set(partName, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${part} xmlns:w="${W}" xmlns:r="${R}">${serialize(paragraph)}</w:${part}>`);

  const rels = readPart(pkg.getText(relsName));
  const relsList = children(rels, "Relationship");
  const existing = relsList.find((rel) => attr(rel, "Target") === `${part}1.xml`);
  let id = existing ? attr(existing, "Id") : null;
  if (!id) {
    const used = new Set(relsList.map((rel) => attr(rel, "Id")));
    let n = 1;
    id = `rIdPageNumber${n}`;
    while (used.has(id)) id = `rIdPageNumber${++n}`;
    rels.children.push(element("Relationship", { Id: id, Type: `${REL_NS}/${part}`, Target: `${part}1.xml` }));
  }
  pkg.set(relsName, writePart(rels));

  const ct = readPart(pkg.getText(ctName));
  if (!children(ct, "Override").some((el) => attr(el, "PartName") === `/${partName}`)) {
    ct.children.push(element("Override", { PartName: `/${partName}`, ContentType: `application/vnd.openxmlformats-officedocument.wordprocessingml.${part}+xml` }));
  }
  pkg.set(ctName, writePart(ct));
  return id;
}
