import { captionParts } from "./nodes.mjs";

const captionBlocks = (caption) => captionParts(caption)[1];

// Generic traversal over the pandoc JSON AST.
//
// `mapBlocks` / `mapInlines` rewrite content in place, visiting nested
// structures (tables, figures, footnotes, lists) and telling each visitor
// where it is: in a heading, a caption, a table cell, a note. Visitors
// return a replacement (node, array, or null to drop) or undefined/ the
// same node to keep it.

/** @typedef {{ inHeader?: boolean, headerLevel?: number, inCaption?: boolean, inTable?: boolean, inNote?: boolean, inList?: boolean, inTitleBlock?: boolean, block?: object }} Ctx */

/**
 * @param {object[]} blocks
 * @param {Ctx} ctx
 * @param {{ block?: Function, inline?: Function }} v
 */
export function mapBlocks(blocks, ctx = {}, v = {}) {
  const out = [];
  for (const block of blocks ?? []) {
    const result = mapBlock(block, ctx, v);
    if (result == null) continue;
    if (Array.isArray(result)) out.push(...result);
    else out.push(result);
  }
  return out;
}

export function mapBlock(block, ctx, v) {
  const inner = { ...ctx, block };
  switch (block.t) {
    case "Para":
    case "Plain":
      block.c = mapInlines(block.c, inner, v);
      break;
    case "Header":
      block.c[2] = mapInlines(block.c[2], { ...inner, inHeader: true, headerLevel: block.c[0] }, v);
      break;
    case "Div":
      block.c[1] = mapBlocks(block.c[1], block.c[0][1].includes("l2w-title-block") ? { ...inner, inTitleBlock: true } : inner, v);
      break;
    case "BlockQuote":
      block.c = mapBlocks(block.c, inner, v);
      break;
    case "BulletList":
      block.c = block.c.map((item) => mapBlocks(item, { ...inner, inList: true }, v));
      break;
    case "OrderedList":
      block.c[1] = block.c[1].map((item) => mapBlocks(item, { ...inner, inList: true }, v));
      break;
    case "DefinitionList":
      block.c = block.c.map(([term, definitions]) => [mapInlines(term, inner, v), definitions.map((def) => mapBlocks(def, inner, v))]);
      break;
    case "LineBlock":
      block.c = block.c.map((line) => mapInlines(line, inner, v));
      break;
    case "Figure":
      block.c = [block.c[0], mapCaption(block.c[1], inner, v), mapBlocks(block.c[2], { ...inner, inFigure: true }, v)];
      break;
    case "Table":
      mapTable(block, inner, v);
      break;
    default:
      break; // CodeBlock, RawBlock, HorizontalRule, Null: no inlines to visit
  }
  return v.block ? v.block(block, inner) : block;
}

function mapCaption(caption, ctx, v) {
  if (!caption) return caption;
  const [short, long] = Array.isArray(caption) ? caption : caption.c ?? [null, []];
  const inCaption = { ...ctx, inCaption: true };
  const nextShort = Array.isArray(short) ? mapInlines(short, inCaption, v) : short ?? null;
  const nextLong = mapBlocks(long ?? [], inCaption, v);
  return Array.isArray(caption) ? [nextShort, nextLong] : { t: "Caption", c: [nextShort, nextLong] };
}

function mapRow(row, ctx, v) {
  if (!row) return row;
  const cells = Array.isArray(row) ? row[1] : row.c?.[1] ?? [];
  const next = cells.map((cell) => {
    const blocks = Array.isArray(cell) ? cell[4] : cell.c?.[4] ?? [];
    const mapped = mapBlocks(blocks, { ...ctx, inTable: true }, v);
    if (Array.isArray(cell)) cell[4] = mapped;
    else cell.c[4] = mapped;
    return cell;
  });
  if (Array.isArray(row)) row[1] = next;
  else row.c[1] = next;
  return row;
}

