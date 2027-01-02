// The AST stage: passes that change meaning, not layout.
//
// Working on pandoc's AST (rather than on Markdown text or on OOXML) keeps
// code blocks, verbatim and already-styled spans out of harm's way, and
// lets Markdown and LaTeX inputs converge on the same shapes.
//
//   inlines   raw TeX → inlines; \ce/\qty inside math; simple inline math
//             → text runs; Unicode scripts → real scripts
//   equations display equations stripped of \label/\tag, numbers recorded
//   blocks    image paragraphs + caption paragraphs → figures; caption
//             paragraphs before tables → table captions; reference lists
//             tagged with the Bibliography style; numbered headings
//   text      callouts, raised citations, typography rules
//
// `ctx` carries what the OOXML stage needs (equation numbers in document
// order); `report` collects what the user should know.

import { mapBlocks, tally } from "./walk.mjs";
import { Caption, Div, Figure, Para, Plain, Space, Str, Strong, captionParts, plainText, styled } from "./nodes.mjs";
import { flattenInlineMath } from "./math/flatten.mjs";
import { foldUnicodeScripts } from "./unicode-scripts.mjs";
import { expandRawTex } from "./raw-tex.mjs";
import { ceToTex, puTokens } from "./math/mhchem.mjs";
import { expandSiunitx, tokensToTex } from "./math/siunitx.mjs";
import { collectTargets, numberHeadings, resolveCrossrefs } from "./crossref.mjs";
import { applyCitations } from "./citations.mjs";
import { titleBlockFromLatex, titleBlockFromMeta } from "./titleblock.mjs";

export function createReport() {
  return {
    counts: {},
    issues: [],
    note(code, message, detail) {
      if (this.issues.length < 500) this.issues.push({ code, message, detail });
    },
    bump(key, by = 1) {
      this.counts[key] = (this.counts[key] ?? 0) + by;
    },
  };
}

const SCRIPT_CHARS = /[\u00b2\u00b3\u00b9\u2070-\u207f\u2080-\u209c\u1d2c-\u1d6a\u02b0-\u02b8\u02e1-\u02e3]/;
const FILENAME = /\.(png|jpe?g|gif|svg|pdf|eps|tiff?)$/i;
const SUMMARY_ENVS = new Map([
  ["teaser", "Teaser:"],
  ["highlights", "Highlights:"],
  ["highlight", "Highlights:"],
  ["keypoints", "Key Points:"],
  ["key-points", "Key Points:"],
  ["graphicalabstract", "Graphical Abstract:"],
  ["tocentry", "TOC Entry:"],
]);
const SUMMARY_HEADING_RE = /^(teaser|highlights?|key\s*points?|one-sentence\s+summary|graphical\s+abstract|significance(?:\s+statement)?)$/i;

