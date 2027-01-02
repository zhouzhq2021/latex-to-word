// Cross-references: \ref, \eqref, \autoref, \cref, \pageref.
//
// Pandoc's LaTeX reader turns \ref{key} into a Link to "#key" whose text is
// a guess (it counts figures and tables as it reads them and knows nothing
// about equations). This pass builds the real numbers — from the .aux of
// the last LaTeX run when available, otherwise by counting figures, tables,
// equations and sections in document order — and rewrites the link text.
// In `fields` mode the numbers become live Word REF fields (needs
// equations.numbers: table, since a bookmark cannot sit inside an equation).

import crypto from "node:crypto";
import { mapBlocks } from "./walk.mjs";
import { RawInline, Span, Str, Space, Strong, attr as mkAttr, captionParts, plainText } from "./nodes.mjs";

const bmCache = new Map();
const bmUsed = new Set();

/**
 * Produce a Word-valid bookmark name matching `/^[A-Za-z][A-Za-z0-9_]{0,39}$/`
 * so Microsoft Word's REF / PAGEREF fields resolve cleanly on F9.
 */
export function fieldBookmark(prefix, label) {
  const key = `${prefix}\0${label}`;
  if (bmCache.has(key)) return bmCache.get(key);
  let raw = `${prefix}_${label}`.replace(/[^A-Za-z0-9_]/g, "_");
  if (!/^[A-Za-z]/.test(raw)) raw = `b_${raw}`;
  let name = raw;
  if (raw.length > 40 || bmUsed.has(name)) {
    const hash = crypto.createHash("sha1").update(key).digest("hex").slice(0, 8);
    name = `${raw.slice(0, 31)}_${hash}`;
  }
  bmCache.set(key, name);
  bmUsed.add(name);
  return name;
}

export function collectTargets(ast, P, ctx) {
  const aux = ctx.latex?.aux?.labels ?? {};
  const targets = new Map();
  const counters = { figure: 0, table: 0, section: [0, 0, 0, 0, 0, 0] };
  const depth = P.sections.depth ?? 3;
  const set = (label, type, computed, extra = {}) => {
    if (!label) return;
    const number = label in aux ? aux[label] : computed;
    targets.set(label, { type, number, computed, ...extra });
  };

  const sectionNumber = (level) => {
    counters.section[level - 1] += 1;
    for (let l = level; l < counters.section.length; l++) counters.section[l] = 0;
    if (level > depth) return null;
    return counters.section.slice(0, level).join(".");
  };

  const visit = (blocks, numbered) => {
    for (const block of blocks) {
      if (block.t === "Header") {
        const level = block.c[0];
        const number = sectionNumber(level);
        const hasNumBookmark = !!(numbered && number != null && P.crossrefs.mode === "fields");
        set(block.c[1][0], "section", number, { hasNumBookmark });
        if (numbered && number != null) {
          if (!ctx.sectionNumbers) ctx.sectionNumbers = [];
          ctx.sectionNumbers.push({ block, number });
        }
      } else if (block.t === "Figure") {
        // pandoc 3: c = [attr, caption, blocks]; the \label is the attr id.
        counters.figure += 1;
        set(block.c[0][0], "figure", String(counters.figure), { hasNumBookmark: P.crossrefs.mode === "fields" });
        visit(block.c[2], numbered);
      } else if (block.t === "Table") {
        // Newer pandoc: the \label is the table's own id.
        if (block.c[0][0]) {
          counters.table += 1;
          set(block.c[0][0], "table", String(counters.table), { hasNumBookmark: P.crossrefs.mode === "fields" });
        }
      } else if (block.t === "Div") {
        // Tables arrive wrapped in a Div named after their \label.
        const inner = block.c[1];
        const hasTable = inner.some((b) => b.t === "Table");
        if (hasTable && block.c[0][0]) {
          counters.table += 1;
          set(block.c[0][0], "table", String(counters.table), { hasNumBookmark: P.crossrefs.mode === "fields" });
        }
        visit(inner, numbered);
      } else if (block.t === "BlockQuote") visit(block.c, numbered);
      else if (block.t === "BulletList") block.c.forEach((item) => visit(item, numbered));
      else if (block.t === "OrderedList") block.c[1].forEach((item) => visit(item, numbered));
    }
  };
  visit(ast.blocks, P.numberedHeadings);
  for (const [label, number] of Object.entries(ctx.equationNumbers ?? {})) {
    targets.set(label, { type: "equation", number, computed: number, hasNumBookmark: P.equations.numbers === "table" });
  }
  ctx.targets = targets;
  return targets;
}

