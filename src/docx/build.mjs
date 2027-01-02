// Element builders shared by the OOXML post-processors.

import { element } from "./xml.mjs";

export const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
export const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
export const M = "http://schemas.openxmlformats.org/officeDocument/2006/math";

/** `<w:name …/>` with attributes given as a plain object. */
export function w(name, attrs = {}, ...children) {
  return element(`w:${name}`, ...normalizeArgs(attrs, children));
}

export function m(name, attrs = {}, ...children) {
  return element(`m:${name}`, ...normalizeArgs(attrs, children));
}

// Allow `w("r", rPrElement, …)` — an element or array in the attribute
// position is a child, not a attribute map.
function normalizeArgs(attrs, children) {
  if (attrs && (typeof attrs !== "object" || Array.isArray(attrs) || attrs.type === "element")) {
    return [{}, [attrs, ...children].flat()];
  }
  return [attrs, children.flat()];
}

/** Paragraph spacing from a compiled spacing record (flat or nested); null parts are omitted. */
export function spacing(s, extra = {}) {
  if (!s) return null;
  const attrs = {};
  const beforeTwips = typeof s.before === "object" && s.before !== null ? s.before.twips : s.before;
  const beforeLines = s.beforeLines ?? (typeof s.before === "object" && s.before !== null ? s.before.lines : null);
  const afterTwips = typeof s.after === "object" && s.after !== null ? s.after.twips : s.after;
  const afterLines = s.afterLines ?? (typeof s.after === "object" && s.after !== null ? s.after.lines : null);
  const lineVal = typeof s.line === "object" && s.line !== null ? s.line.line : s.line;
  const lineRule = (typeof s.line === "object" && s.line !== null ? s.line.lineRule : null) ?? s.lineRule ?? "auto";
  if (beforeLines != null) attrs["w:beforeLines"] = beforeLines;
  if (beforeTwips != null) attrs["w:before"] = beforeTwips;
  if (afterLines != null) attrs["w:afterLines"] = afterLines;
  if (afterTwips != null) attrs["w:after"] = afterTwips;
  if (lineVal != null) {
    attrs["w:line"] = lineVal;
    attrs["w:lineRule"] = lineRule;
  }
  Object.assign(attrs, extra);
  return w("spacing", attrs);
}

/** Run fonts from the profile. `eastAsia` falls back to the Latin font so that
 * dashes, ± and × stay in the body font on East-Asian Windows systems. */
export function rFonts(fonts, hint = "default") {
  const attrs = { "w:ascii": fonts.latin, "w:hAnsi": fonts.latin, "w:cs": fonts.latin };
  if (hint) attrs["w:hint"] = hint;
  attrs["w:eastAsia"] = fonts.eastAsia ?? fonts.latin;
  return w("rFonts", attrs);
}

export function size(halfPoints) {
  return halfPoints == null ? [] : [w("sz", { "w:val": halfPoints }), w("szCs", { "w:val": halfPoints })];
}

/** A run property block: fonts, size, italic, bold, color, vertAlign. */
export function rPr(fonts, { halfPoints, italic, bold, color, vertAlign, allCaps } = {}) {
  const el = w("rPr");
  if (fonts) el.children.push(rFonts(fonts));
  if (bold) el.children.push(w("b"), w("bCs"));
  if (italic) el.children.push(w("i"), w("iCs"));
  if (allCaps) el.children.push(w("caps"), w("smallCaps"));
  if (color) el.children.push(w("color", { "w:val": color }));
  el.children.push(...size(halfPoints));
  if (vertAlign) el.children.push(w("vertAlign", { "w:val": vertAlign }));
  return el;
}

/** A text run: `<w:r>[rPr]<w:t>text</w:t></w:r>`. */
export function run(text, properties = null) {
  const el = w("r");
  if (properties) el.children.push(properties);
  const t = w("t", /^\s|\s$/.test(text) ? { "xml:space": "preserve" } : {}, text);
  el.children.push(t);
  return el;
}

/** A Word field: begin / instrText / separate / cached result / end. */
export function field(instr, cached, properties = null, extraRuns = []) {
  return [
    w("r", properties, w("fldChar", { "w:fldCharType": "begin" })),
    w("r", properties, w("instrText", { "xml:space": "preserve" }, ` ${instr} `)),
    w("r", properties, w("fldChar", { "w:fldCharType": "separate" })),
    ...(cached == null ? [] : [run(cached, properties)]),
    ...extraRuns,
    w("r", properties, w("fldChar", { "w:fldCharType": "end" })),
  ];
}

/** A simple field (`<w:fldSimple w:instr="…">`) wrapping runs. */
export function simpleField(instr, ...runs) {
  return w("fldSimple", { "w:instr": ` ${instr} ` }, runs.flat());
}

export function bookmark(id, name, ...content) {
  return [w("bookmarkStart", { "w:id": id, "w:name": name }), content.flat(), w("bookmarkEnd", { "w:id": id })];
}

/** `w:jc` with left/right mapped to Word's start/end-neutral values. */
export function jc(align) {
  const value = { left: "left", center: "center", right: "right", justify: "both", both: "both" }[align];
  return value ? w("jc", { "w:val": value }) : null;
}

/** Table borders; `sides` maps side → { val, sz, color } or "nil". */
export function borders(tag, sides, extra = {}) {
  const el = w(tag);
  for (const [side, spec] of Object.entries(sides)) {
    if (spec == null || spec === "nil") {
      el.children.push(w(side, { "w:val": "nil" }));
      continue;
    }
    el.children.push(w(side, { "w:val": spec.val ?? "single", "w:sz": spec.sz ?? 4, "w:space": spec.space ?? 0, "w:color": spec.color ?? "auto" }));
  }
  for (const [side, spec] of Object.entries(extra)) el.children.push(w(side, { "w:val": spec }));
  return el;
}

export const SINGLE = (sz) => ({ val: "single", sz });
