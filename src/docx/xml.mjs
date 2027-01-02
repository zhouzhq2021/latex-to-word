// A small XML DOM for the OOXML parts of a .docx package.
//
// Pandoc writes plain, machine-generated XML: elements, attributes, text,
// no DTDs and no entity declarations beyond the five predefined ones. The
// parser below handles exactly that subset, keeps namespace prefixes as
// written (w:, m:, r:, wp:, a:, pic:, w14:, …) and serializes back to the
// same shape, so untouched parts of a document round-trip byte for byte.
//
// Word tolerates child elements in any order, but the OOXML schema puts them
// in a fixed sequence and stricter consumers (LibreOffice, validators, some
// journal systems) ignore properties that come too late. Every helper that
// adds a property therefore takes an order table and inserts in schema order.

// Element: { type: "element", name, attrs: [[key, value], …], children: [] }
// Text:    { type: "text", text }

const TAG =
  /<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|([^<]+)|<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g;
const ATTR = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
const DECL = /^\s*<\?xml[^>]*\?>/;

export function parseXml(xml) {
  const declaration = DECL.exec(xml)?.[0] ?? null;
  const after = declaration ? xml.slice(declaration.length) : xml;
  // Keep whatever separated the declaration from the root (pandoc writes none).
  const gap = /^\s*/.exec(after)[0];
  const body = after.slice(gap.length);
  const root = { type: "document", children: [] };
  const stack = [root];
  TAG.lastIndex = 0;
  let m;
  while ((m = TAG.exec(body))) {
    if (m[1] !== undefined) {
      if (stack.length < 2) throw new Error(`unbalanced closing tag </${m[1]}>`);
      const open = stack.pop();
      if (open.name !== m[1]) {
        throw new Error(`mismatched tags: <${open.name}> closed by </${m[1]}>`);
      }
    } else if (m[2] !== undefined) {
      const el = { type: "element", name: m[2], attrs: [], children: [] };
      ATTR.lastIndex = 0;
      let a;
      while ((a = ATTR.exec(m[3] ?? ""))) {
        if (a[1] === "/") continue;
        el.attrs.push([a[1], decodeEntities(a[2] ?? a[3] ?? "")]);
      }
      stack[stack.length - 1].children.push(el);
      if (!m[4]) stack.push(el);
    } else if (m[5] !== undefined) {
      const text = decodeEntities(m[5]);
      if (text) stack[stack.length - 1].children.push({ type: "text", text });
    }
  }
  if (stack.length !== 1) {
    throw new Error(`unclosed tag <${stack[stack.length - 1].name}>`);
  }
  // Pandoc ends some parts with a newline after the root element.
  const tail = /\s*$/.exec(body)[0];
  const roots = root.children.filter(isElement);
  if (roots.length !== 1) throw new Error(`expected one root element, found ${roots.length}`);
  return { declaration, gap, tail, root: roots[0] };
}

function decodeEntities(text) {
  if (!text.includes("&")) return text;
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(parseInt(dec, 10)))
    .replaceAll("&amp;", "&");
}

