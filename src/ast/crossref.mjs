// Cross-references: \ref, \eqref, \autoref, \cref, \pageref.
//
// Pandoc's LaTeX reader turns \ref{key} into a Link to "#key" whose text is
// a guess (it counts figures and tables as it reads them and knows nothing
// about equations). This pass builds the real numbers — from the .aux of
// the last LaTeX run when available, otherwise by counting figures, tables,
// equations and sections in document order — and rewrites the link text.
// In `fields` mode the numbers become live Word REF fields (needs
// equations.numbers: table, since a bookmark cannot sit inside an equation).

import { mapBlocks } from "./walk.mjs";
import { RawInline, Span, Str, Space, captionParts, plainText } from "./nodes.mjs";

export function collectTargets(ast, P, ctx) {
  const aux = ctx.latex?.aux?.labels ?? {};
  const targets = new Map();
  const counters = { figure: 0, table: 0, section: [0, 0, 0, 0, 0, 0] };
  const depth = P.sections.depth ?? 3;
  const set = (label, type, computed) => {
    if (!label) return;
    const number = label in aux ? aux[label] : computed;
    targets.set(label, { type, number, computed });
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
        set(block.c[1][0], "section", number);
        if (numbered && number != null) {
          if (!ctx.sectionNumbers) ctx.sectionNumbers = [];
          ctx.sectionNumbers.push({ block, number });
        }
      } else if (block.t === "Figure") {
        // pandoc 3: c = [attr, caption, blocks]; the \label is the attr id.
        counters.figure += 1;
        set(block.c[0][0], "figure", String(counters.figure));
        visit(block.c[2], numbered);
      } else if (block.t === "Table") {
        // Newer pandoc: the \label is the table's own id.
        if (block.c[0][0]) {
          counters.table += 1;
          set(block.c[0][0], "table", String(counters.table));
        }
      } else if (block.t === "Div") {
        // Tables arrive wrapped in a Div named after their \label.
        const inner = block.c[1];
        const hasTable = inner.some((b) => b.t === "Table");
        if (hasTable && block.c[0][0]) {
          counters.table += 1;
          set(block.c[0][0], "table", String(counters.table));
        }
        visit(inner, numbered);
      } else if (block.t === "BlockQuote") visit(block.c, numbered);
      else if (block.t === "BulletList") block.c.forEach((item) => visit(item, numbered));
      else if (block.t === "OrderedList") block.c[1].forEach((item) => visit(item, numbered));
    }
  };
  visit(ast.blocks, P.numberedHeadings);
  for (const [label, number] of Object.entries(ctx.equationNumbers ?? {})) {
    targets.set(label, { type: "equation", number, computed: number });
  }
  ctx.targets = targets;
  return targets;
}

/** Prefix "1.2 " to headings when the profile numbers sections. */
export function numberHeadings(ctx, report) {
  let numbered = 0;
  for (const { block, number } of ctx.sectionNumbers ?? []) {
    const inlines = block.c[2];
    block.c[2] = [Str(`${number}`), Space(), ...inlines];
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
        target = { type: inferType(label), number: auxLabels[label] };
        external = true;
      }
      if (!target) {
        unresolved++;
        report.note("ref", `unresolved reference to "${label}"`);
        return [Str("?")];
      }
      const text = formatRef(type, target, names);
      if (external) return [Str(text)];
      node.c[1] = fields && label && target.type !== "equation" && type !== "pageref" ? [field(`REF num:${label} \\h`, text)] : [Str(text)];
      if (fields && type === "pageref") node.c[1] = [field(`PAGEREF ${label} \\h`, "1")];
      resolved++;
      return node;
    },
  });
  if (fields) {
    wrapCaptionNumbers(ast, targets, report);
    ctx.updateFields = true;
  }
  report.counts.refsResolved = resolved;
  report.counts.refsUnresolved = unresolved;
  return resolved;
}

const inferType = (label) => (/^(fig|fig\.|figure)[:.-]/i.test(label) ? "figure" : /^(tab|tbl|table)[:.-]/i.test(label) ? "table" : /^(eq|equation)[:.-]/i.test(label) ? "equation" : /^(sec|chapter|ch|subsec|appendix)[:.-]/i.test(label) ? "section" : "other");

const cleanName = (name) => name.replace(/\\texorpdfstring\{([^}]*)\}\{[^}]*\}/, "$1").replace(/[{}]/g, "").trim();

function formatRef(type, target, names) {
  const kind = target.type;
  const eq = () => names.equation.replace("{n}", target.number);
  if (type === "eqref") return kind === "equation" ? eq() : target.number;
  if (type === "pageref") return names.page.replace("{n}", "?");
  if (type === "autoref" || type === "ref+label" || type === "vref" || type === "cref") {
    const name = kind === "figure" ? names.figure : kind === "table" ? names.table : kind === "equation" ? names.equation.replace("{n}", "").trim() || "Eq." : names.section.replace(" {n}", "");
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
      r(`<w:t xml:space="preserve">${cached.replace(/&/g, "&amp;").replaceAll("<", "&lt;")}</w:t>`) +
      r('<w:fldChar w:fldCharType="end"/>'),
  );
}

/**
 * In fields mode the number inside each labelled caption gets its own
 * bookmark (num:<label>) so REF fields return just the number, and a SEQ
 * field so Word can renumber.
 */
function wrapCaptionNumbers(ast, targets, report) {
  let wrapped = 0;
  const wrap = (block, label) => {
      const target = label && targets.get(label);
      if (!target) return;
      const captionBlocks = captionParts(block.c[1])[1];
      for (const cb of captionBlocks) {
        if (!cb.c) continue;
        const text = plainText(cb.c);
        const m = /(\d+)([A-Za-z]?)(?=[.:)\s])/.exec(text);
        if (!m) continue;
        // Split the inlines so that the number is its own node.
        const split = splitAt(cb.c, m.index, m.index + m[0].length);
        if (!split) continue;
        cb.c = [...split.before, Span(`num:${label}`, [Str(m[0])]), ...split.after];
        wrapped++;
        break;
      }
  };
  mapBlocks(ast.blocks, {}, {
    block: (block) => {
      if (block.t === "Figure") wrap(block, block.c[0][0]);
      else if (block.t === "Div") {
        const table = block.c[1].find((b) => b.t === "Table");
        if (table && block.c[0][0]) wrap(table, block.c[0][0]);
      }
      return block;
    },
  });
  report.counts.captionBookmarks = wrapped;
}

/** Split an inline list at character offsets of its flattened text. */
function splitAt(inlines, start, end) {
  let offset = 0;
  const before = [];
  const middle = [];
  const after = [];
  for (const node of inlines) {
    const text = node.t === "Str" ? node.c : node.t === "Space" || node.t === "SoftBreak" ? " " : null;
    if (text == null) return null;
    const nodeStart = offset;
    const nodeEnd = offset + text.length;
    if (nodeEnd <= start) before.push(node);
    else if (nodeStart >= end) after.push(node);
    else {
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