/** Transform the AST in place. */
export function transformAst(ast, P, ctx, report) {
  // Title matter goes in front of everything, as its own styled block.
  const front = ctx.titleBlock ? titleBlockFromLatex(ctx.titleBlock, P) : titleBlockFromMeta(ast.meta, P);
  if (front.length) report.counts.titleBlock = front.length;
  // Journal boilerplate and summary environments right after the title block.
  const drop = P.titleBlock.drop ?? [];
  let dropped = 0;
  let scanned = 0;
  for (let i = 0; i < ast.blocks.length && scanned < 40; ) {
    const block = ast.blocks[i];
    if (block.t === "Para" || block.t === "Plain") {
      const text = plainText(block.c).trim();
      const rule = text && drop.find((d) => d.re?.test(text));
      if (rule) {
        ast.blocks.splice(i, 1);
        dropped++;
        scanned++;
        report.note("titleBlock", `dropped "${text.slice(0, 60)}" (titleBlock.drop: ${rule.pattern})`);
        continue;
      }
      i++;
      scanned++;
      continue;
    }
    if (block.t === "Div") {
      const classes = block.c[0]?.[1] ?? [];
      const kvs = block.c[0]?.[2] ?? [];
      const hasCustomStyle = kvs.some(([k]) => k === "custom-style");
      const divText = block.c[1]
        .filter((b) => b.t === "Para" || b.t === "Plain")
        .map((b) => plainText(b.c).trim())
        .filter(Boolean)
        .join(" ");
      const dropRule = drop.find(
        (d) =>
          d.re &&
          (classes.some((cls) => d.re.test(cls) || d.re.test(`@env:${cls}`)) || (divText && d.re.test(divText))),
      );
      if (dropRule) {
        ast.blocks.splice(i, 1);
        dropped++;
        scanned++;
        report.note("titleBlock", `dropped environment "${classes.join(",") || divText.slice(0, 40)}" (titleBlock.drop: ${dropRule.pattern})`);
        continue;
      }
      const summaryClass = !hasCustomStyle && classes.find((cls) => SUMMARY_ENVS.has(cls.toLowerCase()));
      if (summaryClass) {
        const label = SUMMARY_ENVS.get(summaryClass.toLowerCase());
        const labelPrefix = label.replace(/:$/, "").toLowerCase();
        const inner = block.c[1].map((b, idx) => {
          if (b.t !== "Para" && b.t !== "Plain") return b;
          const pText = plainText(b.c).trim();
          if (idx === 0 && label && !pText.toLowerCase().startsWith(labelPrefix)) {
            return Para([Strong([Str(label)]), Space(), ...b.c]);
          }
          return b.t === "Plain" ? Para(b.c) : b;
        });
        ast.blocks[i] = Div(["", ["l2w-title-block"], [["custom-style", "Abstract"]]], inner);
        report.bump("summaryEnvs");
      }
      i++;
      scanned++;
      continue;
    }
    if (block.t === "Header") {
      const headingText = plainText(block.c[2]).trim();
      const isUnnumbered = block.c[1]?.[1]?.includes("unnumbered");
      const rule = headingText && drop.find((d) => d.re?.test(headingText));
      if (rule) {
        ast.blocks.splice(i, 1);
        dropped++;
        scanned++;
        while (i < ast.blocks.length && ast.blocks[i].t !== "Header") {
          ast.blocks.splice(i, 1);
          dropped++;
          scanned++;
        }
        report.note("titleBlock", `dropped section "${headingText.slice(0, 60)}" (titleBlock.drop: ${rule.pattern})`);
        continue;
      }
      if (isUnnumbered && SUMMARY_HEADING_RE.test(headingText)) {
        i++;
        scanned++;
        while (i < ast.blocks.length && ast.blocks[i].t !== "Header" && scanned < 40) {
          i++;
          scanned++;
        }
        continue;
      }
      break;
    }
    i++;
    scanned++;
  }
  report.counts.titleBlockDropped = dropped;
  // \tableofcontents in LaTeX, `toc: true` in front matter: the OOXML stage
  // writes a Word TOC field that the reader updates on opening.
  if (ast.meta?.toc && (ast.meta.toc.t !== "MetaBool" || ast.meta.toc.c !== false)) ctx.toc = true;
  ast.blocks = [...front, ...ast.blocks];
  Object.assign(report.counts, tally(ast.blocks));
  ctx.equations = [];
  ctx.equationNumbers = {};
  ctx.labels = [];

  ast.blocks = mapBlocks(ast.blocks, {}, {
    inline: (node, c) => inlinePass(node, c, P, ctx, report),
  });
  recordEquations(ast, P, ctx);
  ast.blocks = rebuildBlocks(ast.blocks, P, ctx, report, {});
  stableHeaderIds(ast);
  collectTargets(ast, P, ctx);
  if (P.numberedHeadings) numberHeadings(ctx, report, P);
  resolveCrossrefs(ast, P, ctx, report);
  if (ctx.citations) applyCitations(ast, P, ctx, report);
  if (P.callouts.length) applyCallouts(ast, P, report);
  if (P.citations.superscript) applySuperscriptCitations(ast, P, report);
  applyTypography(ast, P, report);

  report.counts.labels = ctx.labels.length;
  report.counts.equationsNumbered = ctx.equations.filter((e) => e.number != null).length;
  return ast;
}

