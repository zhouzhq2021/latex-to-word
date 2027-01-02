// Pandoc AST (JSON API 1.22/1.23) constructors and small helpers.

export const Str = (s) => ({ t: "Str", c: s });
export const Space = () => ({ t: "Space" });
export const SoftBreak = () => ({ t: "SoftBreak" });
export const LineBreak = () => ({ t: "LineBreak" });
export const Emph = (c) => ({ t: "Emph", c });
export const Strong = (c) => ({ t: "Strong", c });
export const Strikeout = (c) => ({ t: "Strikeout", c });
export const Superscript = (c) => ({ t: "Superscript", c });
export const Subscript = (c) => ({ t: "Subscript", c });
export const SmallCaps = (c) => ({ t: "SmallCaps", c });
export const Underline = (c) => ({ t: "Underline", c });
export const Span = (attr, c) => ({ t: "Span", c: [attr, c] });
export const Link = (attr, c, target) => ({ t: "Link", c: [attr, c, target ?? ["", ""]] });
export const Image = (attr, c, target) => ({ t: "Image", c: [attr, c, target ?? ["", ""]] });
export const Code = (attr, text) => ({ t: "Code", c: [attr, text] });
export const Math = (kind, text) => ({ t: "Math", c: [{ t: kind }, text] });
export const RawInline = (format, text) => ({ t: "RawInline", c: [format, text] });
export const Quoted = (kind, c) => ({ t: "Quoted", c: [{ t: kind }, c] });
export const Note = (blocks) => ({ t: "Note", c: blocks });

export const Para = (c) => ({ t: "Para", c });
export const Plain = (c) => ({ t: "Plain", c });
export const Header = (level, attr, c) => ({ t: "Header", c: [level, attr, c] });
export const Div = (attr, blocks) => ({ t: "Div", c: [attr, blocks] });
export const Figure = (attr, caption, blocks) => ({ t: "Figure", c: [attr, caption, blocks] });
// Single-constructor types (Caption, TableHead, Row, Cell) travel as bare
// arrays in pandoc's JSON, without a "t" tag.
export const Caption = (short, blocks) => [short, blocks];
export const BulletList = (items) => ({ t: "BulletList", c: items });
export const OrderedList = (start, items) => ({ t: "OrderedList", c: [[start, { t: "Decimal" }, { t: "Period" }], items] });
export const RawBlock = (format, text) => ({ t: "RawBlock", c: [format, text] });
export const CodeBlock = (attr, text) => ({ t: "CodeBlock", c: [attr, text] });
export const BlockQuote = (blocks) => ({ t: "BlockQuote", c: blocks });
export const HorizontalRule = () => ({ t: "HorizontalRule" });

export const attr = (id = "", classes = [], kvs = []) => [id, classes, kvs];
export const attrKv = (a, key) => a?.[2]?.find(([k]) => k === key)?.[1];

/** Reference to a label in the shape pandoc's LaTeX reader produces, so both input paths share one resolver. */
export const refLink = (label, type, text) => Link(attr("", [], [["reference-type", type], ["reference", label]]), [Str(text)], ["#" + label, ""]);

/** Plain text of an inline list (approximate: no math conversion). */
export function plainText(inlines) {
  if (!Array.isArray(inlines)) return "";
  let out = "";
  for (const node of inlines) {
    if (!node || typeof node !== "object") continue;
    switch (node.t) {
      case "Str": out += node.c; break;
      case "Space": case "SoftBreak": case "LineBreak": out += " "; break;
      case "Math": out += node.c[1]; break;
      case "Code": out += node.c[1]; break;
      case "RawInline": break;
      case "Note": out += plainText(node.c.flatMap((block) => block.c ?? [])); break;
      case "Quoted": out += `"${plainText(node.c[1])}"`; break;
      case "Span": case "Link": case "Image": case "Cite": out += plainText(node.c[1] ?? []); break;
      case "Emph": case "Strong": case "Strikeout": case "Superscript": case "Subscript": case "SmallCaps": case "Underline":
        out += plainText(node.c ?? []);
        break;
      default:
        if (Array.isArray(node.c)) {
          // Inline containers hold inlines in c; attribute-first nodes in c[1].
          if (node.c.every((item) => item && typeof item === "object" && typeof item.t === "string")) out += plainText(node.c);
          else if (Array.isArray(node.c[1])) out += plainText(node.c[1]);
        }
    }
  }
  return out;
}

/** [short, blocks] of a caption in either representation; [null, []] when absent. */
export function captionParts(caption) {
  if (!caption) return [null, []];
  if (Array.isArray(caption)) return [caption[0] ?? null, caption[1] ?? []];
  if (caption.t === "Caption") return [caption.c?.[0] ?? null, caption.c?.[1] ?? []];
  return [null, []];
}

export function blockText(block) {
  if (block.t === "Para" || block.t === "Plain") return plainText(block.c);
  if (block.t === "Header") return plainText(block.c[2]);
  return "";
}

/** Wrap inlines in Strong/Emph unless they already carry that style. */
export function styled(inlines, style) {
  const bold = style.includes("bold");
  const italic = style.includes("italic");
  let out = inlines;
  if (italic) out = [{ t: "Emph", c: out }];
  if (bold) out = [{ t: "Strong", c: out }];
  return out;
}

export function isStyled(node) {
  return ["Strong", "Emph", "Strikeout", "SmallCaps", "Underline"].includes(node.t);
}