function mapTable(block, ctx, v) {
  const c = block.c;
  c[1] = mapCaption(c[1], ctx, v);
  const headRows = (head) => (Array.isArray(head) ? head[1] : head.c?.[1]) ?? [];
  for (const row of headRows(c[3])) mapRow(row, ctx, v);
  for (const body of c[4]) {
    for (const row of headRows({ c: [null, Array.isArray(body) ? body[2] : body.c[2]] })) mapRow(row, ctx, v);
    for (const row of headRows({ c: [null, Array.isArray(body) ? body[3] : body.c[3]] })) mapRow(row, ctx, v);
  }
  for (const row of headRows(c[5])) mapRow(row, ctx, v);
}

/**
 * @param {object[]} inlines
 * @param {Ctx} ctx
 * @param {{ inline?: Function }} v `inline(node, ctx, neighbors)` where neighbors = { prev, next }
 */
export function mapInlines(inlines, ctx = {}, v = {}) {
  const out = [];
  const source = inlines ?? [];
  for (let i = 0; i < source.length; i++) {
    let node = mapInlineChildren(source[i], ctx, v);
    if (v.inline) {
      const prev = out[out.length - 1] ?? null;
      const next = source[i + 1] ?? null;
      node = v.inline(node, ctx, { prev, next, index: i, source });
    }
    if (node == null) continue;
    if (Array.isArray(node)) out.push(...node);
    else out.push(node);
  }
  return out;
}

function mapInlineChildren(node, ctx, v) {
  switch (node.t) {
    case "Emph":
    case "Strong":
    case "Strikeout":
    case "Superscript":
    case "Subscript":
    case "SmallCaps":
    case "Underline":
      node.c = mapInlines(node.c, ctx, v);
      break;
    case "Span":
      node.c[1] = mapInlines(node.c[1], ctx, v);
      break;
    case "Link":
    case "Image":
      node.c[1] = mapInlines(node.c[1], ctx, v);
      break;
    case "Quoted":
      node.c[1] = mapInlines(node.c[1], ctx, v);
      break;
    case "Cite":
      node.c[1] = mapInlines(node.c[1], ctx, v);
      break;
    case "Note":
      node.c = mapBlocks(node.c, { ...ctx, inNote: true }, v);
      break;
    default:
      break;
  }
  return node;
}

/** Count blocks/inlines by type. */
export function tally(blocks, counts = {}) {
  const bump = (t) => (counts[t] = (counts[t] ?? 0) + 1);
  const walkInlines = (list) => {
    for (const node of list ?? []) {
      bump(node.t);
      if (Array.isArray(node.c)) {
        if (node.t === "Note") walkBlocks(node.c);
        else if (node.t === "Cite" || node.t === "Quoted" || node.t === "Link" || node.t === "Image" || node.t === "Span") walkInlines(node.c[1]);
        else if (["Emph", "Strong", "Strikeout", "Superscript", "Subscript", "SmallCaps", "Underline"].includes(node.t)) walkInlines(node.c);
      }
    }
  };
  const walkBlocks = (list) => {
    for (const block of list ?? []) {
      bump(block.t);
      switch (block.t) {
        case "Para": case "Plain": walkInlines(block.c); break;
        case "Header": walkInlines(block.c[2]); break;
        case "Div": case "BlockQuote": walkBlocks(block.c[1] ?? block.c); break;
        case "BulletList": block.c.forEach(walkBlocks); break;
        case "OrderedList": block.c[1].forEach(walkBlocks); break;
        case "Figure": walkBlocks(captionBlocks(block.c[1])); walkBlocks(block.c[2]); break;
        case "Table": {
          const rows = [...(block.c[3]?.[1] ?? []), ...block.c[4].flatMap((b) => [...(b[2] ?? []), ...(b[3] ?? [])]), ...(block.c[5]?.[1] ?? [])];
          for (const row of rows) for (const cell of row[1] ?? []) walkBlocks(cell[4] ?? []);
          walkBlocks(captionBlocks(block.c[1]));
          break;
        }
        default: break;
      }
    }
  };
  walkBlocks(blocks);
  return counts;
}
