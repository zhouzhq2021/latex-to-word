// The OOXML stage: everything that is about layout rather than meaning.
//
// Input is the package pandoc just wrote; the AST stage has already put the
// content into the right elements and left a few notes in `ctx` (equation
// numbers in document order, whether fields were used). Only the Word
// parts this stage understands are rewritten; images and everything else
// keep their bytes.

import { readPart, writePart, findEntries, localName, firstChild, children, textContent, isElement } from "./xml.mjs";
import { w } from "./build.mjs";
import { applySections } from "./sections.mjs";
import { applyParagraphs } from "./paragraphs.mjs";
import { capImages, bindImageParagraphs } from "./figures.mjs";
import { applyTables } from "./tables.mjs";
import { applyEquations } from "./equations.mjs";
import { applyFontHints, applyMetadata, applySettings, applyTypography } from "./text.mjs";

const SUB_PLAIN = /^(?:\d+(?:\.\d+)?|\d+\/\d+)$/;
const SUP_PLAIN = /^(?:\d+(?:\.\d+)?[+\u2212-]?|[+\u2212-]|\*)$/;

/**
 * Post-process the package in place.
 * @param {import("./package.mjs").OpcPackage} pkg
 * @param {object} P compiled profile
 * @param {{ equations?: object[], updateFields?: boolean }} [ctx]
 */
export function postProcess(pkg, P, ctx = {}) {
  const notes = [];
  const stats = {};
  const doc = readPart(pkg.getText("word/document.xml"));

  stats.spacesNormalized = applyTypography(doc, P);
  Object.assign(stats, applyTables(doc, P));
  // Image sizes are EMU (914400 per inch); the profile is in twips (635 EMU each).
  stats.imagesCapped = capImages(doc, P.figures.maxWidth * 635);
  stats.imagesBound = bindImageParagraphs(doc, P);
  Object.assign(stats, applyEquations(doc, P, ctx));
  Object.assign(stats, applyParagraphs(doc, P));
  if (P.math.inline === "flatten") stats.trivialMathAsText = simplifyEmptyBaseScripts(doc);
  stats.fontHints = applyFontHints(doc, P);

  notes.push(...applySections(pkg, doc, P));
  pkg.set("word/document.xml", writePart(doc));
  notes.push(...applySettings(pkg, P, { updateFields: !!ctx.updateFields }));
  notes.push(...applyMetadata(pkg, P.metadata));
  for (const skipped of stats.skipped ?? []) notes.push(`equations: ${skipped}`);
  delete stats.skipped;
  return { notes, stats };
}

/**
 * Safety net for attached scripts the AST pass did not flatten: an equation
 * object that is only a sub/superscript on an empty base (g⁻¹ written as
 * g$^{-1}$) becomes a text run, so Word keeps it on the baseline.
 */
export function simplifyEmptyBaseScripts(doc) {
  let replaced = 0;
  for (const { el, parent } of findEntries(doc, "oMath")) {
    if (!parent || !["p", "hyperlink", "smartTag", "sdtContent"].includes(localName(parent))) continue;
    if (children(parent, "oMathPara").length) continue;
    const run = trivialScript(el);
    if (!run) continue;
    parent.children.splice(parent.children.indexOf(el), 1, run);
    replaced++;
  }
  return replaced;
}

function slotText(omath, slot) {
  const el = firstChild(omath, slot);
  return el ? textContent(el).replaceAll("\u200b", "").replaceAll(" ", "").replaceAll("\u2212", "-") : "";
}

function trivialScript(omath) {
  if (omath.children.filter(isElement).length !== 1) return null;
  const only = omath.children.find(isElement);
  const kind = localName(only);
  if (kind !== "sSub" && kind !== "sSup") return null;
  const base = firstChild(only, "e");
  if (!base || slotText(only, "e") !== "") return null;
  const plain = slotText(only, kind === "sSub" ? "sub" : "sup");
  if (kind === "sSub" && SUB_PLAIN.test(plain)) return w("r", {}, w("rPr", {}, w("vertAlign", { "w:val": "subscript" })), w("t", {}, plain));
  if (kind === "sSup" && SUP_PLAIN.test(plain)) return w("r", {}, w("rPr", {}, w("vertAlign", { "w:val": "superscript" })), w("t", {}, plain));
  return null;
}