/**
 * Give every heading without an explicit id a stable one (`sec-1`, `sec-1-2`).
 * pandoc generates ids for id-less headers itself, and from 3.15 on it
 * hashes them per run — so a `\ref` link that carries pass 1's id pointed at
 * a bookmark pass 2 never wrote. Explicit ids also make Word bookmarks
 * readable and TOC/REF fields stable across exports.
 */
function stableHeaderIds(ast) {
  const counters = [0, 0, 0, 0, 0, 0];
  const walk = (blocks) => {
    for (const block of blocks) {
      if (block.t === "Header") {
        const level = Math.min(Math.max(block.c[0], 1), 6);
        counters[level - 1] += 1;
        for (let l = level; l < counters.length; l++) counters[l] = 0;
        if (!block.c[1][0]) block.c[1][0] = `sec-${counters.slice(0, level).join("-")}`;
      } else if (block.t === "Div" || block.t === "BlockQuote") walk(block.c[1] ?? block.c);
      else if (block.t === "BulletList") block.c.forEach(walk);
      else if (block.t === "OrderedList") block.c[1].forEach(walk);
    }
  };
  walk(ast.blocks);
}

/** Expand \ce, \pu and siunitx macros inside a math span to plain TeX. */
export function expandMathMacros(tex, units) {
  let out = "";
  let i = 0;
  while (i < tex.length) {
    if (tex[i] !== "\\") {
      out += tex[i];
      i += 1;
      continue;
    }
    const si = expandSiunitx(tex, i, units);
    if (si) {
      out += tokensToTex(si.tokens, { upright: true });
      i = si.end;
      continue;
    }
    const m = /^\\(ce|pu)\{/.exec(tex.slice(i));
    if (m) {
      const end = matchingBrace(tex, i + m[0].length - 1);
      if (end > 0) {
        const body = tex.slice(i + m[0].length, end);
        try {
          out += m[1] === "ce" ? ceToTex(body, { upright: true }) : tokensToTex(puTokens(body), { upright: true });
        } catch {
          out += tex.slice(i, end + 1);
        }
        i = end + 1;
        continue;
      }
    }
    const macro = /^\\[a-zA-Z]+\*?|^\\./.exec(tex.slice(i));
    out += macro[0];
    i += macro[0].length;
  }
  return out;
}

function matchingBrace(text, index) {
  let depth = 0;
  for (let i = index; i < text.length; i++) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

// ---------------------------------------------------------------- inlines

function inlinePass(node, c, P, ctx, report) {
  if (node.t === "RawInline") {
    const [format, text] = node.c;
    if (format !== "tex" && format !== "latex") return node;
    return expandRawTex(text, {
      units: ctx.units,
      chemistry: P.chemistry.prose,
      thinSpace: P.typography.thinSpace,
      nbsp: P.typography.nbsp,
      report: (issue) => report.note(issue.code, issue.message, issue.detail),
    });
  }
  if (node.t === "Math") {
    const [kind, tex] = node.c;
    if (kind.t !== "InlineMath") return node;
    let body = tex.trim();
    if (/\\(ce|qty|SI|unit|num|si|pu)\b/.test(body)) {
      try {
        body = expandMathMacros(body, ctx.units);
      } catch {
        body = tex;
      }
    }
    const ref = /^\\(eqref|ref|pageref|autoref|cref|Cref|vref)\{([^}]+)\}$/.exec(body);
    if (ref) {
      ctx.labels.push(...ref[2].split(",").map((label) => label.trim()));
      return ref[2].split(",").map((label) => label.trim()).map((label) => ({
        t: "Link",
        c: [["", [], [["reference-type", ref[1]], ["reference", label]]], [Str("?")], ["#" + label, ""]],
      }));
    }
    if (/\\(ce|qty|SI|unit|num|si|pu)\b/.test(body)) return node;
    if (P.math.inline !== "flatten") return node;
    const flat = flattenInlineMath(body, { blackboard: P.math.blackboard, shortMinusInScripts: P.typography.shortMinusInScripts });
    if (!flat) {
      report.bump("mathKeptAsEquation");
      return node;
    }
    report.bump("mathFlattened");
    return flat;
  }
  if (node.t === "Str") {
    if (!SCRIPT_CHARS.test(node.c)) return node;
    return foldUnicodeScripts(node.c);
  }
  return node;
}

// ---------------------------------------------------------------- equations

/**
 * Record display equations in document order; strip \label, \tag,
 * \nonumber. Numbers come from \tag when given, else from the .aux of the
 * last LaTeX run when the label is there, else from counting labeled
 * equations — and only when the profile wants equation numbers.
 */
function recordEquations(ast, P, ctx) {
  let counter = 0;
  const aux = ctx.latex?.aux?.labels ?? {};
  const visit = (blocks) => {
    for (const block of blocks) {
      if (block.t === "Para" || block.t === "Plain") {
        for (const node of block.c) {
          if (node.t !== "Math" || node.c[0].t !== "DisplayMath") continue;
          let tex = node.c[1];
          const labels = [];
          tex = tex.replace(/\\label\{([^}]*)\}/g, (_, label) => {
            labels.push(label);
            return "";
          });
          const tag = /\\tag\{([^}]*)\}/.exec(tex);
          tex = tex.replace(/\\tag\{[^}]*\}/, "").replace(/\\notag|\\nonumber/g, "").trim();
          for (const label of labels) ctx.labels.push(label);
          const primary = labels.find((label) => !label.startsWith("eq:auto-")) ?? labels[0] ?? null;
          let number = null;
          if (tag) number = tag[1];
          else if (primary && primary in aux) number = aux[primary];
          else if (labels.length && P.equations.numbers !== "none") number = String(++counter);
          if (number != null) for (const label of labels) ctx.equationNumbers[label] = number;
          ctx.equations.push({ number, label: primary, labels });
          node.c[1] = tex;
        }
      } else if (block.t === "Div" || block.t === "BlockQuote") visit(block.c[1] ?? block.c);
      else if (block.t === "BulletList") block.c.forEach(visit);
      else if (block.t === "OrderedList") block.c[1].forEach(visit);
    }
  };
  visit(ast.blocks);
}

