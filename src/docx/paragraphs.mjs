// Paragraph-level layout that styles cannot express: the blank paragraph
// some formats put in front of certain heading levels.

import { attr, children, findAll, firstChild, isElement, localName } from "./xml.mjs";
import { w } from "./build.mjs";

export function pStyleId(paragraph) {
  const ppr = firstChild(paragraph, "pPr");
  const style = ppr && firstChild(ppr, "pStyle");
  return style ? attr(style, "w:val") : null;
}

/** Concatenated text of every w:t in the paragraph (runs, hyperlinks, …). */
export function paragraphText(paragraph) {
  let out = "";
  for (const t of findAll(paragraph, "t")) out += textOf(t);
  return out;
}

function textOf(node) {
  let out = "";
  for (const child of node.children) out += isElement(child) ? textOf(child) : child.text;
  return out;
}

/** True when the paragraph holds neither text, nor a drawing, nor math. */
export function isEmptyParagraph(paragraph) {
  return paragraphText(paragraph).trim() === "" && !paragraph.children.some((child) => isElement(child) && ["drawing", "oMath", "oMathPara", "pict", "object"].includes(localName(child)));
}

/** A zero-height empty paragraph. */
export function blankParagraph() {
  return w("p", {}, w("pPr", {}, w("spacing", { "w:before": 0, "w:after": 0, "w:line": 240, "w:lineRule": "auto" })));
}

/**
 * Put an empty paragraph in front of headings whose level is listed in the
 * profile's `headings.blankBefore`, unless the previous block is already blank.
 * Also drop the separator paragraph pandoc writes between a table and the
 * next table's caption (two tables cannot touch in Word, but a caption
 * between them is separation enough).
 */
export function applyParagraphs(doc, P) {
  let count = 0;
  let removedSeparators = 0;
  const body = firstChild(doc, "body");
  if (!body) return { blankParagraphs: count, removedSeparators };
  const blocks = body.children.filter(isElement);
  for (let i = 1; i < blocks.length - 1; i++) {
    const node = blocks[i];
    if (localName(node) !== "p" || pStyleId(node) || !isEmptyParagraph(node)) continue;
    const previous = blocks[i - 1];
    const next = blocks[i + 1];
    if (localName(previous) === "tbl" && localName(next) === "p" && pStyleId(next) === "TableCaption") {
      body.children.splice(body.children.indexOf(node), 1);
      removedSeparators++;
    }
  }
  if (!P.blankBefore.size) return { blankParagraphs: count, removedSeparators };
  for (let i = 0; i < body.children.length; i++) {
    const node = body.children[i];
    if (!isElement(node) || localName(node) !== "p") continue;
    const match = /^Heading(\d)$/.exec(pStyleId(node) ?? "");
    if (!match || !P.blankBefore.has(Number(match[1]))) continue;
    const previous = body.children.slice(0, i).reverse().find(isElement);
    if (!previous || (localName(previous) === "p" && isEmptyParagraph(previous))) continue;
    body.children.splice(i, 0, blankParagraph());
    count++;
    i++;
  }
  return { blankParagraphs: count, removedSeparators };
}