/** Prefix "1.2 " to headings when the profile numbers sections. */
export function numberHeadings(ctx, report, P = null) {
  let numbered = 0;
  const fields = P?.crossrefs?.mode === "fields";
  for (const { block, number } of ctx.sectionNumbers ?? []) {
    const label = block.c[1][0];
    const numNode = fields && label ? rawBookmark(fieldBookmark("l2w_num", label), [Str(`${number}`)]) : [Str(`${number}`)];
    block.c[2] = [...numNode, Space(), ...block.c[2]];
    numbered++;
  }
  report.counts.headingsNumbered = numbered;
}

/**
 * Rewrite reference links. Returns the number of references resolved.
 */
export function resolveCrossrefs(ast, P, ctx, report) {
  const targets = ctx.targets;
  const auxLabels = ctx.latex?.aux?.labels ?? {};
  const names = { ...P.crossrefs };
  // \figurename / \tablename in the preamble name figures and tables in references.
  if (ctx.latex?.figurename) names.figure = cleanName(ctx.latex.figurename);
  if (ctx.latex?.tablename) names.table = cleanName(ctx.latex.tablename);
  if (!ctx.latex?.figurename && ctx.latex) names.figure = names.figure;
  let resolved = 0;
  let unresolved = 0;
  const fields = P.crossrefs.mode === "fields";
  const pagerefLabels = new Set();
  const referenced = new Set();
  mapBlocks(ast.blocks, {}, {
    inline: (node) => {
      if (node.t !== "Link") return node;
      const [attr, , [url]] = node.c;
      const kv = Object.fromEntries(attr[2] ?? []);
      const label = kv.reference ?? url.replace(/^#/, "");
      if (!kv["reference-type"] && !url.startsWith("#")) return node;
      const type = kv["reference-type"] ?? "ref";
      let target = targets.get(label);
      let external = false;
      if (!target && label in auxLabels) {
        // A label from another document (xr-hyper): the .aux knows the number,
        // but there is no bookmark here to link to.
        target = { type: inferType(label), number: auxLabels[label], hasNumBookmark: false };
        external = true;
      }
      if (!target) {
        unresolved++;
        report.note("ref", `unresolved reference to "${label}"`);
        return [Str("?")];
      }
      const text = formatRef(type, target, names);
      if (external) return [Str(text)];

      // From pandoc 3.15 on, the docx writer hashes the bookmark names it
      // derives from element ids, and hashes link targets differently, so a
      // Link to "#label" ends up as a hyperlink to a bookmark that does not
      // exist. Internal links are therefore written here as raw OOXML around
      // the label's own name, and every referenced target gets a raw
      // bookmark under that name (markTargets below; equation bookmarks are
      // written by the OOXML stage, where the number is placed).
      referenced.add(label);
      let content;
      if (fields && type === "pageref") {
        content = [field(`PAGEREF ${fieldBookmark("l2w_pg", label)} \\h`, "1")];
      } else if (fields && target.hasNumBookmark) {
        const refField = field(`REF ${fieldBookmark("l2w_num", label)} \\h`, target.number);
        if (type === "eqref" && target.type === "equation") {
          const [pre = "(", suf = ")"] = names.equation.split("{n}");
          content = [...(pre ? [Str(pre)] : []), refField, ...(suf ? [Str(suf)] : [])];
        } else if (type === "autoref" || type === "ref+label" || type === "vref" || type === "cref") {
          const prefixWord = formatPrefix(target.type, names);
          content = [...(prefixWord ? [Str(`${prefixWord} `)] : []), refField];
        } else content = [refField];
      } else content = [Str(text)];
      resolved++;
      return [RawInline("openxml", `<w:hyperlink w:anchor="${xmlName(label)}">`), ...content, RawInline("openxml", "</w:hyperlink>")];
    },
  });
  markTargets(ast, referenced);
  if (fields) {
    wrapCaptionNumbers(ast, targets, names, pagerefLabels, report);
    ctx.updateFields = true;
  }
  report.counts.refsResolved = resolved;
  report.counts.refsUnresolved = unresolved;
  return resolved;
}

const inferType = (label) => (/^(fig|fig\.|figure)[:.-]/i.test(label) ? "figure" : /^(tab|tbl|table)[:.-]/i.test(label) ? "table" : /^(eq|equation)[:.-]/i.test(label) ? "equation" : /^(sec|chapter|ch|subsec|appendix)[:.-]/i.test(label) ? "section" : "other");

/**
 * A raw bookmark under its own name at every referenced heading, figure or
 * table. Figures and tables are bookmarked around their caption's first
 * block (pandoc places the element's id on the caption paragraph anyway).
 */
function markTargets(ast, labels) {
  if (!labels.size) return;
  const mark = (blocks) => {
    const first = blocks.find((b) => b.t === "Para" || b.t === "Plain");
    if (first) first.c.unshift(...rawBookmark(label, []));
  };
  let label = null;
  mapBlocks(ast.blocks, {}, {
    block: (block) => {
      if (block.t === "Header") label = block.c[1][0];
      else if (block.t === "Figure") label = block.c[0][0];
      else if (block.t === "Table") label = block.c[0][0];
      else if (block.t === "Div" && block.c[1].some((b) => b.t === "Table")) label = block.c[0][0];
      else return block;
      if (!labels.has(label)) return block;
      if (block.t === "Header") block.c[2].unshift(...rawBookmark(label, []));
      else mark(captionParts(block.c[1])[1]);
      return block;
    },
  });
}

/** Escape a bookmark name for an XML attribute. */
const xmlName = (label) => label.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

const cleanName = (name) => name.replace(/\\texorpdfstring\{([^}]*)\}\{[^}]*\}/, "$1").replace(/[{}]/g, "").trim();

