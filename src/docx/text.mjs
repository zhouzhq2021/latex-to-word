// Run-level font hints, special-space cleanup, settings.xml and docProps.

import { attr, children, ensureChild, firstChild, insertOrdered, readPart, setAttr, writePart } from "./xml.mjs";
import { w, rFonts } from "./build.mjs";

const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/u;

/**
 * Mark runs that contain CJK text so Word uses the East Asian font for the
 * ambiguous characters (dashes, middle dots, ±) in them.
 */
export function applyFontHints(doc, P) {
  if (!P.fonts.eastAsia) return 0;
  let marked = 0;
  const visit = (node) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (child.name === "w:r") {
        const text = children(child, "t").map((t) => t.children.map((c) => c.text ?? "").join("")).join("");
        if (CJK.test(text)) {
          const rpr = ensureChild(child, "w:rPr", "rPr");
          const fonts = ensureChild(rpr, "w:rFonts", "rPr");
          setAttr(fonts, "w:hint", "eastAsia");
          marked++;
        }
        continue;
      }
      visit(child);
    }
  };
  visit(doc);
  return marked;
}

/** Replace fonts on a run property block: every slot set to the profile font. */
export function forceLatinFonts(rpr, P) {
  const existing = firstChild(rpr, "rFonts");
  if (existing) detachReplace(existing, rFonts(P.fonts));
  else insertOrdered(rpr, rFonts(P.fonts), "rPr");
}

function detachReplace(node, replacement) {
  node.name = replacement.name;
  node.attrs = replacement.attrs;
  node.children = replacement.children;
}

// How each special character is treated. nbsp and thin follow the profile;
// the four-per-em space always becomes a plain space and the em quad three.
const SPACES = {
  "\u00a0": "nbsp",
  "\u2009": "thin",
  "\u2005": "four",
  "\u2001": "em",
  "\u2218": "ring",
};

/**
 * Normalize special spaces and the ring operator in every text leaf.
 * @returns {number} leaves changed
 */
export function applyTypography(doc, P) {
  const rules = P.typography;
  let changed = 0;
  const visit = (node) => {
    for (const child of node.children) {
      if (child.type === "element") {
        visit(child);
        continue;
      }
      if (!/[\u00a0\u2009\u2005\u2001\u200b\u2218]/.test(child.text)) continue;
      const next = child.text
        .replaceAll("\u200b", "")
        .replace(/[\u00a0\u2009\u2005\u2001\u2218]/g, (ch) => {
          const kind = SPACES[ch];
          if (kind === "nbsp") return rules.nbsp === "space" ? " " : ch;
          if (kind === "thin") return rules.thinSpace === "space" ? " " : ch;
          if (kind === "four") return " ";
          if (kind === "em") return "   ";
          if (kind === "ring") return rules.degreeFromCircle === false ? ch : "\u00b0";
          return ch;
        });
      if (next !== child.text) {
        child.text = next;
        changed++;
        const leaf = node;
        if (/^\s|\s$/.test(next) && attr(leaf, "xml:space") == null) setAttr(leaf, "xml:space", "preserve");
      }
    }
  };
  visit(doc);
  return changed;
}