// ---------------------------------------------------------------- blocks

function textOf(block) {
  if (block.t === "Para" || block.t === "Plain") return plainOf(block.c);
  return "";
}

function plainOf(inlines) {
  let out = "";
  for (const node of inlines ?? []) {
    if (node.t === "Str") out += node.c;
    else if (node.t === "Space" || node.t === "SoftBreak") out += " ";
    else if (node.t === "Superscript" || node.t === "Subscript" || node.t === "Emph" || node.t === "Strong" || node.t === "SmallCaps" || node.t === "Underline" || node.t === "Strikeout") out += plainOf(node.c);
    else if (node.t === "Link" || node.t === "Span") out += plainOf(node.c[1]);
    else if (node.t === "Quoted") out += plainOf(node.c[1]);
    else if (node.t === "Math") out += node.c[1];
    else if (node.t === "Code") out += node.c[1];
  }
  return out;
}

function matches(text, pattern) {
  return pattern ? pattern.test(text) : false;
}

/** A paragraph holding exactly one image (and nothing else but whitespace). */
function soleImage(block) {
  if (block.t !== "Para" && block.t !== "Plain") return null;
  const meaningful = block.c.filter((node) => !(node.t === "Space" || node.t === "SoftBreak"));
  if (meaningful.length !== 1 || meaningful[0].t !== "Image") return null;
  return meaningful[0];
}