function formatPrefix(kind, names) {
  if (kind === "figure") return names.figure;
  if (kind === "table") return names.table;
  if (kind === "equation") return names.equation.replace("{n}", "").trim() || "Eq.";
  return names.section.replace(" {n}", "");
}

function formatRef(type, target, names) {
  const kind = target.type;
  const eq = () => names.equation.replace("{n}", target.number);
  if (type === "eqref") return kind === "equation" ? eq() : target.number;
  if (type === "pageref") return names.page.replace("{n}", "?");
  if (type === "autoref" || type === "ref+label" || type === "vref" || type === "cref") {
    const name = formatPrefix(kind, names);
    if (kind === "equation") return `${name} ${eq()}`.trim();
    return `${name} ${target.number}`.trim();
  }
  return target.number;
}

/** `<w:r>` sequence for a Word field with a cached result. */
function field(instr, cached) {
  const r = (inner) => `<w:r>${inner}</w:r>`;
  return RawInline(
    "openxml",
    r('<w:fldChar w:fldCharType="begin"/>') +
      r(`<w:instrText xml:space="preserve"> ${instr} </w:instrText>`) +
      r('<w:fldChar w:fldCharType="separate"/>') +
      r(`<w:t xml:space="preserve">${String(cached).replace(/&/g, "&amp;").replaceAll("<", "&lt;")}</w:t>`) +
      r('<w:fldChar w:fldCharType="end"/>'),
  );
}

/**
 * In fields mode the number inside each labelled caption gets a Word-safe
 * bookmark (`l2w_num_...`) so REF fields return just the number. If the
 * caption has no number prefix (typical LaTeX `\caption{A figure.}`), one
 * is prepended. Unnumbered targets referenced by `\pageref` get an empty
 * `l2w_pg_...` bookmark.
 */
let rawBookmarkId = 3000;

/**
 * A Word bookmark written as raw OOXML around `inlines`. pandoc's docx
 * writer hashes the names of bookmarks it derives from Span/Header ids
 (from 3.15 on), which would leave every REF field below pointing at
 * nothing; writing the bookmark ourselves keeps the name we chose.
 */
