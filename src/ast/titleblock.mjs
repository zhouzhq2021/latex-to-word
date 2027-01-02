// The title block: title, authors, affiliations, date, abstract, keywords.
//
// LaTeX keeps these in \title / \author[marks]{} / \affil[marks]{} and the
// abstract environment; Markdown in YAML front matter. Both are rebuilt
// here as paragraphs with fixed style ids (Title, Author, Affiliation,
// Date, AbstractTitle, Abstract, Keywords) in the order journals expect —
// affiliations between the authors and the abstract — which pandoc's own
// metadata rendering cannot do (it drops \affil and the author marks).

import { Div, Para, Plain, Space, Str, Strong, plainText } from "./nodes.mjs";
import { runPandoc } from "./pandoc.mjs";

const styled = (style, blocks) => Div(["", ["l2w-title-block"], [["custom-style", style]]], blocks);
const isParagraph = (b) => b.t === "Para" || b.t === "Plain";
const paragraphs = (blocks) => blocks.filter(isParagraph).map((b) => Para(b.c));
const hasText = (blocks) => blocks.some((b) => (isParagraph(b) ? plainText(b.c).trim().length > 0 : true));

/** Parse LaTeX fragments in one pandoc call; each fragment is marked by a heading. */
function parseFragments(fragments) {
  const doc = `\\begin{document}\n${fragments.map((fragment, index) => `\\paragraph{L2W:${index}}\n${fragment}`).join("\n\n")}\n\\end{document}\n`;
  const run = runPandoc(["-f", "latex", "-t", "json"], { input: doc });
  const ast = JSON.parse(run.stdout.toString("utf8"));
  const out = fragments.map(() => []);
  let current = -1;
  for (const block of ast.blocks) {
    if (block.t === "Header" && /^L2W:\d+$/.test(plainText(block.c[2]))) {
      current = Number(plainText(block.c[2]).slice(4));
      continue;
    }
    if (current >= 0) out[current].push(block);
  }
  return out;
}

/** "Keywords:" in bold in front of the keywords, unless the text already has one. */
function keywordsParagraphs(blocks, label) {
  const paras = paragraphs(blocks);
  if (!paras.length) return [Para([Strong([Str(label ?? "")]), Space()])];
  const alreadyLabeled = /^(keywords?|index terms)\b/i.test(plainText(paras[0].c));
  if (!label || alreadyLabeled) return paras;
  return paras.map((p, index) => (index === 0 ? Para([Strong([Str(label)]), Space(), ...p.c]) : p));
}

/**
 * Build the title block from the fragments latex-pre collected.
 * @returns {object[]} blocks to put in front of the document
 */
export function titleBlockFromLatex(tb, P) {
  const fragments = [];
  const slots = [];
  const add = (kind, tex) => {
    slots.push(kind);
    fragments.push(tex);
  };
  const anonymous = !!P.titleBlock?.anonymous;
  if (tb.title) add("title", tb.title);
  if (!anonymous) {
    for (const author of tb.authors) if (author.name) add("author", `${author.name}${author.marks ? `\\textsuperscript{${author.marks}}` : ""}`);
    for (const aff of tb.affiliations) if (aff.body) add("affiliation", `${aff.marks ? `\\textsuperscript{${aff.marks}}` : ""}${aff.body}`);
  }
  if (!anonymous && tb.date) add("date", tb.date);
  if (tb.abstract) add("abstract", tb.abstract);
  if (tb.keywords) add("keywords", tb.keywords);
  if (!fragments.length) return [];

  const parsed = parseFragments(fragments);
  const groups = {};
  slots.forEach((kind, index) => {
    if (hasText(parsed[index])) (groups[kind] ??= []).push(...parsed[index]);
  });

  const out = [];
  const tbStyle = P.titleBlock;
  if (groups.title) out.push(styled("Title", paragraphs(groups.title)));
  if (groups.author) out.push(styled("Author", paragraphs(groups.author)));
  if (groups.affiliation) out.push(styled("Affiliation", paragraphs(groups.affiliation)));
  if (groups.date) out.push(styled("Date", paragraphs(groups.date)));
  if (groups.abstract) {
    if (tbStyle.abstractTitle) out.push(styled("AbstractTitle", [Para([Str(tbStyle.abstractTitle)])]));
    out.push(styled("Abstract", groups.abstract.map((b) => (b.t === "Plain" ? Para(b.c) : b))));
  }
  if (groups.keywords) out.push(styled("Keywords", keywordsParagraphs(groups.keywords, tbStyle.keywordsLabel)));
  return out;
}

/** Inlines or blocks of a metadata value, or null. */
function textOf(meta) {
  if (!meta) return null;
  switch (meta.t) {
    case "MetaInlines": return meta.c;
    case "MetaString": return [Str(meta.c)];
    case "MetaBlocks": return meta.c;
    default: return null;
  }
}

/**
 * Build the same block from pandoc metadata (Markdown front matter), and
 * remove what was used so the docx writer does not render it a second time.
 * @returns {object[]} blocks to put in front of the document
 */
export function titleBlockFromMeta(meta, P) {
  if (!meta) return [];
  const out = [];
  const used = [];
  const label = P.titleBlock.keywordsLabel;
  const title = textOf(meta.title);
  const abstract = meta.abstract?.t === "MetaBlocks" ? meta.abstract.c : null;
  const authors = meta.author?.t === "MetaList" ? meta.author.c.map(textOf).filter(Boolean) : [textOf(meta.author)].filter(Boolean);
  const date = textOf(meta.date);
  const keywords = meta.keywords?.t === "MetaList" ? meta.keywords.c.map((m) => plainText(textOf(m))).join("; ") : meta.keywords ? plainText(textOf(meta.keywords)) : "";
  if (title?.length) {
    out.push(styled("Title", [Para(title)]));
    used.push("title");
  }
  if (authors.length && !P.titleBlock?.anonymous) {
    out.push(styled("Author", authors.map((inlines) => Para(inlines))));
    used.push("author");
  } else if (authors.length) {
    used.push("author");
  }
  if (date?.length && !P.titleBlock?.anonymous) {
    out.push(styled("Date", [Para(date)]));
    used.push("date");
  } else if (date?.length) {
    used.push("date");
  }
  if (abstract?.length) {
    if (P.titleBlock.abstractTitle) out.push(styled("AbstractTitle", [Para([Str(P.titleBlock.abstractTitle)])]));
    out.push(styled("Abstract", abstract));
    used.push("abstract", "abstract-title");
  }
  if (keywords) {
    out.push(styled("Keywords", keywordsParagraphs([Plain([Str(keywords)])], label)));
    used.push("keywords");
  }
  for (const key of used) delete meta[key];
  return out;
}