/** pandoc's Figure whose caption is empty or just the file name carries no caption. */
function captionIsPlaceholder(figure) {
  const text = plainOf(captionParts(figure.c[1])[1].flatMap((b) => b.c ?? [])).trim();
  if (!text) return true;
  const image = figure.c[2]?.flatMap((b) => b.c ?? []).find((n) => n.t === "Image");
  return !!image && FILENAME.test(text) && (text === plainOf(image.c[1]).trim() || FILENAME.test(image.c[2][0].split("/").pop()));
}

function rebuildBlocks(blocks, P, ctx, report, where) {
  const out = [];
  for (let i = 0; i < blocks.length; i++) {
    let block = blocks[i];
    const inner = { ...where };

    if (block.t === "Div") block.c[1] = rebuildBlocks(block.c[1], P, ctx, report, inner);
    else if (block.t === "BlockQuote") block.c = rebuildBlocks(block.c, P, ctx, report, inner);
    else if (block.t === "BulletList") block.c = block.c.map((item) => rebuildBlocks(item, P, ctx, report, inner));
    else if (block.t === "OrderedList") block.c[1] = block.c[1].map((item) => rebuildBlocks(item, P, ctx, report, inner));
    else if (block.t === "Figure") {
      if (captionIsPlaceholder(block)) {
        const image = block.c[2].flatMap((b) => b.c ?? []).find((n) => n.t === "Image");
        block = Plain(image ? [image] : []);
      } else {
        block.c[2] = rebuildBlocks(block.c[2], P, ctx, report, { ...inner, inCaption: true });
        out.push(block);
        continue;
      }
    } else if (block.t === "Table") {
      const [short, long] = captionParts(block.c[1]);
      block.c[1] = Caption(short, rebuildBlocks(long, P, ctx, report, { ...inner, inCaption: true }));
      const rows = [...(block.c[3]?.[1] ?? []), ...block.c[4].flatMap((b) => [...(b[2] ?? []), ...(b[3] ?? [])]), ...(block.c[5]?.[1] ?? [])];
      for (const row of rows) for (const cell of row[1] ?? []) cell[4] = rebuildBlocks(cell[4] ?? [], P, ctx, report, { ...inner, inTable: true });
    }

    if (block.t === "Header") {
      inner.inReferences = matches(plainOf(block.c[2]), P.references.heading);
      if (inner.inReferences) report.counts.referencesHeading = 1;
      out.push(block);
      continue;
    }

    // Paragraph right before a table that reads like a table caption.
    if (block.t === "Table" && P.captions.tablePosition === "above") {
      const previous = out[out.length - 1];
      if (previous && (previous.t === "Para" || previous.t === "Plain") && matches(textOf(previous), P.captions.patterns.table)) {
        block.c[1] = Caption(null, [Plain(previous.c)]);
        out.pop();
        report.bump("tableCaptions");
      }
    }

    // Image paragraph followed by a figure caption → one Figure.
    const image = soleImage(block);
    if (image && P.captions.figurePosition === "below") {
      const next = blocks[i + 1];
      if (next && (next.t === "Para" || next.t === "Plain") && matches(textOf(next), P.captions.patterns.figure)) {
        out.push(Figure(["", [], []], Caption(null, [Plain(next.c)]), [Plain([image])]));
        out.push(...captionNotes(blocks, i + 1, P, report));
        report.bump("figuresRebuilt");
        i = skipNotes(blocks, i + 1, P);
        continue;
      }
    }
    if (image && P.captions.figurePosition === "above") {
      const previous = out[out.length - 1];
      if (previous && (previous.t === "Para" || previous.t === "Plain") && matches(textOf(previous), P.captions.patterns.figure)) {
        out.pop();
        out.push(Figure(["", [], []], Caption(null, [Plain(previous.c)]), [Plain([image])]));
        report.bump("figuresRebuilt");
        continue;
      }
    }

    // Caption continuation paragraphs (table notes): tagged so they are sized like captions.
    if ((block.t === "Para" || block.t === "Plain") && P.captions.notes.patterns.length && P.captions.notes.patterns.some((p) => p.re.test(textOf(block)))) {
      out.push(Div(["", [], [["custom-style", "Caption"]]], [block]));
      report.bump("captionNotes");
      continue;
    }

    // Reference list paragraphs after the References heading.
    if (inner.inReferences && (block.t === "Para" || block.t === "Plain")) {
      const last = out[out.length - 1];
      if (last && last.t === "Div" && last.c[0][2]?.some(([k]) => k === "custom-style") && last.c[0][2].some(([, v]) => v === "Bibliography")) last.c[1].push(block);
      else out.push(Div(["", [], [["custom-style", "Bibliography"]]], [block]));
      continue;
    }

    out.push(block);
  }
  return out;
}