function rawBookmark(name, inlines) {
  const id = rawBookmarkId++;
  const esc = xmlName(name);
  return [RawInline("openxml", `<w:bookmarkStart w:id="${id}" w:name="${esc}"/>`), ...inlines, RawInline("openxml", `<w:bookmarkEnd w:id="${id}"/>`)];
}

function wrapCaptionNumbers(ast, targets, names, pagerefLabels, report) {
  let wrapped = 0;
  const wrap = (block, label) => {
    const target = label && targets.get(label);
    if (!target || target.number == null) return;
    const bmName = fieldBookmark("l2w_num", label);
    const captionBlocks = captionParts(block.c[1])[1];
    if (!captionBlocks.length) return;
    for (const cb of captionBlocks) {
      if (!cb.c) continue;
      const text = plainText(cb.c);
      const labelled = /(?:Fig\.?|Figure|Table|Scheme|Chart|Graph)\s+(S?\d+[A-Za-z]?)\b/i.exec(text);
      const leading = /^\s*(S?\d+[A-Za-z]?)(?=[.:)\s])/.exec(text);
      const m = labelled ?? leading;
      if (m) {
        const matchStart = labelled ? m.index + m[0].lastIndexOf(m[1]) : m.index + m[0].indexOf(m[1]);
        const split = splitAt(cb.c, matchStart, matchStart + m[1].length);
        if (!split) continue;
        cb.c = [...split.before, ...rawBookmark(bmName, [Str(m[1])]), ...split.after];
        wrapped++;
        return;
      }
      // Standard LaTeX caption without printed prefix: prepend one carrying the bookmark.
      const kindWord = target.type === "table" ? names.table : names.figure;
      cb.c = [Strong([Str(`${kindWord} `), ...rawBookmark(bmName, [Str(target.number)]), Str(".")]), Space(), ...cb.c];
      wrapped++;
      return;
    }
  };
  mapBlocks(ast.blocks, {}, {
    block: (block) => {
      if (block.t === "Figure") wrap(block, block.c[0][0]);
      else if (block.t === "Table") wrap(block, block.c[0][0]);
      else if (block.t === "Div") {
        const table = block.c[1].find((b) => b.t === "Table");
        if (table && block.c[0][0]) wrap(table, block.c[0][0]);
      } else if (block.t === "Header") {
        const label = block.c[1][0];
        if (label && pagerefLabels.has(label)) {
          block.c[2].unshift(...rawBookmark(fieldBookmark("l2w_pg", label), []));
          pagerefLabels.delete(label);
        }
      }
      return block;
    },
  });
  report.counts.captionBookmarks = wrapped;
}

/**
 * Split an inline list at character offsets of its flattened text.
 * Non-text nodes outside `[start, end)` pass through untouched; only nodes
 * overlapping the slice itself must be plain text (`Str`/`Space`/`SoftBreak`).
 */
function splitAt(inlines, start, end) {
  let offset = 0;
  const before = [];
  const middle = [];
  const after = [];
  for (const node of inlines) {
    const isPlain = node.t === "Str" || node.t === "Space" || node.t === "SoftBreak";
    const text = node.t === "Str" ? node.c : node.t === "Space" || node.t === "SoftBreak" ? " " : null;
    const nodeLen = isPlain ? text.length : plainText([node]).length;
    const nodeStart = offset;
    const nodeEnd = offset + nodeLen;
    if (nodeEnd <= start) before.push(node);
    else if (nodeStart >= end) after.push(node);
    else {
      if (!isPlain) return null;
      const head = text.slice(0, Math.max(0, start - nodeStart));
      const mid = text.slice(Math.max(0, start - nodeStart), Math.min(text.length, end - nodeStart));
      const tail = text.slice(Math.min(text.length, end - nodeStart));
      if (head) before.push(Str(head));
      if (mid) middle.push(Str(mid));
      if (tail) after.push(Str(tail));
    }
    offset = nodeEnd;
  }
  return { before, middle, after };
}
