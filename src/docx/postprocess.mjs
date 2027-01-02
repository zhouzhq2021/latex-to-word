// The OOXML stage: everything that is about layout rather than meaning.
//
// Input is the package pandoc just wrote; the AST stage has already put the
// content into the right elements and left a few notes in `ctx` (equation
// numbers in document order, whether fields were used). Only the Word
// parts this stage understands are rewritten; images and everything else
// keep their bytes.

import { readPart, writePart, findEntries, localName, firstChild, children, textContent, isElement, attr } from "./xml.mjs";
import { w } from "./build.mjs";
import { applySections } from "./sections.mjs";
import { applyParagraphs } from "./paragraphs.mjs";
import { capImages, bindImageParagraphs } from "./figures.mjs";
import { applyTables } from "./tables.mjs";
import { applyEquations } from "./equations.mjs";
import { applyFontHints, applyMetadata, applySettings, applyTypography } from "./text.mjs";

const SUB_PLAIN = /^(?:\d+(?:\.\d+)?|\d+\/\d+)$/;
const SUP_PLAIN = /^(?:\d+(?:\.\d+)?[+\u2212-]?|[+\u2212*#†‡§¶-]+|\d+(?:,\s*(?:\d+|[*#†‡§¶]))+)$/;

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
  const bookmarksDeduped = dedupeBookmarks(doc);
  if (bookmarksDeduped) stats.bookmarksDeduped = bookmarksDeduped;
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

/**
 * Remove duplicate bookmarkStart/bookmarkEnd pairs sharing the same `w:name`
 * (for example, pandoc emits a second bookmark twice when a LaTeX table
 * carries two `\label` commands). Prefers keeping a non-empty bookmark.
 */
export function dedupeBookmarks(doc) {
  const starts = findEntries(doc, "bookmarkStart");
  const ends = findEntries(doc, "bookmarkEnd");
  const endById = new Map();
  for (const entry of ends) {
    const id = attr(entry.el, "w:id");
    if (id != null) endById.set(id, entry);
  }
  const byName = new Map();
  for (const entry of starts) {
    const name = attr(entry.el, "w:name");
    if (!name) continue;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(entry);
  }
  let removed = 0;
  for (const entries of byName.values()) {
    if (entries.length < 2) continue;
    const isEmptyPair = (entry) => {
      if (!entry.parent) return false;
      const id = attr(entry.el, "w:id");
      const endEntry = id != null ? endById.get(id) : null;
      if (!endEntry || endEntry.parent !== entry.parent) return false;
      const si = entry.parent.children.indexOf(entry.el);
      const ei = endEntry.parent.children.indexOf(endEntry.el);
      return ei === si + 1;
    };
    let keepIndex = entries.findIndex((entry) => !isEmptyPair(entry));
    if (keepIndex < 0) keepIndex = 0;
    entries.forEach((entry, idx) => {
      if (idx === keepIndex) return;
      const id = attr(entry.el, "w:id");
      if (entry.parent) {
        const at = entry.parent.children.indexOf(entry.el);
        if (at >= 0) entry.parent.children.splice(at, 1);
      }
      const endEntry = id != null ? endById.get(id) : null;
      if (endEntry?.parent) {
        const at = endEntry.parent.children.indexOf(endEntry.el);
        if (at >= 0) endEntry.parent.children.splice(at, 1);
      }
      removed++;
    });
  }
  return removed;
}