function captionNotes(blocks, index, P, report) {
  const notes = [];
  for (let j = index + 1; j < blocks.length; j++) {
    const block = blocks[j];
    if (!(block.t === "Para" || block.t === "Plain") || !P.captions.notes.patterns.some((p) => p.re.test(textOf(block)))) break;
    notes.push(Div(["", [], [["custom-style", "Caption"]]], [block]));
    report.bump("captionNotes");
  }
  return notes;
}

function skipNotes(blocks, index, P) {
  let j = index;
  while (j + 1 < blocks.length && (blocks[j + 1].t === "Para" || blocks[j + 1].t === "Plain") && P.captions.notes.patterns.some((p) => p.re.test(textOf(blocks[j + 1])))) j++;
  return j;
}

// ---------------------------------------------------------------- text-level rules

/** Flatten a run of Str/Space nodes for regex matching; other nodes act as barriers. */
function flattenForMatch(inlines) {
  let text = "";
  const ranges = [];
  for (let index = 0; index < inlines.length; index++) {
    const node = inlines[index];
    const piece = node.t === "Str" ? node.c : node.t === "Space" || node.t === "SoftBreak" ? " " : null;
    if (piece == null) {
      ranges.push({ index, start: text.length, end: text.length, barrier: true });
      continue;
    }
    ranges.push({ index, start: text.length, end: text.length + piece.length, barrier: false });
    text += piece;
  }
  return { text, ranges };
}

/**
 * Replace `text[start..end]` of the flattened run with `replacement`
 * (a function receiving the covered inlines). Returns true when applied.
 */
function replaceSpan(inlines, start, end, replacement) {
  const flat = flattenForMatch(inlines);
  const inside = flat.ranges.filter((r) => !r.barrier && r.start < end && r.end > start);
  if (!inside.length) return false;
  const first = inside[0];
  const last = inside[inside.length - 1];
  const head = first.start < start ? [Str(inlines[first.index].c.slice(0, start - first.start))] : [];
  const tail = last.end > end ? [Str(inlines[last.index].c.slice(end - last.start))] : [];
  const middle = [];
  if (first.index === last.index) middle.push(Str(inlines[first.index].c.slice(start - first.start, end - first.start)));
  else {
    middle.push(Str(inlines[first.index].c.slice(start - first.start)));
    for (let k = first.index + 1; k < last.index; k++) middle.push(inlines[k]);
    middle.push(Str(inlines[last.index].c.slice(0, end - last.start)));
  }
  inlines.splice(first.index, last.index - first.index + 1, ...head, ...replacement(middle), ...tail);
  return true;
}