// XML 1.0 forbids most C0 control characters in character data.
function safeCodePoint(code) {
  if (!Number.isFinite(code) || code < 0x20 || (code >= 0x7f && code < 0xa0)) return "";
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

export function isElement(node) {
  return node != null && node.type === "element";
}

export function element(name, attrs = {}, children = []) {
  const el = { type: "element", name, attrs: [], children: [] };
  for (const [key, value] of Object.entries(attrs)) {
    if (value != null) el.attrs.push([key, String(value)]);
  }
  for (const child of children) addChild(el, child);
  return el;
}

export function text(value) {
  return { type: "text", text: String(value) };
}

export function localName(node) {
  const name = typeof node === "string" ? node : node.name;
  const i = name.indexOf(":");
  return i < 0 ? name : name.slice(i + 1);
}

export function prefix(node) {
  const i = node.name.indexOf(":");
  return i < 0 ? "" : node.name.slice(0, i);
}

/** Child elements, optionally restricted to a local name. */
export function children(node, name) {
  const out = [];
  for (const child of node.children) {
    if (!isElement(child)) continue;
    if (name == null || localName(child) === name) out.push(child);
  }
  return out;
}

export function firstChild(node, name) {
  for (const child of node.children) {
    if (isElement(child) && localName(child) === name) return child;
  }
  return null;
}

export function hasChild(node, name) {
  return firstChild(node, name) != null;
}

/** All descendant elements matching a local name, in document order. */
export function findAll(node, name, out = []) {
  for (const child of node.children) {
    if (!isElement(child)) continue;
    if (localName(child) === name) out.push(child);
    findAll(child, name, out);
  }
  return out;
}

export function attr(node, name) {
  for (const [key, value] of node.attrs) if (key === name) return value;
  return undefined;
}

export function setAttr(node, name, value) {
  for (const pair of node.attrs) {
    if (pair[0] === name) {
      pair[1] = String(value);
      return node;
    }
  }
  node.attrs.push([name, String(value)]);
  return node;
}

export function removeAttr(node, name) {
  node.attrs = node.attrs.filter((pair) => pair[0] !== name);
  return node;
}

export function addChild(parent, child) {
  if (child == null) return child;
  if (Array.isArray(child)) {
    for (const item of child) addChild(parent, item);
    return child;
  }
  if (typeof child === "string") child = text(child);
  parent.children.push(child);
  return child;
}

export function insertBefore(parent, child, ref) {
  const index = parent.children.indexOf(ref);
  if (index < 0) parent.children.push(child);
  else parent.children.splice(index, 0, child);
  return child;
}

export function detach(parent, node) {
  const index = parent.children.indexOf(node);
  if (index >= 0) parent.children.splice(index, 1);
  return node;
}

export function replaceWith(parent, node, replacement) {
  const index = parent.children.indexOf(node);
  if (index < 0) return;
  const items = Array.isArray(replacement) ? replacement : [replacement];
  parent.children.splice(index, 1, ...items);
}

export function clone(node) {
  if (!isElement(node)) return { type: "text", text: node.text };
  return {
    type: "element",
    name: node.name,
    attrs: node.attrs.map(([key, value]) => [key, value]),
    children: node.children.map(clone),
  };
}

/** Concatenated text of all descendant text nodes. */
export function textContent(node) {
  let out = "";
  for (const child of node.children) {
    out += isElement(child) ? textContent(child) : child.text;
  }
  return out;
}

/** Text carried by descendant <w:t>/<m:t>-style leaves, joined in order. */
export function leafText(node, leaf) {
  let out = "";
  for (const found of findAll(node, leaf)) out += textContent(found);
  return out;
}

// Schema order tables (ECMA-376 Part 1). Only the elements this tool touches
// are listed; unknown names sort last.
export const ORDER = {
  pPr: [
    "pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr", "widowControl", "numPr",
    "suppressLineNumbers", "pBdr", "shd", "tabs", "suppressAutoHyphens", "kinsoku", "wordWrap",
    "overflowPunct", "topLinePunct", "autoSpaceDE", "autoSpaceDN", "bidi", "adjustRightInd",
    "snapToGrid", "spacing", "ind", "contextualSpacing", "mirrorIndents", "suppressOverlap", "jc",
    "textDirection", "textAlignment", "textboxTightWrap", "outlineLvl", "divId", "cnfStyle", "rPr",
    "sectPr", "pPrChange",
  ],
  rPr: [
    "rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike", "dstrike", "outline",
    "shadow", "emboss", "imprint", "noProof", "snapToGrid", "vanish", "webHidden", "color",
    "spacing", "w", "kern", "position", "sz", "szCs", "highlight", "u", "effect", "bdr", "shd",
    "fitText", "vertAlign", "rtl", "cs", "em", "lang", "eastAsianLayout", "specVanish", "oMath",
  ],
  tblPr: [
    "tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize", "tblStyleColBandSize",
    "tblW", "jc", "tblCellSpacing", "tblInd", "tblBorders", "shd", "tblLayout", "tblCellMar",
    "tblLook", "tblCaption", "tblDescription",
  ],
  tcPr: [
    "cnfStyle", "tcW", "gridSpan", "hMerge", "vMerge", "tcBorders", "shd", "noWrap", "tcMar",
    "textDirection", "tcFitText", "vAlign", "hideMark",
  ],
  trPr: [
    "cnfStyle", "divId", "gridBefore", "gridAfter", "wBefore", "wAfter", "cantSplit", "trHeight",
    "tblHeader", "tblCellSpacing", "jc", "hidden",
  ],
  sectPr: [
    "headerReference", "footerReference", "footnotePr", "endnotePr", "type", "pgSz", "pgMar",
    "paperSrc", "pgBorders", "lnNumType", "pgNumType", "cols", "formProt", "vAlign", "noEndnote",
    "titlePg", "textDirection", "bidi", "rtlGutter", "docGrid", "printerSettings", "sectPrChange",
  ],
  style: ["name", "aliases", "basedOn", "next", "link", "autoRedefine", "hidden", "uiPriority", "semiHidden", "unhideWhenUsed", "qFormat", "locked", "personal", "personalCompose", "personalReply", "rsid", "pPr", "rPr", "tblPr", "trPr", "tcPr", "tblStylePr"],
  oMathParaPr: ["jc"],
};

function orderIndex(table, name) {
  const i = table.indexOf(name);
  return i < 0 ? table.length : i;
}

/**
 * Insert `child` into `parent` at its schema position. `order` is either an
 * array of local names or a key of ORDER. Elements with several occurrences
 * (headerReference, footerReference) go after their siblings.
 */
export function insertOrdered(parent, child, order) {
  const table = Array.isArray(order) ? order : ORDER[order];
  if (!table) {
    parent.children.push(child);
    return child;
  }
  const index = orderIndex(table, localName(child));
  for (let i = 0; i < parent.children.length; i++) {
    const sibling = parent.children[i];
    if (!isElement(sibling)) continue;
    if (orderIndex(table, localName(sibling)) > index) {
      parent.children.splice(i, 0, child);
      return child;
    }
  }
  parent.children.push(child);
  return child;
}

/** Remove every existing child element with this name, then insert `child`. */
export function setOrdered(parent, child, order) {
  for (const existing of children(parent, localName(child))) detach(parent, existing);
  return insertOrdered(parent, child, order);
}

/** Return the first child element with this name, creating it in order when absent. */
export function ensureChild(parent, name, order) {
  const existing = firstChild(parent, localName(name));
  if (existing) return existing;
  const child = element(name);
  insertOrdered(parent, child, order);
  return child;
}

/** Like ensureChild but returns a fresh element, dropping any existing ones. */
export function replaceChild(parent, name, order) {
  for (const existing of children(parent, localName(name))) detach(parent, existing);
  const child = element(name);
  insertOrdered(parent, child, order);
  return child;
}

function escapeText(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function escapeAttr(value) {
  return escapeText(value).replaceAll('"', "&quot;");
}

function serializeNode(node, out) {
  if (!isElement(node)) {
    out.push(escapeText(node.text));
    return;
  }
  out.push("<", node.name);
  for (const [key, value] of node.attrs) out.push(" ", key, '="', escapeAttr(value), '"');
  if (node.children.length === 0) {
    // Match pandoc's writer (`<w:qFormat />`) so untouched parts round-trip byte for byte.
    out.push(" />");
    return;
  }
  out.push(">");
  // A w:t leaf with leading or trailing whitespace needs xml:space.
  if (node.name === "w:t" && node.children.length === 1 && !isElement(node.children[0])) {
    const body = node.children[0].text;
    if (/^\s|\s$/.test(body) && attr(node, "xml:space") == null) {
      out.splice(out.length - 1, 0, ' xml:space="preserve"');
    }
  }
  for (const child of node.children) serializeNode(child, out);
  out.push("</", node.name, ">");
}

export function serialize(node) {
  const out = [];
  serializeNode(node, out);
  return out.join("");
}

export function serializeDocument(root, declaration, gap = "", tail = "") {
  const decl = declaration ?? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return `${decl}${gap}${serialize(root)}${tail}`;
}

// Convenience pair for package parts: parse a whole part and write it back
// with the declaration it came with.
const HEADERS = new WeakMap();

export function readPart(xml) {
  const { declaration, gap, tail, root } = parseXml(xml);
  HEADERS.set(root, { declaration, gap, tail });
  return root;
}

export function writePart(root) {
  const header = HEADERS.get(root);
  return serializeDocument(root, header?.declaration, header?.gap ?? "", header?.tail ?? "");
}

/** Depth-first visit of every element under `node` (including `node`). */
export function walk(node, visitor) {
  if (!isElement(node)) return;
  visitor(node);
  for (const child of node.children) walk(child, visitor);
}

/**
 * Map over elements in document order: `fn` returns a replacement element
 * (or null to drop). Children are visited first so `fn` sees the rewritten
 * subtree. `names` restricts which elements are passed to `fn`.
 */
export function transform(node, names, fn) {
  const set = names ? new Set(names) : null;
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    if (!isElement(child)) continue;
    transform(child, names, fn);
    if (set && !set.has(localName(child))) continue;
    const result = fn(child, node);
    if (result === child || result === undefined) continue;
    if (result == null) node.children.splice(i--, 1);
    else if (Array.isArray(result)) node.children.splice(i, 1, ...result), i += result.length - 1;
    else node.children[i] = result;
  }
  return node;
}

/**
 * Every element with this local name, in document order, together with its
 * parent element — for rewrites that need to replace or wrap the match.
 */
export function findEntries(node, name, parent = null, out = []) {
  if (!isElement(node)) return out;
  if (name == null || localName(node) === name) out.push({ el: node, parent });
  for (const child of node.children) findEntries(child, name, node, out);
  return out;
}