const SETTINGS_ORDER = [
  "writeProtection", "view", "zoom", "removePersonalInformation", "removeDateAndTime", "doNotDisplayPageBoundaries",
  "displayBackgroundShape", "printPostScriptOverText", "printFractionalCharacterWidth", "printFormsData",
  "embedTrueTypeFonts", "embedSystemFonts", "saveSubsetFonts", "saveFormsData", "mirrorMargins", "alignBordersAndEdges",
  "bordersDoNotSurroundHeader", "bordersDoNotSurroundFooter", "gutterAtTop", "hideSpellingErrors", "hideGrammaticalErrors",
  "activeWritingStyle", "proofState", "formsDesign", "attachedTemplate", "linkStyles", "stylePaneFormatFilter",
  "stylePaneSortMethod", "documentType", "mailMerge", "revisionView", "trackRevisions", "doNotTrackMoves",
  "doNotTrackFormatting", "documentProtection", "autoFormatOverride", "styleLockTheme", "styleLockQFSet",
  "defaultTabStop", "autoHyphenation", "consecutiveHyphenLimit", "hyphenationZone", "doNotHyphenateCaps",
  "showEnvelope", "summaryLength", "clickAndTypeStyle", "defaultTableStyle", "evenAndOddHeaders",
  "bookFoldRevPrinting", "bookFoldPrinting", "bookFoldPrintingSheets", "drawingGridHorizontalSpacing",
  "drawingGridVerticalSpacing", "displayHorizontalDrawingGridEvery", "displayVerticalDrawingGridEvery",
  "doNotUseMarginsForDrawingGridOrigin", "drawingGridHorizontalOrigin", "drawingGridVerticalOrigin",
  "doNotShadeFormData", "noPunctuationKerning", "characterSpacingControl", "printTwoOnOne", "strictFirstAndLastChars",
  "noLineBreaksAfter", "noLineBreaksBefore", "savePreviewPicture", "doNotValidateAgainstSchema", "saveInvalidXml",
  "ignoreMixedContent", "alwaysShowPlaceholderText", "doNotDemarcateInvalidXml", "saveXmlDataOnly", "useXSLTWhenSaving",
  "saveThroughXslt", "showXMLTags", "alwaysMergeEmptyNamespace", "updateFields", "hdrShapeDefaults", "footnotePr",
  "endnotePr", "compat", "docVars", "rsids", "mathPr", "themeFontLang", "clrSchemeMapping", "doNotIncludeSubdocsInStats",
  "doNotAutoCompressPictures", "forceUpgrade", "captions", "readModeInkLockDown", "smartTagType", "schemaLibrary",
  "shapeDefaults", "doNotEmbedSmartTags", "decimalSymbol", "listSeparator",
];

/** settings.xml: field updating and the math font. */
export function applySettings(pkg, P, { updateFields = false } = {}) {
  if (!pkg.has("word/settings.xml")) return [];
  const notes = [];
  const root = readPart(pkg.getText("word/settings.xml"));
  if (updateFields) {
    for (const existing of children(root, "updateFields")) root.children.splice(root.children.indexOf(existing), 1);
    insertOrdered(root, w("updateFields", { "w:val": "true" }), SETTINGS_ORDER);
    notes.push("fields update on open");
  }
  if (P.fonts.math && P.fonts.math !== "Cambria Math") {
    for (const existing of children(root, "mathPr")) root.children.splice(root.children.indexOf(existing), 1);
    const mathPr = { type: "element", name: "m:mathPr", attrs: [], children: [{ type: "element", name: "m:mathFont", attrs: [["m:val", P.fonts.math]], children: [] }] };
    insertOrdered(root, mathPr, SETTINGS_ORDER);
    notes.push(`math font ${P.fonts.math}`);
  }
  pkg.set("word/settings.xml", writePart(root));
  return notes;
}

const CORE_ORDER = [
  "category", "contentStatus", "created", "creator", "description", "identifier", "keywords", "language",
  "lastModifiedBy", "lastPrinted", "modified", "revision", "subject", "title", "version",
];

/** docProps/core.xml: title, author, subject, keywords from the profile. */
export function applyMetadata(pkg, meta) {
  if (!pkg.has("docProps/core.xml")) return [];
  const notes = [];
  const root = readPart(pkg.getText("docProps/core.xml"));
  const set = (name, value) => {
    if (value == null || value === "") return;
    const el = ensureChild(root, name, CORE_ORDER);
    el.children = [{ type: "text", text: String(value) }];
    notes.push(`${name.replace(/^dc:|^cp:/, "")} set`);
  };
  set("dc:title", meta.title);
  set("dc:creator", meta.author);
  set("dc:subject", meta.subject);
  set("cp:keywords", meta.keywords);
  if (notes.length) pkg.set("docProps/core.xml", writePart(root));
  return notes;
}