/** Bold/italic callouts such as "Fig. 3" per profile rules. */
function applyCallouts(ast, P, report) {
  let hits = 0;
  const scan = (inlines, where) => {
    if (where.inTitleBlock) return;
    for (const rule of P.callouts) {
      if (rule.scope === "body" && (where.inCaption || where.inHeader || where.inReferences)) continue;
      for (let guard = 0; guard < 200; guard++) {
        const flat = flattenForMatch(inlines);
        rule.re.lastIndex = 0;
        let m;
        let applied = false;
        while ((m = rule.re.exec(flat.text))) {
          const covered = flat.ranges.filter((r) => !r.barrier && r.start < m.index + m[0].length && r.end > m.index);
          if (!covered.length) continue;
          const done = replaceSpan(inlines, m.index, m.index + m[0].length, (middle) => styled(middle, rule.style));
          if (done) {
            hits++;
            applied = true;
            break;
          }
        }
        if (!applied) break;
      }
    }
  };
  mapBlocks(ast.blocks, {}, {
    block: (block, c) => {
      if (block.t === "Para" || block.t === "Plain") scan(block.c, c);
      else if (block.t === "Header") scan(block.c[2], c);
      else if (block.t === "Figure") for (const captionBlock of captionParts(block.c[1])[1]) if (captionBlock.c) scan(captionBlock.c, { ...c, inCaption: true });
      else if (block.t === "Table") for (const captionBlock of captionParts(block.c[1])[1]) if (captionBlock.c) scan(captionBlock.c, { ...c, inCaption: true });
      return block;
    },
  });
  report.counts.callouts = hits;
}

function isCitation(inner, max) {
  return inner.split(/\s*,\s*/).every((part) => {
    const m = /^(\d+)(?:[\u2013-](\d+))?$/.exec(part);
    if (!m) return false;
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;
    return start >= 1 && start <= max && end >= start && end <= max;
  });
}

/** Raise bracketed numeric citations ([1], [2–4]) in body text. */
function applySuperscriptCitations(ast, P, report) {
  let raised = 0;
  const re = P.citations.re;
  if (!re) return;
  mapBlocks(ast.blocks, {}, {
    block: (block, c) => {
      if ((block.t !== "Para" && block.t !== "Plain") || c.inReferences || c.inCaption) return block;
      const inlines = block.c;
      for (let guard = 0; guard < 100; guard++) {
        const flat = flattenForMatch(inlines);
        re.lastIndex = 0;
        let m;
        let applied = false;
        while ((m = re.exec(flat.text))) {
          if (!isCitation(m[1], P.citations.max)) continue;
          if (replaceSpan(inlines, m.index, m.index + m[0].length, (middle) => [{ t: "Superscript", c: middle }])) {
            raised++;
            applied = true;
            break;
          }
        }
        if (!applied) break;
      }
      return block;
    },
  });
  report.counts.citationsRaised = raised;
}

/** Plain-text typography: short minus before digits, spaces, degree sign. */
function applyTypography(ast, P, report) {
  let changed = 0;
  const fix = (node) => {
    if (node.t !== "Str") return node;
    let text = node.c;
    if (P.typography.shortMinusBeforeDigits) text = text.replace(/\u2212(?=\d)/g, "-");
    if (P.typography.nbsp === "space") text = text.replaceAll("\u00a0", " ");
    // A tie between words (Figure~3) becomes a space, or a real no-break space when kept.
    if (text.includes("~")) text = text.replace(/([^\/\s])~(?=\S)/g, (m, before) => before + (P.typography.nbsp === "space" ? " " : "\u00a0"));
    if (P.typography.thinSpace === "space") text = text.replaceAll("\u2009", " ").replaceAll("\u2005", " ");
    if (P.typography.degreeFromCircle !== false) text = text.replaceAll("\u2218", "\u00b0");
    if (text !== node.c) {
      changed++;
      return { ...node, c: text };
    }
    return node;
  };
  mapBlocks(ast.blocks, {}, { inline: fix });
  report.counts.typographyFixes = changed;
}
