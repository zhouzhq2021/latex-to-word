// Figures: cap the width at the text width (or an absolute maximum) and
// make sure an image that is not a pandoc Figure still stays with its caption.

import { attr, children, ensureChild, firstChild, hasChild, localName } from "./xml.mjs";
import { jc, w } from "./build.mjs";
import { pStyleId } from "./paragraphs.mjs";

/**
 * Scale `wp:extent` and the matching `a:ext` down when wider than `max`.
 * @returns {number} images that were scaled
 */
export function capImages(doc, max) {
  let scaled = 0;
  const visit = (node) => {
    for (const child of node.children) {
      if (!child.type || child.type !== "element") continue;
      if (localName(child) === "extent" || localName(child) === "ext") {
        const cx = Number(attr(child, "cx"));
        const cy = Number(attr(child, "cy"));
        if (cx > max && cx > 0 && cy > 0) {
          child.attrs = child.attrs.map(([key, value]) => (key === "cx" ? ["cx", String(max)] : key === "cy" ? ["cy", String(Math.round((cy * max) / cx))] : [key, value]));
          scaled++;
        }
      }
      visit(child);
    }
  };
  visit(doc);
  return scaled;
}

/**
 * Center paragraphs that hold a drawing and keep them with what follows,
 * when they are plain paragraphs (pandoc's Figure already uses Captioned
 * Figure, which the profile styles).
 */
export function bindImageParagraphs(doc, P) {
  let bound = 0;
  const body = firstChild(doc, "body");
  if (!body) return bound;
  for (const paragraph of children(body, "p")) {
    if (!hasChild(paragraph, "drawing")) continue;
    const style = pStyleId(paragraph);
    if (style === "CaptionedFigure") continue;
    if (paragraphText(paragraph).trim() !== "") continue;
    const ppr = ensureChild(paragraph, "w:pPr", "pPr");
    if (!hasChild(ppr, "jc")) ppr.children.push(jc(P.figures.align));
    if (P.figures.keepWithCaption && !hasChild(ppr, "keepNext")) {
      const keep = w("keepNext");
      // keepNext precedes everything but pStyle.
      const styleIndex = ppr.children.findIndex((c) => localName(c) === "pStyle");
      ppr.children.splice(styleIndex + 1, 0, keep);
    }
    bound++;
  }
  return bound;
}

function paragraphText(paragraph) {
  let out = "";
  for (const t of children(paragraph, "r")) for (const child of children(t, "t")) out += child.children.map((c) => c.text ?? "").join("");
  return out;
}
